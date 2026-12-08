import { describe, expect, it } from "vitest";
import { getConfig } from "../src/config";

function envWith(secrets: Partial<Env>, rows: Record<string, string>): Env {
  const DB = {
    prepare: () => ({ all: async () => ({ results: Object.entries(rows).map(([key, value]) => ({ key, value })) }) }),
  };
  return { META_API_VERSION: "v27.0", META_GRAPH_HOST: "https://graph.facebook.com", DB, ...secrets } as unknown as Env;
}

describe("getConfig", () => {
  it("uses values saved by the setup wizard when no secrets are set", async () => {
    const config = await getConfig(envWith({}, { access_token: "IGsaved", app_secret: "s", instagram_user_id: "42", verify_token: "v" }));
    expect(config).toMatchObject({ accessToken: "IGsaved", appSecret: "s", instagramUserId: "42", verifyToken: "v" });
    expect(config.sources.accessToken).toBe("dashboard");
  });

  it("prefers Worker secrets over saved values", async () => {
    const config = await getConfig(envWith({ META_ACCESS_TOKEN: "IGsecret", INSTAGRAM_USER_ID: "7" }, { access_token: "IGsaved", instagram_user_id: "42" }));
    expect(config.accessToken).toBe("IGsecret");
    expect(config.instagramUserId).toBe("7");
    expect(config.sources.accessToken).toBe("secret");
  });

  it("recognises a Unified login token and its saved Page", async () => {
    const config = await getConfig(envWith({}, { access_token: "EAAsaved", page_id: "111", page_access_token: "EAApage" }));
    expect(config).toMatchObject({ authMode: "unified", pageId: "111", pageAccessToken: "EAApage" });
  });

  it("ignores a saved Page when a Worker secret token is in charge", async () => {
    const config = await getConfig(envWith({ META_ACCESS_TOKEN: "EAAsecret" }, { access_token: "EAAsaved", page_id: "111", page_access_token: "EAApage" }));
    expect(config).toMatchObject({ authMode: "unified", pageId: "", pageAccessToken: "" });
  });

  it("reports missing values as empty", async () => {
    const config = await getConfig(envWith({}, {}));
    expect(config.accessToken).toBe("");
    expect(config.sources.appSecret).toBeNull();
  });
});

describe("getConfig before migrations", () => {
  it("falls back to Worker secrets when the settings table is missing", async () => {
    const DB = { prepare: () => ({ all: async () => { throw new Error("no such table: app_settings"); } }) };
    const env = { META_ACCESS_TOKEN: "IGsecret", DB } as unknown as Env;
    const config = await getConfig(env);
    expect(config.accessToken).toBe("IGsecret");
  });
});
