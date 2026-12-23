/**
 * The visitor's address, the key of the rate limiter. Behind a reverse proxy the
 * socket address is the proxy's: name the header the proxy sets in
 * CLIENT_IP_HEADER. Only the LAST value counts, earlier ones come from the visitor.
 */
export function clientIp(
  headers: Record<string, string | string[] | undefined>,
  remoteAddress: string | undefined,
  headerName: string | undefined,
): string | undefined {
  const value = headerName ? headers[headerName.toLowerCase()] : undefined;
  const last = (Array.isArray(value) ? value.join(",") : value)?.split(",").at(-1)?.trim();
  return last || remoteAddress;
}
