"use server";

import { cookies } from "next/headers";
import { revalidatePath } from "next/cache";
import { getCurrentUser } from "@/lib/auth";
import { DEVICE_COOKIE, deviceIdFromRequest, linkDeviceCaptures } from "@/lib/captures";

/**
 * "Add to my account" on the consent banner. A Server Action, so Next.js
 * rejects cross-site posts: only a click on snimok.xyz itself links a Mac.
 */
export async function adoptDeviceCaptures(): Promise<void> {
  const user = await getCurrentUser();
  const device = await deviceIdFromRequest();
  if (!user || !device) return;
  await linkDeviceCaptures(user.id, device);
  revalidatePath("/", "layout");
}

/** "Not mine": forget the Mac this browser was pointed at, adopt nothing. */
export async function forgetDevice(): Promise<void> {
  (await cookies()).delete(DEVICE_COOKIE);
  revalidatePath("/", "layout");
}
