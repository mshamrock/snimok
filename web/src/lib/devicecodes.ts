import "server-only";
import { headers } from "next/headers";
import { and, eq, gt, isNull } from "drizzle-orm";
import { db, schema } from "@/db";
import { clientIp, ipKey } from "@/lib/ratelimit";

type CodeRow = typeof schema.deviceCodes.$inferSelect;

/** A pending (unexpired, unapproved) sign-in code, or null. */
export async function pendingCode(code: string): Promise<CodeRow | null> {
  if (!code) return null;
  const rows = await (await db())
    .select()
    .from(schema.deviceCodes)
    .where(
      and(
        eq(schema.deviceCodes.code, code),
        gt(schema.deviceCodes.expiresAt, new Date()),
        isNull(schema.deviceCodes.token),
      ),
    )
    .limit(1);
  return rows[0] ?? null;
}

/**
 * Whether the browser approving a code is on the network the app asked from.
 * A Mac's app and browser share the connection, so a mismatch means the link
 * may have come from someone else (or a VPN / iCloud Private Relay).
 */
export async function fromSameNetwork(row: CodeRow): Promise<boolean> {
  if (!row.requesterIp) return false;
  return ipKey(clientIp({ headers: await headers() })) === row.requesterIp;
}

export function minutesSince(at: Date): number {
  return Math.max(0, Math.round((Date.now() - at.getTime()) / 60_000));
}
