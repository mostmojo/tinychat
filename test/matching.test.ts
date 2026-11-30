import { describe, expect, it } from "vitest";
import { findMatchingRule, ruleMatches } from "../src/matching";
import type { Rule } from "../src/types";

const rule: Rule = {
  id: 1,
  keyword: "brain",
  reply: "link",
  match_mode: "word",
  sources: '["comment","dm"]',
  enabled: 1,
  created_at: "",
  updated_at: "",
};

describe("ruleMatches", () => {
  it("matches case-insensitive standalone keywords", () => {
    expect(ruleMatches(rule, "Send me the BRAIN please", "comment")).toBe(true);
  });

  it("does not match part of another word in word mode", () => {
    expect(ruleMatches(rule, "brainstorm", "comment")).toBe(false);
  });

  it("respects source selection", () => {
    expect(ruleMatches({ ...rule, sources: '["dm"]' }, "brain", "comment")).toBe(false);
  });

  it("supports exact and contains modes", () => {
    expect(ruleMatches({ ...rule, match_mode: "exact" }, " brain ", "dm")).toBe(true);
    expect(ruleMatches({ ...rule, match_mode: "contains" }, "brainstorm", "dm")).toBe(true);
  });

  it("matches brain, swipe, and micro regardless of capitalization", () => {
    const rules = ["brain", "swipe", "micro"].map((keyword, index) => ({
      ...rule,
      id: index + 1,
      keyword,
    }));

    expect(findMatchingRule(rules, "BRAIN", "comment")?.keyword).toBe("brain");
    expect(findMatchingRule(rules, "Can I get Swipe please?", "comment")?.keyword).toBe("swipe");
    expect(findMatchingRule(rules, "send me MiCrO", "comment")?.keyword).toBe("micro");
  });
});
