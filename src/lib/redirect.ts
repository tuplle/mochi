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
    const url = new URL(value, "https://placeholder.invalid");
    // Stryker disable next-line ConditionalExpression: unreachable after the checks above, a second line of defence
    if (url.origin !== "https://placeholder.invalid") return fallback;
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

/**
 * The invitation page behind what somebody pasted: a share link of this site
 * (with or without the scheme), its path, or the bare token. `null` otherwise.
 * The result is built from the token alone, so it can never lead elsewhere.
 */
export function invitePath(value: unknown, origin: string): string | null {
  if (typeof value !== "string") return null;
  let text = value.trim();
  const { host, protocol } = new URL(origin);
  if (text.startsWith(`${host}/`)) text = `${protocol}//${text}`;
  if (/^https?:/i.test(text)) {
    if (!URL.canParse(text)) return null;
    const url = new URL(text);
    if (url.origin !== origin) return null;
    text = url.pathname;
  }
  const token = /^(?:\/join\/)?([A-Za-z0-9_-]{20,200})\/?$/.exec(text)?.[1];
  return token ? `/join/${token}/` : null;
}
