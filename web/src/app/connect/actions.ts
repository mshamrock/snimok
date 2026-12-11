"use server";

import { eq } from "drizzle-orm";
import { db, schema } from "@/db";
import { createApiToken, getCurrentUser } from "@/lib/auth";
import { linkDeviceCaptures } from "@/lib/captures";
import { fromSameNetwork, pendingCode } from "@/lib/devicecodes";

export type ConnectState = { ok?: boolean; error?: string } | undefined;

export async function approveDeviceCode(
  _prev: ConnectState,
  formData: FormData,
): Promise<ConnectState> {
  const user = await getCurrentUser();
  if (!user) return { error: "You need to log in first." };
  const code = String(formData.get("code") ?? "").trim().toLowerCase();
  if (!code) return { error: "Missing code." };

  const row = await pendingCode(code);
  if (!row) {
    return { error: "This code is invalid or has expired. Try again from the app." };
  }
  // Anyone can start a sign-in and send the link around: from another
  // network the approval has to be an explicit "this is my Mac".
  if (!(await fromSameNetwork(row)) && formData.get("confirm") !== "mine") {
    return { error: "Confirm that you started this on your own Mac." };
  }
  const token = await createApiToken(user.id, "Snimok for Mac");
  // The user just approved this Mac's code: link the Mac that asked for it
  // (stored with the code), not whatever device cookie this browser carries.
  if (row.deviceId) await linkDeviceCaptures(user.id, row.deviceId).catch(() => 0);
  await (await db())
    .update(schema.deviceCodes)
    .set({ token })
    .where(eq(schema.deviceCodes.code, code));
  return { ok: true };
}
