import { type AppConfig, getConfig, randomToken, readSettings, writeSettings } from "./config";
import { findMatchingRule } from "./matching";
import { AccountChoiceError, describeMetaPayload, detectAuthMode, fetchInstagramProfile, fetchTokenExpiry, fetchUnifiedAccount, normalizeMetaEvents, refreshInstagramToken, sendInstagramCommentReply, sendInstagramReply, verifyMetaSignature } from "./meta";
import type { CommentReplySettingsRow, NormalizedEvent, Rule } from "./types";

const JSON_HEADERS = { "content-type": "application/json; charset=utf-8" };
const DEFAULT_PUBLIC_COMMENT_REPLY = "Sent! Check your DMs";

export default {
  async fetch(request: Request, env: Env, ctx: ExecutionContext): Promise<Response> {
    try {
      const url = new URL(request.url);
      if (url.pathname === "/webhook") return handleWebhook(request, env, ctx);
      if (url.pathname.startsWith("/api/")) return handleApi(request, env, url);
      return env.ASSETS.fetch(request);
    } catch (error) {
      console.error(JSON.stringify({ event: "unhandled_error", error: errorMessage(error) }));
      return json({ error: "Unexpected server error" }, 500);
    }
  },

  async scheduled(_controller: ScheduledController, env: Env, ctx: ExecutionContext): Promise<void> {
    ctx.waitUntil(refreshStoredToken(env).catch((error) => {
      console.error(JSON.stringify({ event: "token_refresh_failed", error: errorMessage(error) }));
    }));
  },
} satisfies ExportedHandler<Env>;

const DAY_MS = 86_400_000;

/** Keeps a dashboard-saved Instagram token alive: refreshes it once it is a week old (tokens last 60 days). */
async function refreshStoredToken(env: Env, force = false): Promise<boolean> {
  if (env.META_ACCESS_TOKEN) return false; // Worker secrets can't be rewritten from inside the Worker.
  const stored = await readSettings(env);
  if (!stored.access_token) return false;
  // Unified login tokens can't be renewed through graph.instagram.com. System-user tokens set to "Never" don't need it.
  if (detectAuthMode(stored.access_token) === "unified") return false;
  const refreshedAt = Date.parse(stored.token_refreshed_at ?? "") || 0;
  if (!force && Date.now() - refreshedAt < 7 * DAY_MS) return false;
  const next = await refreshInstagramToken(stored.access_token);
  await writeSettings(env, {
    access_token: next.accessToken,
    token_refreshed_at: new Date().toISOString(),
    token_expires_at: new Date(Date.now() + next.expiresIn * 1000).toISOString(),
  });
  console.log(JSON.stringify({ event: "token_refreshed" }));
  return true;
}

async function handleWebhook(request: Request, env: Env, ctx: ExecutionContext): Promise<Response> {
  const url = new URL(request.url);
  const config = await getConfig(env);
  if (request.method === "GET") {
    const mode = url.searchParams.get("hub.mode");
    const token = url.searchParams.get("hub.verify_token");
    const challenge = url.searchParams.get("hub.challenge");
    if (mode === "subscribe" && challenge && config.verifyToken && timingSafeEqual(token ?? "", config.verifyToken)) {
      ctx.waitUntil(writeSettings(env, { webhook_verified_at: new Date().toISOString() }));
      return new Response(challenge, { headers: { "content-type": "text/plain" } });
    }
    return new Response("Webhook verification failed", { status: 403 });
  }

  if (request.method !== "POST") return new Response("Method not allowed", { status: 405 });
  const rawBody = await request.arrayBuffer();
  const valid = await verifyMetaSignature(rawBody, request.headers.get("x-hub-signature-256"), config.appSecret);
  if (!valid) return new Response("Invalid signature", { status: 401 });
  ctx.waitUntil(writeSettings(env, { last_webhook_at: new Date().toISOString() }));

  let payload: unknown;
  try {
    payload = JSON.parse(new TextDecoder().decode(rawBody));
  } catch {
    return new Response("Invalid JSON", { status: 400 });
  }

  const metaPayload = payload as Parameters<typeof normalizeMetaEvents>[0];
  const events = normalizeMetaEvents(metaPayload);
  console.log(JSON.stringify({
    event: "webhook_received",
    eventCount: events.length,
    eventIds: events.map((item) => item.eventId),
    shape: describeMetaPayload(metaPayload),
  }));
  for (const event of events) ctx.waitUntil(processEvent(env, config, event));
  return new Response("EVENT_RECEIVED", { status: 200 });
}

async function processEvent(env: Env, config: AppConfig, event: NormalizedEvent): Promise<void> {
  const existing = await env.DB.prepare("SELECT id FROM deliveries WHERE event_id = ?").bind(event.eventId).first();
  if (existing) return;

  const result = await env.DB.prepare("SELECT * FROM rules WHERE enabled = 1 ORDER BY id ASC").all<Rule>();
  const rule = findMatchingRule(result.results, event.text, event.source);
  if (!rule) {
    await logDelivery(env, event, null, "ignored", null, null);
    return;
  }

  try {
    const responseId = await sendInstagramReply(config, event, rule.reply);
    let secondaryError: string | null = null;
    if (event.source === "comment" && event.commentId) {
      try {
        const settings = await getCommentReplySettings(env);
        if (settings.enabled) {
          const commentReplyId = await sendInstagramCommentReply(config, event.commentId, settings.text);
          console.log(JSON.stringify({ event: "comment_reply_sent", eventId: event.eventId, commentReplyId }));
        }
      } catch (error) {
        secondaryError = `Private DM sent, but public comment reply failed: ${errorMessage(error)}`;
        console.error(JSON.stringify({ event: "comment_reply_failed", eventId: event.eventId, error: errorMessage(error) }));
      }
    }
    await logDelivery(env, event, rule.id, "sent", responseId, secondaryError);
    console.log(JSON.stringify({ event: "reply_sent", eventId: event.eventId, ruleId: rule.id, source: event.source }));
  } catch (error) {
    const message = errorMessage(error);
    await logDelivery(env, event, rule.id, "failed", null, message);
    console.error(JSON.stringify({ event: "reply_failed", eventId: event.eventId, ruleId: rule.id, error: message }));
  }
}

async function logDelivery(
  env: Env,
  event: NormalizedEvent,
  ruleId: number | null,
  status: string,
  responseId: string | null,
  error: string | null,
): Promise<void> {
  await env.DB.prepare(
    "INSERT OR IGNORE INTO deliveries (event_id, rule_id, source, sender_id, sender_username, incoming_text, status, response_id, error) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)",
  ).bind(event.eventId, ruleId, event.source, event.senderId, event.username ?? null, event.text, status, responseId, error).run();
}

async function handleApi(request: Request, env: Env, url: URL): Promise<Response> {
  // Public: lets the login screen explain a missing ADMIN_TOKEN instead of failing silently.
  if (url.pathname === "/api/health" && request.method === "GET") {
    return json({ adminConfigured: Boolean(env.ADMIN_TOKEN) });
  }
  if (!isAuthorized(request, env.ADMIN_TOKEN)) return json({ error: "Unauthorized" }, 401);

  if (url.pathname === "/api/status" && request.method === "GET") {
    const config = await getConfig(env);
    return json({
      connected: Boolean(config.accessToken && config.instagramUserId && config.appSecret),
      instagramUserId: config.instagramUserId ? mask(config.instagramUserId) : null,
      username: config.stored.instagram_username ?? null,
      webhookPath: "/webhook",
    });
  }

  if (url.pathname.startsWith("/api/setup")) return handleSetup(request, env, url);

  if (url.pathname === "/api/rules" && request.method === "GET") {
    const result = await env.DB.prepare(
      `SELECT rules.*,
        COALESCE(SUM(d.status = 'sent'), 0) AS sent_count,
        COALESCE(SUM(d.status = 'failed'), 0) AS failed_count,
        MAX(d.created_at) AS last_run_at
      FROM rules LEFT JOIN deliveries d ON d.rule_id = rules.id
      GROUP BY rules.id ORDER BY rules.created_at ASC`,
    ).all<RuleWithStats>();
    return json({
      rules: result.results.map((rule) => ({
        ...publicRule(rule),
        sentCount: rule.sent_count,
        failedCount: rule.failed_count,
        lastRunAt: rule.last_run_at,
      })),
    });
  }

  if (url.pathname === "/api/overview" && request.method === "GET") {
    const owner = (await getConfig(env)).instagramUserId;
    const [totals, daily] = await Promise.all([
      env.DB.prepare(
        `SELECT COUNT(*) AS events,
          COALESCE(SUM(status = 'sent'), 0) AS sent,
          COALESCE(SUM(status = 'failed'), 0) AS failed,
          COUNT(DISTINCT CASE WHEN rule_id IS NOT NULL AND sender_id != ? THEN sender_id END) AS contacts
        FROM deliveries`,
      ).bind(owner).first<{ events: number; sent: number; failed: number; contacts: number }>(),
      env.DB.prepare(
        `SELECT date(created_at) AS day, COALESCE(SUM(status = 'sent'), 0) AS sent, COUNT(*) AS events
        FROM deliveries WHERE created_at >= date('now', '-13 days')
        GROUP BY day ORDER BY day ASC`,
      ).all<{ day: string; sent: number; events: number }>(),
    ]);
    return json({
      events: totals?.events ?? 0,
      sent: totals?.sent ?? 0,
      failed: totals?.failed ?? 0,
      contacts: totals?.contacts ?? 0,
      daily: daily.results,
    });
  }

  if (url.pathname === "/api/contacts" && request.method === "GET") {
    const result = await env.DB.prepare(
      `SELECT d.sender_id,
        MAX(d.sender_username) AS username,
        COUNT(*) AS interactions,
        COALESCE(SUM(d.status = 'sent'), 0) AS sent,
        MAX(d.created_at) AS last_seen,
        (SELECT x.incoming_text FROM deliveries x WHERE x.sender_id = d.sender_id ORDER BY x.created_at DESC, x.id DESC LIMIT 1) AS last_text,
        (SELECT x.source FROM deliveries x WHERE x.sender_id = d.sender_id ORDER BY x.created_at DESC, x.id DESC LIMIT 1) AS last_source,
        (SELECT r.keyword FROM deliveries x JOIN rules r ON r.id = x.rule_id WHERE x.sender_id = d.sender_id ORDER BY x.created_at DESC, x.id DESC LIMIT 1) AS last_keyword
      FROM deliveries d
      WHERE d.sender_id IS NOT NULL AND d.sender_id != ?
      GROUP BY d.sender_id ORDER BY last_seen DESC LIMIT 200`,
    ).bind((await getConfig(env)).instagramUserId).all();
    return json({ contacts: result.results });
  }

  if (url.pathname === "/api/settings/comment-reply" && request.method === "GET") {
    return json(await getCommentReplySettings(env));
  }

  if (url.pathname === "/api/settings/comment-reply" && request.method === "PUT") {
    const validated = validateCommentReplySettings(await readJson(request));
    if ("error" in validated) return json(validated, 400);
    await env.DB.prepare(
      "INSERT INTO comment_reply_settings (id, enabled, reply_text, updated_at) VALUES (1, ?, ?, CURRENT_TIMESTAMP) ON CONFLICT(id) DO UPDATE SET enabled = excluded.enabled, reply_text = excluded.reply_text, updated_at = CURRENT_TIMESTAMP",
    ).bind(validated.enabled ? 1 : 0, validated.text).run();
    return json(validated);
  }

  if (url.pathname === "/api/rules" && request.method === "POST") {
    const input = await readJson(request);
    const validated = validateRule(input);
    if ("error" in validated) return json(validated, 400);
    const result = await env.DB.prepare(
      "INSERT INTO rules (keyword, reply, match_mode, sources, enabled) VALUES (?, ?, ?, ?, ?)",
    ).bind(validated.keyword, validated.reply, validated.matchMode, JSON.stringify(validated.sources), validated.enabled ? 1 : 0).run();
    return json({ id: result.meta.last_row_id }, 201);
  }

  const ruleMatch = url.pathname.match(/^\/api\/rules\/(\d+)$/);
  if (ruleMatch) {
    const id = Number(ruleMatch[1]);
    if (request.method === "PUT") {
      const input = await readJson(request);
      const validated = validateRule(input);
      if ("error" in validated) return json(validated, 400);
      const result = await env.DB.prepare(
        "UPDATE rules SET keyword = ?, reply = ?, match_mode = ?, sources = ?, enabled = ?, updated_at = CURRENT_TIMESTAMP WHERE id = ?",
      ).bind(validated.keyword, validated.reply, validated.matchMode, JSON.stringify(validated.sources), validated.enabled ? 1 : 0, id).run();
      return result.meta.changes ? json({ ok: true }) : json({ error: "Rule not found" }, 404);
    }
    if (request.method === "DELETE") {
      const result = await env.DB.prepare("DELETE FROM rules WHERE id = ?").bind(id).run();
      return result.meta.changes ? json({ ok: true }) : json({ error: "Rule not found" }, 404);
    }
  }

  if (url.pathname === "/api/logs" && request.method === "GET") {
    const result = await env.DB.prepare(
      "SELECT deliveries.*, rules.keyword FROM deliveries LEFT JOIN rules ON deliveries.rule_id = rules.id ORDER BY deliveries.created_at DESC LIMIT 100",
    ).all();
    return json({ logs: result.results });
  }

  if (url.pathname === "/api/test-match" && request.method === "POST") {
    const input = await readJson(request) as { text?: unknown; source?: unknown };
    if (typeof input.text !== "string" || (input.source !== "comment" && input.source !== "dm")) {
      return json({ error: "Provide text and a valid source" }, 400);
    }
    const result = await env.DB.prepare("SELECT * FROM rules WHERE enabled = 1 ORDER BY id ASC").all<Rule>();
    const match = findMatchingRule(result.results, input.text, input.source);
    return json({ match: match ? publicRule(match) : null });
  }

  return json({ error: "Not found" }, 404);
}

async function handleSetup(request: Request, env: Env, url: URL): Promise<Response> {
  if (url.pathname === "/api/setup" && request.method === "GET") {
    let config = await getConfig(env);
    if (!config.verifyToken) {
      await writeSettings(env, { verify_token: randomToken() });
      config = await getConfig(env);
    }
    const firstSent = await env.DB.prepare("SELECT MIN(created_at) AS at FROM deliveries WHERE status = 'sent'").first<{ at: string | null }>();
    const s = config.stored;
    return json({
      instagram: {
        connected: Boolean(config.accessToken && config.instagramUserId),
        source: config.sources.accessToken,
        username: s.instagram_username ?? null,
        userId: config.instagramUserId ? mask(config.instagramUserId) : null,
        authMode: config.accessToken ? config.authMode : null,
        viaPage: Boolean(config.pageId),
        expiresAt: config.sources.accessToken === "dashboard" ? s.token_expires_at ?? null : null,
      },
      appSecret: { set: Boolean(config.appSecret), source: config.sources.appSecret },
      webhook: {
        verifyToken: config.verifyToken,
        verifyTokenSource: config.sources.verifyToken,
        verifiedAt: s.webhook_verified_at ?? null,
        lastEventAt: s.last_webhook_at ?? null,
      },
      messagesAllowed: s.messages_allowed === "1",
      firstSentAt: firstSent?.at ?? null,
    });
  }

  if (url.pathname === "/api/setup/instagram" && request.method === "PUT") {
    const input = await readJson(request) as { accessToken?: unknown; instagramUserId?: unknown };
    const accessToken = typeof input?.accessToken === "string" ? input.accessToken.trim() : "";
    const igUserIdInput = typeof input?.instagramUserId === "string" ? input.instagramUserId.trim() : "";
    if (env.META_ACCESS_TOKEN) return json({ error: "This Worker uses the META_ACCESS_TOKEN secret. Remove that secret to manage the token here." }, 409);
    if (accessToken.length < 20) return json({ error: "Paste the full access token from Meta. It starts with IG or EAA." }, 400);
    if (igUserIdInput && !/^\d{5,25}$/.test(igUserIdInput)) return json({ error: "The Instagram account ID is a long number, for example 17841400000000000." }, 400);
    const config = await getConfig(env);
    const authMode = detectAuthMode(accessToken);

    if (authMode === "unified") {
      // Sign with the saved secret, and let Meta tell us if it belongs to a different app
      // (for example the Instagram app secret saved for an older IG… token).
      let appSecret: string | undefined = config.appSecret || undefined;
      let clearSavedSecret = false;
      const lookup = () => fetchUnifiedAccount(config.graphHost, config.apiVersion, accessToken, appSecret, igUserIdInput || undefined);
      const tokenError = (error: unknown) => error instanceof AccountChoiceError
        ? json({ error: error.message, needsAccountId: true }, 400)
        : json({ error: `Meta didn't accept that token. Check you copied all of it, then try again. (Meta said: ${errorMessage(error)})` }, 400);
      let account;
      try {
        account = await lookup();
      } catch (error) {
        if (!(appSecret && /appsecret_proof/i.test(errorMessage(error)))) return tokenError(error);
        if (config.sources.appSecret === "secret") {
          return json({ error: "Your META_APP_SECRET Worker secret belongs to a different Meta app than this token. Set it to the App secret from App settings → Basic in the same app, then try again." }, 400);
        }
        // The saved secret is from another app. Drop it; the Setup page then asks for the right one.
        appSecret = undefined;
        clearSavedSecret = true;
        try {
          account = await lookup();
        } catch (retryError) {
          return tokenError(retryError);
        }
      }
      await writeSettings(env, {
        auth_mode: "unified",
        access_token: accessToken,
        instagram_user_id: account.userId,
        instagram_username: account.username || null,
        page_id: account.pageId ?? null,
        page_access_token: account.pageAccessToken ?? null,
        token_refreshed_at: null,
        token_expires_at: await fetchTokenExpiry(config.graphHost, config.apiVersion, accessToken, appSecret),
        // A secret from another Meta app can't verify this app's webhooks.
        ...(clearSavedSecret ? { app_secret: null } : {}),
      });
      return json({ username: account.username || account.userId, authMode });
    }

    let profile;
    try {
      profile = await fetchInstagramProfile(accessToken, config.apiVersion);
    } catch (error) {
      return json({ error: `Instagram didn't accept that token. Check you copied all of it, then try again. (Meta said: ${errorMessage(error)})` }, 400);
    }
    await writeSettings(env, {
      auth_mode: "instagram",
      access_token: accessToken,
      instagram_user_id: profile.userId,
      instagram_username: profile.username,
      page_id: null,
      page_access_token: null,
      token_refreshed_at: new Date().toISOString(),
      token_expires_at: new Date(Date.now() + 60 * DAY_MS).toISOString(),
      ...(config.authMode === "unified" && config.sources.appSecret === "dashboard" ? { app_secret: null } : {}),
    });
    return json({ username: profile.username, authMode });
  }

  if (url.pathname === "/api/setup/instagram" && request.method === "DELETE") {
    await writeSettings(env, { access_token: null, instagram_user_id: null, instagram_username: null, token_refreshed_at: null, token_expires_at: null, auth_mode: null, page_id: null, page_access_token: null });
    return json({ ok: true });
  }

  if (url.pathname === "/api/setup/app-secret" && request.method === "PUT") {
    const input = await readJson(request) as { appSecret?: unknown };
    const appSecret = typeof input?.appSecret === "string" ? input.appSecret.trim() : "";
    if (env.META_APP_SECRET) return json({ error: "This Worker uses the META_APP_SECRET secret. Remove that secret to manage it here." }, 409);
    if (!/^[a-f0-9]{32}$/i.test(appSecret)) return json({ error: "That doesn't look like an app secret. It's 32 letters and numbers, shown after you click Show." }, 400);
    const config = await getConfig(env);
    if (config.accessToken) {
      try {
        if (config.authMode === "unified") {
          await fetchUnifiedAccount(config.graphHost, config.apiVersion, config.accessToken, appSecret, config.instagramUserId || undefined);
        } else {
          await fetchInstagramProfile(config.accessToken, config.apiVersion, appSecret);
        }
      } catch (error) {
        const message = errorMessage(error);
        if (/appsecret_proof/i.test(message)) {
          return json({ error: config.authMode === "unified"
            ? "That secret doesn't belong to the same Meta app as your token. Copy the App secret from App settings → Basic in the same app."
            : "That secret doesn't belong to the same Meta app as your token. Copy the Instagram app secret from the same app." }, 400);
        }
      }
    }
    await writeSettings(env, { app_secret: appSecret });
    return json({ ok: true });
  }

  if (url.pathname === "/api/setup/checklist" && request.method === "PUT") {
    const input = await readJson(request) as { messagesAllowed?: unknown };
    await writeSettings(env, { messages_allowed: input?.messagesAllowed ? "1" : "0" });
    return json({ ok: true });
  }

  if (url.pathname === "/api/setup/refresh-token" && request.method === "POST") {
    try {
      const refreshed = await refreshStoredToken(env, true);
      return json({ refreshed });
    } catch (error) {
      return json({ error: `Couldn't refresh the token: ${errorMessage(error)}` }, 400);
    }
  }

  return json({ error: "Not found" }, 404);
}

function validateRule(input: unknown):
  | { keyword: string; reply: string; matchMode: "word" | "contains" | "exact"; sources: string[]; enabled: boolean }
  | { error: string } {
  if (!input || typeof input !== "object") return { error: "Invalid body" };
  const value = input as Record<string, unknown>;
  const keyword = typeof value.keyword === "string" ? value.keyword.trim() : "";
  const reply = typeof value.reply === "string" ? value.reply.trim() : "";
  const matchMode = value.matchMode;
  const sources = Array.isArray(value.sources) ? value.sources.filter((source) => source === "comment" || source === "dm") : [];
  if (!keyword || keyword.length > 80) return { error: "Keyword must be 1–80 characters" };
  if (!reply || reply.length > 1000) return { error: "Reply must be 1–1,000 characters" };
  if (matchMode !== "word" && matchMode !== "contains" && matchMode !== "exact") return { error: "Invalid match mode" };
  if (!sources.length) return { error: "Choose at least one source" };
  return { keyword, reply, matchMode, sources, enabled: value.enabled !== false };
}

function validateCommentReplySettings(input: unknown): { enabled: boolean; text: string } | { error: string } {
  if (!input || typeof input !== "object") return { error: "Invalid body" };
  const value = input as Record<string, unknown>;
  const text = typeof value.text === "string" ? value.text.trim() : "";
  if (!text || text.length > 500) return { error: "Public reply must be 1–500 characters" };
  return { enabled: value.enabled !== false, text };
}

async function getCommentReplySettings(env: Env): Promise<{ enabled: boolean; text: string }> {
  const row = await env.DB.prepare(
    "SELECT enabled, reply_text, updated_at FROM comment_reply_settings WHERE id = 1",
  ).first<CommentReplySettingsRow>();
  return {
    enabled: row ? Boolean(row.enabled) : true,
    text: row?.reply_text ?? DEFAULT_PUBLIC_COMMENT_REPLY,
  };
}

interface RuleWithStats extends Rule {
  sent_count: number;
  failed_count: number;
  last_run_at: string | null;
}

function publicRule(rule: Rule) {
  return {
    id: rule.id,
    keyword: rule.keyword,
    reply: rule.reply,
    matchMode: rule.match_mode,
    sources: JSON.parse(rule.sources) as string[],
    enabled: Boolean(rule.enabled),
    createdAt: rule.created_at,
    updatedAt: rule.updated_at,
  };
}

function isAuthorized(request: Request, expected: string): boolean {
  const value = request.headers.get("authorization")?.replace(/^Bearer\s+/i, "") ?? "";
  return Boolean(expected) && timingSafeEqual(value, expected);
}

function timingSafeEqual(a: string, b: string): boolean {
  const aBytes = new TextEncoder().encode(a);
  const bBytes = new TextEncoder().encode(b);
  const length = Math.max(aBytes.length, bBytes.length);
  let mismatch = aBytes.length ^ bBytes.length;
  for (let i = 0; i < length; i += 1) mismatch |= (aBytes[i] ?? 0) ^ (bBytes[i] ?? 0);
  return mismatch === 0;
}

async function readJson(request: Request): Promise<unknown> {
  try { return await request.json(); } catch { return null; }
}

function mask(value: string): string {
  return value.length < 8 ? "••••" : `${value.slice(0, 4)}••••${value.slice(-4)}`;
}

function errorMessage(error: unknown): string {
  return error instanceof Error ? error.message : "Unknown error";
}

function json(body: unknown, status = 200): Response {
  return new Response(JSON.stringify(body), { status, headers: JSON_HEADERS });
}
