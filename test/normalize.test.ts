import { describe, expect, it } from "vitest";
import { normalizeMetaEvents } from "../src/meta";

const OWNER = "17841400000000000";
const FAN = "9988776655";

describe("normalizeMetaEvents", () => {
  it("treats a story reply as a DM", () => {
    const events = normalizeMetaEvents({
      object: "instagram",
      entry: [{
        id: OWNER,
        messaging: [{
          sender: { id: FAN },
          recipient: { id: OWNER },
          timestamp: 1764500000000,
          message: { mid: "mid-story-1", text: "Swipe", reply_to: { story: { id: "story-1", url: "https://cdn/story" } } },
        }],
      }],
    });
    expect(events).toEqual([{ eventId: "dm:mid-story-1", source: "dm", senderId: FAN, text: "Swipe" }]);
  });

  it("accepts DMs wrapped as changes[field=messages]", () => {
    const events = normalizeMetaEvents({
      object: "instagram",
      entry: [{
        id: OWNER,
        changes: [{
          field: "messages",
          value: {
            sender: { id: FAN },
            recipient: { id: OWNER },
            message: { mid: "mid-2", text: "brain", reply_to: { story: { id: "s", url: "u" } } },
          },
        }],
      }],
    });
    expect(events).toEqual([{ eventId: "dm:mid-2", source: "dm", senderId: FAN, text: "brain" }]);
  });

  it("ignores echoes of the account's own messages", () => {
    const events = normalizeMetaEvents({
      entry: [{
        id: OWNER,
        messaging: [{ sender: { id: OWNER }, recipient: { id: FAN }, message: { mid: "m", text: "swipe", is_echo: true } }],
      }],
    });
    expect(events).toEqual([]);
  });
});
