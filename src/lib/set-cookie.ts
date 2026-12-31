import type { RequestEventBase } from "@qwik.dev/router";

/**
 * Better Auth speaks standard `Set-Cookie` headers; Qwik Router has its own
 * cookie jar. Appending raw `Set-Cookie` headers to `ev.headers` does NOT work:
 * the Node adapter writes headers with `res.setHeader` in a loop, so only the
 * last `Set-Cookie` survives, and any cookie set through Qwik's own jar replaces
 * the lot. (Sign-out sends three cookies; the OAuth flow sends state and PKCE
 * cookies.) Cookies must therefore go through `ev.cookie.set`.
 */
export interface ParsedSetCookie {
  name: string;
  value: string; // kept exactly as sent (already URL-encoded by Better Auth)
  options: {
    path?: string;
    domain?: string;
    maxAge?: number;
    expires?: Date;
    httpOnly?: boolean;
    secure?: boolean;
    sameSite?: "strict" | "lax" | "none";
  };
}

/** One attribute of a `Set-Cookie` header; unknown ones and unusable values are left out. */
function applyAttribute(options: ParsedSetCookie["options"], key: string, val: string): void {
  switch (key) {
    case "path":
      options.path = val;
      break;
    case "domain":
      options.domain = val;
      break;
    case "max-age": {
      const n = Number(val);
      if (Number.isFinite(n)) options.maxAge = n;
      break;
    }
    case "expires": {
      const d = new Date(val);
      if (!Number.isNaN(d.getTime())) options.expires = d;
      break;
    }
    case "httponly":
      options.httpOnly = true;
      break;
    case "secure":
      options.secure = true;
      break;
    case "samesite": {
      const v = val.toLowerCase();
      if (v === "strict" || v === "lax" || v === "none") options.sameSite = v;
      break;
    }
  }
}

export function parseSetCookie(header: string): ParsedSetCookie | null {
  const [pair, ...attrs] = header.split(";").map((part) => part.trim());
  const eq = pair.indexOf("=");
  if (eq < 1) return null;
  const parsed: ParsedSetCookie = { name: pair.slice(0, eq).trim(), value: pair.slice(eq + 1), options: {} };

  for (const attr of attrs) {
    const i = attr.indexOf("=");
    const key = (i === -1 ? attr : attr.slice(0, i)).trim().toLowerCase();
    // Stryker disable next-line ConditionalExpression,UnaryOperator,StringLiteral: flags ignore the value, the rest have one
    const val = i === -1 ? "" : attr.slice(i + 1).trim();
    applyAttribute(parsed.options, key, val);
  }
  return parsed;
}

/** Applies `Set-Cookie` headers (e.g. `headers.getSetCookie()` of a Better Auth call) to Qwik's cookie jar. */
export function applySetCookies(ev: Pick<RequestEventBase, "cookie">, setCookies: string[]) {
  for (const header of setCookies) {
    const cookie = parseSetCookie(header);
    if (cookie) ev.cookie.set(cookie.name, cookie.value, cookie.options);
  }
}
