import { afterEach, describe, expect, it, vi } from "vitest";
import { sendInstagramCommentReply } from "../src/meta";

describe("sendInstagramCommentReply", () => {
  afterEach(() => vi.restoreAllMocks());

  it("posts a public reply to the matched Instagram comment", async () => {
    const fetchMock = vi.spyOn(globalThis, "fetch").mockResolvedValue(
      Response.json({ id: "reply-123" }),
    );
    const env = {
      META_GRAPH_HOST: "https://graph.facebook.com",
      META_API_VERSION: "v27.0",
      META_ACCESS_TOKEN: "test-token",
    } as Env;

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
    const env = {
      META_GRAPH_HOST: "https://graph.facebook.com",
      META_API_VERSION: "v27.0",
      META_ACCESS_TOKEN: "test-token",
    } as Env;

    await expect(sendInstagramCommentReply(env, "comment-123", "Sent")).rejects.toThrow("Permission denied");
  });
});
