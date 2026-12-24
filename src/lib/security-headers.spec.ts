import { describe, expect, it } from "vitest";
import { securityHeaders } from "./security-headers";

describe("securityHeaders", () => {
  it("forbids framing, sniffing, plugins and a foreign base", () => {
    const headers = securityHeaders({ https: false });
    expect(headers["X-Content-Type-Options"]).toBe("nosniff");
    expect(headers["X-Frame-Options"]).toBe("DENY");
    expect(headers["Referrer-Policy"]).toBe("strict-origin-when-cross-origin");
    expect(headers["Content-Security-Policy"]).toBe("frame-ancestors 'none'; object-src 'none'; base-uri 'self'");
  });

  it("sends HSTS only over https", () => {
    expect(securityHeaders({ https: false })).not.toHaveProperty("Strict-Transport-Security");
    expect(securityHeaders({ https: true })["Strict-Transport-Security"]).toBe("max-age=31536000");
  });

  it("with a nonce allows only own script files and the inline scripts that carry it", () => {
    expect(securityHeaders({ https: false, nonce: "abc123" })["Content-Security-Policy"]).toContain(
      "; script-src 'self' 'nonce-abc123'",
    );
  });
});
