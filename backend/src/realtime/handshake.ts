import type { IncomingHttpHeaders } from 'node:http';
import { SESSION_COOKIE } from '../auth/session.guard.js';

/** cookie-parser does not run on a raw upgrade, so the sid cookie is read by hand. */
export function parseSessionCookie(header: string | undefined): string | null {
  if (!header) return null;
  for (const part of header.split(';')) {
    const eq = part.indexOf('=');
    if (eq < 0 || part.slice(0, eq).trim() !== SESSION_COOKIE) continue;
    let value = part.slice(eq + 1).trim();
    if (value.length >= 2 && value.startsWith('"') && value.endsWith('"')) {
      value = value.slice(1, -1);
    }
    try {
      value = decodeURIComponent(value);
    } catch {
      return null;
    }
    return value === '' ? null : value;
  }
  return null;
}

const first = (value: string | string[] | undefined): string | undefined =>
  (Array.isArray(value) ? value[0] : value)?.split(',')[0]?.trim() || undefined;

function originOf(value: string): string | null {
  try {
    const url = new URL(value);
    return url.origin === 'null' ? null : url.origin.toLowerCase();
  } catch {
    return null;
  }
}

/**
 * S25(b). A missing Origin is allowed. With WS_ALLOWED_ORIGINS set (comma separated) the Origin must be listed;
 * unset, its host[:port] must equal X-Forwarded-Host (first value) or Host, case-insensitively.
 */
export function isOriginAllowed(origin: string | undefined, headers: IncomingHttpHeaders): boolean {
  if (origin === undefined) return true;
  const normalized = originOf(origin);
  if (!normalized) return false;

  const configured = process.env.WS_ALLOWED_ORIGINS?.trim();
  if (configured) {
    return configured
      .split(',')
      .map((o) => originOf(o.trim()))
      .includes(normalized);
  }
  const host = new URL(normalized).host;
  const candidates = [first(headers['x-forwarded-host']), first(headers.host)];
  return candidates.some((c) => c !== undefined && c.toLowerCase() === host);
}
