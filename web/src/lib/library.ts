import "server-only";
import { redirect } from "next/navigation";
import { getCurrentUser } from "@/lib/auth";
import { deviceIdFromRequest, linkDeviceCaptures, linkedUserOf, type CaptureOwner } from "@/lib/captures";
import type { User } from "@/db/schema";

/**
 * Whose library is this browser looking at: the signed-in account, or the
 * desktop install remembered in the device cookie. Anyone else is sent to
 * log in. New anonymous uploads of a Mac the user already linked (with
 * consent) are adopted here; an unknown Mac is left to the consent banner.
 */
export async function libraryOwner(next = "/captures"): Promise<{ owner: CaptureOwner; user: User | null; deviceId: string | null }> {
  const [user, deviceId] = await Promise.all([getCurrentUser(), deviceIdFromRequest()]);
  if (!user && !deviceId) redirect(`/login?next=${encodeURIComponent(next)}`);
  if (user && deviceId && (await linkedUserOf(deviceId).catch(() => null)) === user.id) {
    await linkDeviceCaptures(user.id, deviceId).catch(() => 0);
  }
  return { owner: user ? { userId: user.id } : { deviceId: deviceId! }, user, deviceId };
}
