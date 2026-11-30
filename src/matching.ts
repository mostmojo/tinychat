import type { Rule } from "./types";

export function normalizeText(input: string): string {
  return input.normalize("NFKC").trim().toLocaleLowerCase("en");
}

export function ruleMatches(rule: Rule, text: string, source: "comment" | "dm"): boolean {
  if (!rule.enabled) return false;
  const sources = safeSources(rule.sources);
  if (!sources.includes(source)) return false;

  const incoming = normalizeText(text);
  const keyword = normalizeText(rule.keyword);
  if (!incoming || !keyword) return false;

  if (rule.match_mode === "exact") return incoming === keyword;
  if (rule.match_mode === "contains") return incoming.includes(keyword);

  const escaped = keyword.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
  return new RegExp(`(^|[^\\p{L}\\p{N}_])${escaped}($|[^\\p{L}\\p{N}_])`, "iu").test(incoming);
}

export function findMatchingRule(
  rules: Rule[],
  text: string,
  source: "comment" | "dm",
): Rule | undefined {
  return rules.find((rule) => ruleMatches(rule, text, source));
}

function safeSources(value: string): string[] {
  try {
    const parsed: unknown = JSON.parse(value);
    return Array.isArray(parsed) ? parsed.filter((item): item is string => typeof item === "string") : [];
  } catch {
    return [];
  }
}
