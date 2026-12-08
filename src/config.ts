// Runtime configuration: Worker secrets win, otherwise values saved by the setup wizard in D1.

export type SettingKey =
  | "access_token"
  | "app_secret"
  | "instagram_user_id"
  | "instagram_username"
  | "verify_token"
  | "token_refreshed_at"
  | "token_expires_at"
  | "webhook_verified_at"
  | "last_webhook_at"
  | "messages_allowed"
  | "auth_mode"
  | "page_id"
  | "page_access_token";

export type Source = "secret" | "dashboard" | null;

export interface AppConfig {
  accessToken: string;
  appSecret: string;
  instagramUserId: string;
  verifyToken: string;
  /** "unified" for Facebook/Unified login tokens (EAA…), "instagram" for Instagram Login tokens (IG…). */
  authMode: "instagram" | "unified";
  /** Facebook Page linked to the Instagram account, when a Unified login token reaches it through a Page. */
  pageId: string;
  pageAccessToken: string;
  graphHost: string;
  apiVersion: string;
  sources: { accessToken: Source; appSecret: Source; instagramUserId: Source; verifyToken: Source };
  stored: Partial<Record<SettingKey, string>>;
}

export async function readSettings(env: Env): Promise<Partial<Record<SettingKey, string>>> {
  try {
    const result = await env.DB.prepare("SELECT key, value FROM app_settings").all<{ key: SettingKey; value: string }>();
    return Object.fromEntries(result.results.map((row) => [row.key, row.value]));
  } catch (error) {
    // Missing table means migrations haven't run yet. Keep serving with Worker secrets rather than failing every webhook.
    console.error(JSON.stringify({ event: "settings_unavailable", error: error instanceof Error ? error.message : String(error) }));
    return {};
  }
}

export async function writeSettings(env: Env, values: Partial<Record<SettingKey, string | null>>): Promise<void> {
  const statements = Object.entries(values).map(([key, value]) =>
    value === null
      ? env.DB.prepare("DELETE FROM app_settings WHERE key = ?").bind(key)
      : env.DB.prepare(
          "INSERT INTO app_settings (key, value, updated_at) VALUES (?, ?, CURRENT_TIMESTAMP) ON CONFLICT(key) DO UPDATE SET value = excluded.value, updated_at = CURRENT_TIMESTAMP",
        ).bind(key, value),
  );
  if (statements.length) await env.DB.batch(statements);
}

export async function getConfig(env: Env): Promise<AppConfig> {
  const stored = await readSettings(env);
  const pick = (secret: string | undefined, saved: string | undefined): [string, Source] =>
    secret ? [secret, "secret"] : saved ? [saved, "dashboard"] : ["", null];
  const [accessToken, accessTokenSource] = pick(env.META_ACCESS_TOKEN, stored.access_token);
  const [appSecret, appSecretSource] = pick(env.META_APP_SECRET, stored.app_secret);
  const [instagramUserId, instagramUserIdSource] = pick(env.INSTAGRAM_USER_ID, stored.instagram_user_id);
  const [verifyToken, verifyTokenSource] = pick(env.META_VERIFY_TOKEN, stored.verify_token);
  const authMode = /^EA[A-Za-z0-9]/.test(accessToken) ? "unified" : "instagram";
  // A saved Page belongs to the saved token; ignore it when a Worker secret token is in charge.
  const usePage = authMode === "unified" && accessTokenSource === "dashboard";
  return {
    accessToken,
    authMode,
    pageId: usePage ? stored.page_id ?? "" : "",
    pageAccessToken: usePage ? stored.page_access_token ?? "" : "",
    appSecret,
    instagramUserId,
    verifyToken,
    graphHost: (env.META_GRAPH_HOST || "https://graph.facebook.com").replace(/\/$/, ""),
    apiVersion: env.META_API_VERSION || "v27.0",
    sources: { accessToken: accessTokenSource, appSecret: appSecretSource, instagramUserId: instagramUserIdSource, verifyToken: verifyTokenSource },
    stored,
  };
}

export function randomToken(bytes = 24): string {
  const data = crypto.getRandomValues(new Uint8Array(bytes));
  return [...data].map((b) => b.toString(16).padStart(2, "0")).join("");
}
