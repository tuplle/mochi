/**
 * Names of the variables the server cannot work without, that are not set. Checked before it
 * listens: otherwise it starts, fails on the first request and a rollout replaces a working version.
 */
export function missingEnv(env: Record<string, string | undefined>): string[] {
  const required = ["DATABASE_URL", "DATABASE_URL_AUTH", "BETTER_AUTH_URL", "BETTER_AUTH_SECRET"];
  // only a development server can do without: it prints the sign-in links instead
  if (env.NODE_ENV !== "development") required.push("MAILTRAP_API_TOKEN", "MAILTRAP_FROM_EMAIL");
  return required.filter((name) => !env[name]);
}
