import { afterEach, describe, expect, it, vi } from "vitest";
import type { AppConfig } from "../src/config";
import { fetchInstagramProfile, sendInstagramCommentReply } from "../src/meta";

function config(): AppConfig {
  return {
    accessToken: "test-token",
    appSecret: "",
    instagramUserId: "1784",
    verifyToken: "",
    graphHost: "https://graph.facebook.com",
    apiVersion: "v27.0",
    sources: { accessToken: "secret", appSecret: null, instagramUserId: "secret", verifyToken: null },
    stored: {},
  };
}

describe("sendInstagramCommentReply", () => {
  afterEach(() => vi.restoreAllMocks());

  it("posts a public reply to the matched Instagram comment", async () => {
    const fetchMock = vi.spyOn(globalThis, "fetch").mockResolvedValue(
      Response.json({ id: "reply-123" }),
    );
    const env = config();

    await expect(sendInstagramCommentReply(env, "comment/123", "Sent! Check your DMs")).resolves.toBe("reply-123");
    expect(fetchMock).toHaveBeenCalledWith(
      "https://graph.facebook.com/v27.0/comment%2F123/replies",
      expect.objectContaining({
        method: "POST",
        body: JSON.stringify({ message: "Sent! Check your DMs" }),
      }),
    );
  });

  it("surfaces Meta API failures", async () => {
    vi.spyOn(globalThis, "fetch").mockResolvedValue(
      Response.json({ error: { message: "Permission denied" } }, { status: 403 }),
    );
    const env = config();

    await expect(sendInstagramCommentReply(env, "comment-123", "Sent")).rejects.toThrow("Permission denied");
  });
});

describe("fetchInstagramProfile", () => {
  afterEach(() => vi.restoreAllMocks());

  it("returns the professional account ID and username", async () => {
    const fetchMock = vi.spyOn(globalThis, "fetch").mockResolvedValue(new Response('{"user_id":17841400000000001,"username":"maker"}'));
    await expect(fetchInstagramProfile("IGtoken", "v27.0")).resolves.toEqual({ userId: "17841400000000001", username: "maker" });
    const url = fetchMock.mock.calls[0]?.[0] as URL;
    expect(url.origin).toBe("https://graph.instagram.com");
    expect(url.searchParams.has("appsecret_proof")).toBe(false);
  });

  it("signs the request with appsecret_proof when given a secret", async () => {
    const fetchMock = vi.spyOn(globalThis, "fetch").mockResolvedValue(Response.json({ user_id: "1", username: "maker" }));
    await fetchInstagramProfile("IGtoken", "v27.0", "0123456789abcdef0123456789abcdef");
    const url = fetchMock.mock.calls[0]?.[0] as URL;
    expect(url.searchParams.get("appsecret_proof")).toMatch(/^[a-f0-9]{64}$/);
  });
});
