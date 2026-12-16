type Env = Record<string, string | undefined>;

/**
 * Whether the session cookie carries `Secure`. `COOKIE_SECURE=true|false` decides explicitly;
 * any other value (or unset) follows NODE_ENV: Secure only in production.
 */
export function isCookieSecure(env: Env = process.env): boolean {
  const explicit = env.COOKIE_SECURE?.trim().toLowerCase();
  if (explicit === 'true') return true;
  if (explicit === 'false') return false;
  return env.NODE_ENV === 'production';
}
