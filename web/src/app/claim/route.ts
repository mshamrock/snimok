import { NextResponse } from "next/server";
import { DEVICE_COOKIE, isValidDeviceId } from "@/lib/captures";
import { appUrl } from "@/lib/env";
import { safeNext } from "@/lib/redirect";

export const runtime = "nodejs";

const DEVICE_COOKIE_MAX_AGE = 60 * 60 * 24 * 400; // browsers cap at 400 days

/**
 * GET /claim?device=<id>&next=/i/abc
 * Opened by the desktop app instead of the bare permalink. Remembers the
 * device in a cookie (so this browser may edit the device's anonymous
 * captures) and redirects to `next`. Linking to an account needs consent.
 */
export async function GET(req: Request) {
  const url = new URL(req.url);
  const device = url.searchParams.get("device");
  const next = safeNext(url.searchParams.get("next"));
  const res = NextResponse.redirect(`${appUrl()}${next}`, { status: 302 });
  if (isValidDeviceId(device)) {
    // Remember the device so this browser can open and edit its anonymous
    // captures. It is NOT linked to a signed-in account here: anyone can send
    // a /claim link, so adoption waits for the user's consent (library banner).
    res.cookies.set(DEVICE_COOKIE, device, {
      httpOnly: true,
      sameSite: "lax",
      secure: process.env.NODE_ENV === "production",
      path: "/",
      maxAge: DEVICE_COOKIE_MAX_AGE,
    });
  }
  res.headers.set("Cache-Control", "no-store");
  return res;
}
