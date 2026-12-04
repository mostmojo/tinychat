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

export async function sendInstagramReply(config: AppConfig, event: NormalizedEvent, text: string): Promise<string> {
  const recipient = event.source === "comment"
    ? { comment_id: event.commentId }
    : { id: event.senderId };
  const response = await fetch(`${config.graphHost}/${config.apiVersion}/${encodeURIComponent(config.instagramUserId)}/messages`, {
    method: "POST",
    headers: {
      "Authorization": `Bearer ${config.accessToken}`,
      "Content-Type": "application/json",
    },
    body: JSON.stringify({ recipient, message: { text } }),
  });

  const result = await response.json<{ message_id?: string; id?: string; error?: { message?: string } }>();
  if (!response.ok) throw new Error(result.error?.message ?? `Meta returned HTTP ${response.status}`);
  return result.message_id ?? result.id ?? "sent";
}

export async function sendInstagramCommentReply(config: AppConfig, commentId: string, text: string): Promise<string> {
  const response = await fetch(`${config.graphHost}/${config.apiVersion}/${encodeURIComponent(commentId)}/replies`, {
    method: "POST",
    headers: {
      "Authorization": `Bearer ${config.accessToken}`,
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
