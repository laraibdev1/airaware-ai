import {
  COMMUTES,
  GROUPS,
  LANGUAGES,
  type CommuteMode,
  type Group,
  type Language,
} from "./aqi";

export const num = (v: unknown, min: number, max: number) =>
  typeof v === "number" && Number.isFinite(v) && v >= min && v <= max ? v : null;

/** Strictly parses query string coordinates, rejecting null/empty/whitespace values. */
export const coordParam = (raw: string | null, min: number, max: number) => {
  if (raw == null || raw.trim() === "") return null;
  return num(Number(raw), min, max);
};

export const groupsOf = (v: unknown): Group[] =>
  Array.isArray(v)
    ? Array.from(new Set(v.filter((g): g is Group => GROUPS.includes(g))))
    : [];

export const commuteOf = (v: unknown): CommuteMode | null =>
  typeof v === "string" && COMMUTES.includes(v as CommuteMode) ? (v as CommuteMode) : null;

export const languageOf = (v: unknown): Language =>
  typeof v === "string" && LANGUAGES.includes(v as Language) ? (v as Language) : "en";

/** Strips control characters and newlines so untrusted text cannot forge prompt sections. */
export const sanitizeText = (v: unknown, maxLen: number) =>
  String(v ?? "")
    .replace(/[\u0000-\u001f\u007f]+/g, " ")
    .trim()
    .slice(0, maxLen);

const hits = new Map<string, number[]>();

export function limited(ip: string, max = 20, ms = 60_000) {
  const now = Date.now();
  // Prune expired buckets periodically so long-lived servers do not leak memory.
  if (hits.size > 500) {
    for (const [key, timestamps] of hits) {
      const fresh = timestamps.filter((t) => now - t < ms);
      if (fresh.length === 0) hits.delete(key);
      else hits.set(key, fresh);
    }
  }
  const h = (hits.get(ip) ?? []).filter((t) => now - t < ms);
  h.push(now);
  hits.set(ip, h);
  return h.length > max;
}

export function resetRateLimit() {
  hits.clear();
}
