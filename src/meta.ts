import type { NormalizedEvent } from "./types";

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

export async function sendInstagramReply(env: Env, event: NormalizedEvent, text: string): Promise<string> {
  const recipient = event.source === "comment"
    ? { comment_id: event.commentId }
    : { id: event.senderId };
  const base = env.META_GRAPH_HOST.replace(/\/$/, "");
  const response = await fetch(`${base}/${env.META_API_VERSION}/${encodeURIComponent(env.INSTAGRAM_USER_ID)}/messages`, {
    method: "POST",
    headers: {
      "Authorization": `Bearer ${env.META_ACCESS_TOKEN}`,
      "Content-Type": "application/json",
    },
    body: JSON.stringify({ recipient, message: { text } }),
  });

  const result = await response.json<{ message_id?: string; id?: string; error?: { message?: string } }>();
  if (!response.ok) throw new Error(result.error?.message ?? `Meta returned HTTP ${response.status}`);
  return result.message_id ?? result.id ?? "sent";
}

export async function sendInstagramCommentReply(env: Env, commentId: string, text: string): Promise<string> {
  const base = env.META_GRAPH_HOST.replace(/\/$/, "");
  const response = await fetch(`${base}/${env.META_API_VERSION}/${encodeURIComponent(commentId)}/replies`, {
    method: "POST",
    headers: {
      "Authorization": `Bearer ${env.META_ACCESS_TOKEN}`,
      "Content-Type": "application/json",
    },
    body: JSON.stringify({ message: text }),
  });

  const result = await response.json<{ id?: string; error?: { message?: string } }>();
  if (!response.ok) throw new Error(result.error?.message ?? `Meta returned HTTP ${response.status}`);
  return result.id ?? "replied";
}

function hexToArrayBuffer(hex: string): ArrayBuffer {
  const pairs = hex.match(/.{2}/g) ?? [];
  const bytes = new Uint8Array(pairs.length);
  pairs.forEach((pair, index) => { bytes[index] = Number.parseInt(pair, 16); });
  return bytes.buffer;
}
