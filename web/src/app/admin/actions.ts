"use server";

import { revalidatePath } from "next/cache";
import { getCurrentUser } from "@/lib/auth";
import { isAdmin } from "@/lib/admin";
import { securePrivateCaptures } from "@/lib/captures";

export type SecureResult = { moved: number; failed: number; remaining: number } | { error: string };

/** Moves one time-boxed batch of public "Only me" files to private keys. */
export async function secureBatch(): Promise<SecureResult> {
  if (!isAdmin(await getCurrentUser())) return { error: "Not found" };
  const res = await securePrivateCaptures(40_000);
  if (res.remaining === 0) revalidatePath("/admin");
  return res;
}
