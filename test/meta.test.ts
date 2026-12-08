import { afterEach, describe, expect, it, vi } from "vitest";
import type { AppConfig } from "../src/config";
import { AccountChoiceError, EXPIRY_UNKNOWN, detectAuthMode, fetchInstagramProfile, fetchTokenExpiry, fetchUnifiedAccount, sendInstagramCommentReply, sendInstagramReply } from "../src/meta";

function config(overrides: Partial<AppConfig> = {}): AppConfig {
  return {
    accessToken: "test-token",
    authMode: "instagram",
    pageId: "",
    pageAccessToken: "",
    appSecret: "",
    instagramUserId: "1784",
    verifyToken: "",
    graphHost: "https://graph.facebook.com",
    apiVersion: "v27.0",
    sources: { accessToken: "secret", appSecret: null, instagramUserId: "secret", verifyToken: null },
    stored: {},
    ...overrides,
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

describe("detectAuthMode", () => {
  it("tells Instagram Login tokens from Unified login tokens", () => {
    expect(detectAuthMode("IGAAabc123")).toBe("instagram");
    expect(detectAuthMode("EAAGm0PX4ZCpsBA")).toBe("unified");
    expect(detectAuthMode("  EAAB123")).toBe("unified");
  });
});

describe("Unified login", () => {
  afterEach(() => vi.restoreAllMocks());
  const host = "https://graph.facebook.com";

  it("finds the Instagram account through the linked Facebook Page", async () => {
    const fetchMock = vi.spyOn(globalThis, "fetch").mockResolvedValue(new Response(
      '{"data":[{"id":"111","access_token":"EAApage","instagram_business_account":{"id":17841400000000001,"username":"maker"}},{"id":"222","access_token":"EAAother"}]}',
    ));
    await expect(fetchUnifiedAccount(host, "v27.0", "EAAuser")).resolves.toEqual({
      userId: "17841400000000001", username: "maker", pageId: "111", pageAccessToken: "EAApage",
    });
    const url = fetchMock.mock.calls[0]?.[0] as URL;
    expect(url.origin).toBe(host);
    expect(url.pathname).toBe("/v27.0/me/accounts");
  });

  it("falls back to the Instagram accounts assigned to a system user", async () => {
    vi.spyOn(globalThis, "fetch")
      .mockResolvedValueOnce(Response.json({ error: { message: "(#200) pages_show_list missing" } }, { status: 403 }))
      .mockResolvedValueOnce(Response.json({ data: [{ id: "1784", username: "maker" }] }));
    await expect(fetchUnifiedAccount(host, "v27.0", "EAAsystem")).resolves.toEqual({ userId: "1784", username: "maker" });
  });

  it("asks which account to use when the token reaches several", async () => {
    vi.spyOn(globalThis, "fetch").mockResolvedValue(Response.json({ data: [
      { id: "1", access_token: "a", instagram_business_account: { id: "11", username: "one" } },
      { id: "2", access_token: "b", instagram_business_account: { id: "22", username: "two" } },
    ] }));
    await expect(fetchUnifiedAccount(host, "v27.0", "EAAuser")).rejects.toBeInstanceOf(AccountChoiceError);
  });

  it("uses the account ID you give it, and still picks up its Page", async () => {
    vi.spyOn(globalThis, "fetch")
      .mockResolvedValueOnce(Response.json({ data: [
        { id: "1", access_token: "a", instagram_business_account: { id: "11", username: "one" } },
        { id: "2", access_token: "b", instagram_business_account: { id: "22", username: "two" } },
      ] }))
      .mockResolvedValueOnce(Response.json({ id: "22", username: "two" }));
    await expect(fetchUnifiedAccount(host, "v27.0", "EAAuser", undefined, "22")).resolves.toEqual({
      userId: "22", username: "two", pageId: "2", pageAccessToken: "b",
    });
  });

  it("sends DMs as the linked Page with the Page token, signed with the app secret", async () => {
    const fetchMock = vi.spyOn(globalThis, "fetch").mockResolvedValue(Response.json({ message_id: "m1" }));
    const env = config({ authMode: "unified", accessToken: "EAAuser", pageId: "111", pageAccessToken: "EAApage", appSecret: "0123456789abcdef0123456789abcdef" });
    await sendInstagramReply(env, { eventId: "comment:9", source: "comment", senderId: "5", text: "swipe", commentId: "9" }, "Here you go");
    const [url, init] = fetchMock.mock.calls[0]!;
    expect(String(url)).toMatch(/^https:\/\/graph\.facebook\.com\/v27\.0\/111\/messages\?appsecret_proof=[a-f0-9]{64}$/);
    expect((init as RequestInit).headers).toMatchObject({ Authorization: "Bearer EAApage" });
  });

  it("keeps Instagram Login sends unsigned and addressed to the Instagram account", async () => {
    const fetchMock = vi.spyOn(globalThis, "fetch").mockResolvedValue(Response.json({ message_id: "m1" }));
    await sendInstagramReply(config({ appSecret: "0123456789abcdef0123456789abcdef" }), { eventId: "dm:1", source: "dm", senderId: "5", text: "swipe" }, "Hi");
    expect(fetchMock.mock.calls[0]?.[0]).toBe("https://graph.facebook.com/v27.0/1784/messages");
  });

  it("reads the token's expiry, signed with the app secret", async () => {
    const fetchMock = vi.spyOn(globalThis, "fetch").mockResolvedValue(Response.json({ data: { expires_at: 1767225600 } }));
    await expect(fetchTokenExpiry(host, "v27.0", "EAAuser", "0123456789abcdef0123456789abcdef")).resolves.toBe("2026-01-01T00:00:00.000Z");
    expect((fetchMock.mock.calls[0]?.[0] as URL).searchParams.get("appsecret_proof")).toMatch(/^[a-f0-9]{64}$/);
  });

  it("says never only when Meta says never", async () => {
    vi.spyOn(globalThis, "fetch").mockResolvedValue(Response.json({ data: { expires_at: 0 } }));
    await expect(fetchTokenExpiry(host, "v27.0", "EAAsystem")).resolves.toBeNull();
  });

  it("marks the expiry unknown when Meta won't say, instead of claiming it never expires", async () => {
    vi.spyOn(globalThis, "fetch").mockResolvedValue(Response.json({ error: { message: "API calls from the server require an appsecret_proof argument" } }, { status: 400 }));
    await expect(fetchTokenExpiry(host, "v27.0", "EAAuser")).resolves.toBe(EXPIRY_UNKNOWN);
  });
});
