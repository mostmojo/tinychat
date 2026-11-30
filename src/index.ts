import { findMatchingRule } from "./matching";
import { describeMetaPayload, normalizeMetaEvents, sendInstagramCommentReply, sendInstagramReply, verifyMetaSignature } from "./meta";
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
} satisfies ExportedHandler<Env>;

async function handleWebhook(request: Request, env: Env, ctx: ExecutionContext): Promise<Response> {
  const url = new URL(request.url);
  if (request.method === "GET") {
    const mode = url.searchParams.get("hub.mode");
    const token = url.searchParams.get("hub.verify_token");
    const challenge = url.searchParams.get("hub.challenge");
    if (mode === "subscribe" && challenge && timingSafeEqual(token ?? "", env.META_VERIFY_TOKEN)) {
      return new Response(challenge, { headers: { "content-type": "text/plain" } });
    }
    return new Response("Webhook verification failed", { status: 403 });
  }

  if (request.method !== "POST") return new Response("Method not allowed", { status: 405 });
  const rawBody = await request.arrayBuffer();
  const valid = await verifyMetaSignature(rawBody, request.headers.get("x-hub-signature-256"), env.META_APP_SECRET);
  if (!valid) return new Response("Invalid signature", { status: 401 });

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
  for (const event of events) ctx.waitUntil(processEvent(env, event));
  return new Response("EVENT_RECEIVED", { status: 200 });
}

async function processEvent(env: Env, event: NormalizedEvent): Promise<void> {
  const existing = await env.DB.prepare("SELECT id FROM deliveries WHERE event_id = ?").bind(event.eventId).first();
  if (existing) return;

  const result = await env.DB.prepare("SELECT * FROM rules WHERE enabled = 1 ORDER BY id ASC").all<Rule>();
  const rule = findMatchingRule(result.results, event.text, event.source);
  if (!rule) {
    await logDelivery(env, event, null, "ignored", null, null);
    return;
  }

  try {
    const responseId = await sendInstagramReply(env, event, rule.reply);
    let secondaryError: string | null = null;
    if (event.source === "comment" && event.commentId) {
      try {
        const settings = await getCommentReplySettings(env);
        if (settings.enabled) {
          const commentReplyId = await sendInstagramCommentReply(env, event.commentId, settings.text);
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
  if (!isAuthorized(request, env.ADMIN_TOKEN)) return json({ error: "Unauthorized" }, 401);

  if (url.pathname === "/api/status" && request.method === "GET") {
    return json({
      connected: Boolean(env.META_ACCESS_TOKEN && env.INSTAGRAM_USER_ID),
      instagramUserId: env.INSTAGRAM_USER_ID ? mask(env.INSTAGRAM_USER_ID) : null,
      kitConfigured: Boolean(env.KIT_API_KEY && env.KIT_FORM_ID),
      webhookPath: "/webhook",
    });
  }

  if (url.pathname === "/api/rules" && request.method === "GET") {
    const result = await env.DB.prepare("SELECT * FROM rules ORDER BY created_at ASC").all<Rule>();
    return json({ rules: result.results.map(publicRule) });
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
