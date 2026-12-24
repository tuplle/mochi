/**
 * Headers of every response the app renders. Static files are served by Fastify and get none:
 * set those on the reverse proxy.
 */
export function securityHeaders({ https, nonce }: { https: boolean; nonce?: string }): Record<string, string> {
  // no form-action: it would block the redirect to Google or GitHub at sign-in
  const csp = ["frame-ancestors 'none'", "object-src 'none'", "base-uri 'self'"];
  if (nonce) csp.push(`script-src 'self' 'nonce-${nonce}'`);

  return {
    "X-Content-Type-Options": "nosniff",
    // for browsers that ignore frame-ancestors
    "X-Frame-Options": "DENY",
    "Referrer-Policy": "strict-origin-when-cross-origin",
    "Content-Security-Policy": csp.join("; "),
    ...(https && { "Strict-Transport-Security": "max-age=31536000" }),
  };
}
