/**
 * The only way user-supplied "return to" targets (?next=…) become redirects.
 *
 * A target must be a path on this site. Absolute URLs, protocol-relative
 * "//host", and anything browsers treat like it ("/\host", tabs or newlines
 * that the URL parser strips) fall back to `fallback`.
 */
export function safeNext(raw: unknown, fallback = "/captures"): string {
  if (typeof raw !== "string" || raw.length > 2000) return fallback;
  if (!raw.startsWith("/") || raw.startsWith("//") || raw.includes("\\")) return fallback;
  // Resolve against a sentinel origin: if the result leaves it, the browser would too.
  const base = "https://snimok.invalid";
  try {
    const u = new URL(raw, base);
    if (u.origin !== base) return fallback;
    return `${u.pathname}${u.search}${u.hash}`;
  } catch {
    return fallback;
  }
}
