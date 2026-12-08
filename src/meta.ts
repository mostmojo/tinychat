import type { AppConfig } from "./config";
import type { NormalizedEvent } from "./types";

const INSTAGRAM_GRAPH = "https://graph.instagram.com";

type MetaMessaging = {
  sender?: { id?: string };
  recipient?: { id?: string };
  timestamp?: number | string;
  message?: {
    mid?: string;
    text?: string;
    is_echo?: boolean;
    reply_to?: { mid?: string; story?: { id?: string; url?: string } };
  };
};

type MetaPayload = {
  object?: string;
  entry?: Array<{
    id?: string;
    changes?: Array<{
      field?: string;
      value?: {
        id?: string;
        text?: string;
        from?: { id?: string; username?: string };
        media?: { id?: string; media_product_type?: string };
      } & MetaMessaging;
    }>;
    messaging?: MetaMessaging[];
  }>;
};

export function normalizeMetaEvents(payload: MetaPayload): NormalizedEvent[] {
  const events: NormalizedEvent[] = [];
  for (const entry of payload.entry ?? []) {
    const messagingItems: MetaMessaging[] = [...(entry.messaging ?? [])];

    for (const change of entry.changes ?? []) {
      const value = change.value;
      // Some deliveries (including Meta's dashboard "Test" button) wrap DMs as changes[field=messages].
      if (change.field === "messages" && value) {
        messagingItems.push(value);
        continue;
      }
      if (change.field !== "comments" || !value?.id || !value.text || !value.from?.id) continue;
      events.push({
        eventId: `comment:${value.id}`,
        source: "comment",
        senderId: value.from.id,
        username: value.from.username,
        text: value.text,
        commentId: value.id,
      });
    }

    for (const item of messagingItems) {
      const message = item.message;
      if (!item.sender?.id || !message?.mid || !message.text || message.is_echo) continue;
      if (item.sender.id === entry.id || item.sender.id === item.recipient?.id) continue;
      events.push({
        eventId: `dm:${message.mid}`,
        source: "dm",
        senderId: item.sender.id,
        text: message.text,
      });
    }
  }
  return events;
}

/** Content-free outline of a webhook payload, for diagnosing deliveries that produce no events. */
export function describeMetaPayload(payload: MetaPayload): unknown {
  return {
    object: payload.object,
    entries: (payload.entry ?? []).map((entry) => ({
      keys: Object.keys(entry),
      changes: (entry.changes ?? []).map((change) => ({
        field: change.field,
        valueKeys: change.value ? Object.keys(change.value) : [],
        mediaType: change.value?.media?.media_product_type,
      })),
      messaging: (entry.messaging ?? []).map((item) => ({
        keys: Object.keys(item),
        messageKeys: item.message ? Object.keys(item.message) : [],
        isEcho: item.message?.is_echo ?? false,
        replyToStory: Boolean(item.message?.reply_to?.story),
        fromSelf: item.sender?.id === entry.id || item.sender?.id === item.recipient?.id,
      })),
    })),
  };
}

export async function verifyMetaSignature(rawBody: ArrayBuffer, signature: string | null, secret: string): Promise<boolean> {
  if (!signature?.startsWith("sha256=") || !secret) return false;
  const suppliedHex = signature.slice(7);
  if (!/^[a-f0-9]{64}$/i.test(suppliedHex)) return false;
  const key = await crypto.subtle.importKey(
    "raw",
    new TextEncoder().encode(secret),
    { name: "HMAC", hash: "SHA-256" },
    false,
    ["verify"],
  );
  return crypto.subtle.verify("HMAC", key, hexToArrayBuffer(suppliedHex), rawBody);
}

/** Which token and object ID a reply goes out with. Unified login tokens linked to a Facebook Page send as that Page. */
async function replyCredentials(config: AppConfig): Promise<{ senderId: string; token: string; proof: string | null }> {
  const viaPage = config.authMode === "unified" && config.pageId && config.pageAccessToken;
  const token = viaPage ? config.pageAccessToken : config.accessToken;
  const senderId = viaPage ? config.pageId : config.instagramUserId;
  // Instagram Login apps have their own Instagram app secret, which can't sign graph.facebook.com calls.
  const proof = config.authMode === "unified" && config.appSecret ? await hmacHex(config.appSecret, token) : null;
  return { senderId, token, proof };
}

function withProof(url: string, proof: string | null): string {
  return proof ? `${url}?appsecret_proof=${proof}` : url;
}

export async function sendInstagramReply(config: AppConfig, event: NormalizedEvent, text: string): Promise<string> {
  const recipient = event.source === "comment"
    ? { comment_id: event.commentId }
    : { id: event.senderId };
  const { senderId, token, proof } = await replyCredentials(config);
  const response = await fetch(withProof(`${config.graphHost}/${config.apiVersion}/${encodeURIComponent(senderId)}/messages`, proof), {
    method: "POST",
    headers: {
      "Authorization": `Bearer ${token}`,
      "Content-Type": "application/json",
    },
    body: JSON.stringify({ recipient, message: { text } }),
  });

  const result = await response.json<{ message_id?: string; id?: string; error?: { message?: string } }>();
  if (!response.ok) throw new Error(result.error?.message ?? `Meta returned HTTP ${response.status}`);
  return result.message_id ?? result.id ?? "sent";
}

export async function sendInstagramCommentReply(config: AppConfig, commentId: string, text: string): Promise<string> {
  const { token, proof } = await replyCredentials(config);
  const response = await fetch(withProof(`${config.graphHost}/${config.apiVersion}/${encodeURIComponent(commentId)}/replies`, proof), {
    method: "POST",
    headers: {
      "Authorization": `Bearer ${token}`,
      "Content-Type": "application/json",
    },
    body: JSON.stringify({ message: text }),
  });

  const result = await response.json<{ id?: string; error?: { message?: string } }>();
  if (!response.ok) throw new Error(result.error?.message ?? `Meta returned HTTP ${response.status}`);
  return result.id ?? "replied";
}

export interface InstagramProfile {
  userId: string;
  username: string;
}

/** Looks up the account behind an Instagram Login token. With an app secret, Meta also checks it matches the token's app. */
export async function fetchInstagramProfile(accessToken: string, apiVersion: string, appSecret?: string): Promise<InstagramProfile> {
  const url = new URL(`${INSTAGRAM_GRAPH}/${apiVersion}/me`);
  url.searchParams.set("fields", "user_id,username");
  if (appSecret) url.searchParams.set("appsecret_proof", await hmacHex(appSecret, accessToken));
  const response = await fetch(url, { headers: { Authorization: `Bearer ${accessToken}` } });
  const raw = await response.text();
  const result = JSON.parse(raw) as { username?: string; error?: { message?: string } };
  // Read the ID from the raw text: 17-digit IDs lose precision if Meta sends them as JSON numbers.
  const userId = raw.match(/"user_id"\s*:\s*"?(\d+)/)?.[1];
  if (!response.ok || !result.username || !userId) throw new Error(result.error?.message ?? `Instagram returned HTTP ${response.status}`);
  return { userId, username: result.username };
}

/** Extends a long-lived Instagram Login token by another 60 days. The token must be at least 24 hours old. */
export async function refreshInstagramToken(accessToken: string): Promise<{ accessToken: string; expiresIn: number }> {
  const url = new URL(`${INSTAGRAM_GRAPH}/refresh_access_token`);
  url.searchParams.set("grant_type", "ig_refresh_token");
  url.searchParams.set("access_token", accessToken);
  const response = await fetch(url);
  const result = await response.json<{ access_token?: string; expires_in?: number; error?: { message?: string } }>();
  if (!response.ok || !result.access_token) throw new Error(result.error?.message ?? `Instagram returned HTTP ${response.status}`);
  return { accessToken: result.access_token, expiresIn: result.expires_in ?? 60 * 24 * 3600 };
}

export type AuthMode = "instagram" | "unified";

/**
 * Instagram Login tokens start with "IG". Unified login (Facebook Login for Business) tokens,
 * the only kind Meta gives apps created since late 2026, start with "EA".
 */
export function detectAuthMode(token: string): AuthMode {
  return /^EA[A-Za-z0-9]/.test(token.trim()) ? "unified" : "instagram";
}

export interface UnifiedAccount extends InstagramProfile {
  /** Set when the Instagram account is linked to a Facebook Page the token manages. */
  pageId?: string;
  pageAccessToken?: string;
}

export class AccountChoiceError extends Error {}

async function graphGet<T>(graphHost: string, apiVersion: string, path: string, token: string, params: Record<string, string>, appSecret?: string): Promise<T> {
  const url = new URL(`${graphHost}/${apiVersion}/${path}`);
  for (const [key, value] of Object.entries(params)) url.searchParams.set(key, value);
  if (appSecret) url.searchParams.set("appsecret_proof", await hmacHex(appSecret, token));
  const response = await fetch(url, { headers: { Authorization: `Bearer ${token}` } });
  // Keep 17-digit IDs exact: quote any bare numeric "id" before parsing.
  const raw = (await response.text()).replace(/"(id|user_id)"\s*:\s*(\d{15,})/g, '"$1":"$2"');
  const result = JSON.parse(raw) as T & { error?: { message?: string } };
  if (!response.ok || result.error) throw new Error(result.error?.message ?? `Meta returned HTTP ${response.status}`);
  return result;
}

type PagesResponse = {
  data?: Array<{ id?: string; access_token?: string; instagram_business_account?: { id?: string; username?: string } }>;
};

async function linkedPages(graphHost: string, apiVersion: string, token: string, appSecret?: string): Promise<UnifiedAccount[]> {
  try {
    const pages = await graphGet<PagesResponse>(graphHost, apiVersion, "me/accounts", token, {
      fields: "id,access_token,instagram_business_account{id,username}",
      limit: "100",
    }, appSecret);
    return (pages.data ?? []).flatMap((page) => {
      const ig = page.instagram_business_account;
      return ig?.id && page.id ? [{ userId: ig.id, username: ig.username ?? "", pageId: page.id, pageAccessToken: page.access_token }] : [];
    });
  } catch {
    // System-user tokens without Page permissions can't list Pages. That's fine: they reach Instagram directly.
    return [];
  }
}

/**
 * Finds the Instagram account behind a Unified login token. Tries the Pages the token manages first,
 * then the Instagram accounts assigned to a system user. Pass igUserId when the token reaches several accounts.
 */
export async function fetchUnifiedAccount(graphHost: string, apiVersion: string, token: string, appSecret?: string, igUserId?: string): Promise<UnifiedAccount> {
  const pages = await linkedPages(graphHost, apiVersion, token, appSecret);
  if (igUserId) {
    const account = await graphGet<{ id?: string; username?: string }>(graphHost, apiVersion, encodeURIComponent(igUserId), token, { fields: "id,username" }, appSecret);
    if (!account.id) throw new Error("Meta didn't return that Instagram account");
    const page = pages.find((item) => item.userId === account.id);
    return { userId: account.id, username: account.username ?? "", pageId: page?.pageId, pageAccessToken: page?.pageAccessToken };
  }

  let candidates = pages;
  if (!candidates.length) {
    try {
      const assigned = await graphGet<{ data?: Array<{ id?: string; username?: string }> }>(graphHost, apiVersion, "me/assigned_instagram_accounts", token, { fields: "id,username" }, appSecret);
      candidates = (assigned.data ?? []).flatMap((item) => (item.id ? [{ userId: item.id, username: item.username ?? "" }] : []));
    } catch {
      candidates = [];
    }
  }
  if (!candidates.length) {
    // Prove the token itself works, so the error points at the missing account rather than a bad token.
    await graphGet(graphHost, apiVersion, "me", token, { fields: "id" }, appSecret);
    throw new AccountChoiceError("Meta accepted the token, but it can't see an Instagram account yet. Check the token has your Instagram account assigned, or paste your Instagram account ID below.");
  }
  if (candidates.length > 1) {
    const list = candidates.map((item) => `@${item.username || "?"} (${item.userId})`).join(", ");
    throw new AccountChoiceError(`This token reaches more than one Instagram account: ${list}. Paste the ID of the one TinyChat should use below.`);
  }
  return candidates[0]!;
}

/** Stored in place of a date when Meta wouldn't say when the token expires. */
export const EXPIRY_UNKNOWN = "unknown";

/**
 * When a Unified login token expires, null if it never does (system-user tokens set to "Never"),
 * or EXPIRY_UNKNOWN if Meta wouldn't say, so a 60-day token is never shown as "doesn't expire".
 */
export async function fetchTokenExpiry(graphHost: string, apiVersion: string, token: string, appSecret?: string): Promise<string | null> {
  try {
    const result = await graphGet<{ data?: { expires_at?: number } }>(graphHost, apiVersion, "debug_token", token, { input_token: token }, appSecret);
    const seconds = result.data?.expires_at;
    if (typeof seconds !== "number") return EXPIRY_UNKNOWN;
    return seconds > 0 ? new Date(seconds * 1000).toISOString() : null;
  } catch {
    return EXPIRY_UNKNOWN;
  }
}

async function hmacHex(secret: string, message: string): Promise<string> {
  const key = await crypto.subtle.importKey("raw", new TextEncoder().encode(secret), { name: "HMAC", hash: "SHA-256" }, false, ["sign"]);
  const signature = await crypto.subtle.sign("HMAC", key, new TextEncoder().encode(message));
  return [...new Uint8Array(signature)].map((b) => b.toString(16).padStart(2, "0")).join("");
}

function hexToArrayBuffer(hex: string): ArrayBuffer {
  const pairs = hex.match(/.{2}/g) ?? [];
  const bytes = new Uint8Array(pairs.length);
  pairs.forEach((pair, index) => { bytes[index] = Number.parseInt(pair, 16); });
  return bytes.buffer;
}
