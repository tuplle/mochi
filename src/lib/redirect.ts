/**
 * A post-login redirect target must be a path on this site. Anything else
 * (absolute URLs, protocol-relative `//host`, backslash tricks) falls back to
 * `fallback`: this is the open-redirect guard for the "return to where you were" flow.
 */
export function safeRedirectPath(value: unknown, fallback = "/"): string {
  if (typeof value !== "string") return fallback;
  if (!value.startsWith("/") || value.startsWith("//") || value.includes("\\")) return fallback;
  // eslint-disable-next-line no-control-regex -- rejecting control characters is the point
  if (/[\u0000-\u001f]/.test(value)) return fallback;
  try {
    const url = new URL(value, "http://placeholder.invalid");
    if (url.origin !== "http://placeholder.invalid") return fallback;
    // `/..//host` normalizes to `//host`, which a browser reads as another site
    if (url.pathname.startsWith("//")) return fallback;
    return url.pathname + url.search + url.hash;
  } catch {
    return fallback;
  }
}

export function loginUrl(returnTo: string): string {
  return `/login/?redirectTo=${encodeURIComponent(safeRedirectPath(returnTo))}`;
}
