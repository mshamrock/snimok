import "server-only";
import { createHash } from "node:crypto";
import { lt, sql } from "drizzle-orm";
import { db, schema } from "@/db";

/** A Request, or `{ headers: await headers() }` in server components and actions. */
type HasHeaders = { headers: Pick<Headers, "get"> };

/** Client address as Vercel reports it (it overwrites x-forwarded-for). */
export function clientIp(req: HasHeaders): string | null {
  const forwarded = req.headers.get("x-forwarded-for")?.split(",")[0]?.trim();
  return forwarded || req.headers.get("x-real-ip")?.trim() || null;
}

/**
 * Stable, non-reversible key for an address. IPv6 is grouped by its /64
 * prefix, which one household or server usually owns whole, so rotating
 * through it does not reset the limits.
 */
export function ipKey(ip: string | null): string | null {
  if (!ip) return null;
  const net = ip.includes(":") ? ip.split(":").slice(0, 4).join(":") : ip;
  return createHash("sha256").update(`snimok-ip:${net}`).digest("hex").slice(0, 32);
}

/** "City, CC" from Vercel's geo headers, or null outside Vercel. */
export function clientPlace(req: HasHeaders): string | null {
  const decode = (v: string | null) => {
    try {
      return v ? decodeURIComponent(v).trim() : "";
    } catch {
      return v?.trim() ?? "";
    }
  };
  const city = decode(req.headers.get("x-vercel-ip-city"));
  const country = decode(req.headers.get("x-vercel-ip-country"));
  const place = [city, country].filter(Boolean).join(", ");
  return place ? place.slice(0, 120) : null;
}

export type Limit = { key: string; max: number; windowSec: number };

export class RateLimitError extends Error {
  constructor(public retryAfter: number) {
    super(`Too many requests. Try again in ${retryAfter < 120 ? `${retryAfter} s` : `${Math.ceil(retryAfter / 60)} min`}.`);
  }
}

/**
 * Counts one request against every limit (fixed windows kept in Postgres, so
 * they hold across serverless instances). Throws RateLimitError when any of
 * them is over its maximum.
 */
export async function consume(limits: Limit[]): Promise<void> {
  const now = Date.now();
  const d = await db();
  let retryAfter = 0;
  for (const l of limits) {
    const windowMs = l.windowSec * 1000;
    const start = Math.floor(now / windowMs) * windowMs;
    const [row] = await d
      .insert(schema.rateLimits)
      .values({ key: l.key, windowStart: new Date(start), count: 1 })
      .onConflictDoUpdate({
        target: [schema.rateLimits.key, schema.rateLimits.windowStart],
        set: { count: sql`${schema.rateLimits.count} + 1` },
      })
      .returning({ count: schema.rateLimits.count });
    if (row && row.count > l.max) {
      retryAfter = Math.max(retryAfter, Math.ceil((start + windowMs - now) / 1000));
    }
  }
  // Old windows are useless; sweep them now and then.
  if (Math.random() < 0.02) {
    void d
      .delete(schema.rateLimits)
      .where(lt(schema.rateLimits.windowStart, new Date(now - 2 * 86_400_000)))
      .catch(() => {});
  }
  if (retryAfter > 0) throw new RateLimitError(retryAfter);
}
