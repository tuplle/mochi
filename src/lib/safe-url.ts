/** A request path that may be logged: no query (sign-in tokens) and no share token. */
export function safeUrl(url: string): string {
  return url.split("?")[0].replace(/^\/join\/[^/]+/, "/join/***");
}
