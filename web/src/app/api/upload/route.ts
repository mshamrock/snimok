import { NextResponse } from "next/server";
import { authenticateRequest } from "@/lib/auth";
import {
  appTag,
  captureJson,
  deviceIdFromRequest,
  isAccessPolicy,
  MAX_UPLOAD_BYTES,
  normalizeTags,
  storeCapture,
  UploadError,
  withTimeout,
  type CaptureMeta,
} from "@/lib/captures";
import { captureUrl } from "@/lib/env";
import { clientIp, consume, ipKey, RateLimitError, type Limit } from "@/lib/ratelimit";

export const runtime = "nodejs";
export const maxDuration = 60;

/**
 * POST /api/upload
 * Auth: `Authorization: Bearer <api token>` or session cookie for account
 *       uploads; otherwise an `X-Snimok-Device: <id>` header makes an anonymous
 *       upload owned by that device (linked to an account on sign-in).
 * Body: multipart/form-data with `imagedata` (Gyazo-compatible) or `file`,
 *       or a raw image body with an image/* Content-Type.
 * Optional form fields (Gyazo-compatible names accepted): `title`, `desc`,
 * `tags` (comma-separated), `app`, `referer_url`, `source_title`, `ocr`,
 * `access_policy` (anyone | only_me), `created_at` (ISO 8601).
 */
function str(form: FormData, ...names: string[]): string | null {
  for (const n of names) {
    const v = form.get(n);
    if (typeof v === "string" && v.trim()) return v;
  }
  return null;
}
/**
 * Upload limits. Anonymous uploads need nothing but a made-up device id, so
 * they are also counted per network address; accounts get a generous cap that
 * only stops runaway scripts or a leaked token.
 */
function uploadLimits(userId: string | null, deviceId: string | null, req: Request): Limit[] {
  const HOUR = 3600;
  if (userId) return [{ key: `upload:user:${userId}`, max: 600, windowSec: HOUR }];
  const limits: Limit[] = [{ key: `upload:device:${deviceId}`, max: 60, windowSec: HOUR }];
  const ip = ipKey(clientIp(req));
  if (ip) {
    limits.push(
      { key: `upload:anon-ip:${ip}`, max: 60, windowSec: HOUR },
      { key: `upload:anon-ip-day:${ip}`, max: 300, windowSec: 24 * HOUR },
    );
  }
  return limits;
}

export async function POST(req: Request) {
  const user = await authenticateRequest(req);
  // Desktop app: X-Snimok-Device header. Browser upload without an account:
  // the device cookie set by /claim (SameSite=Lax, so no cross-site posts).
  const deviceId = user ? null : await deviceIdFromRequest(req);
  if (!user && !deviceId) {
    return NextResponse.json(
      { error: "Unauthorized: sign in or send an X-Snimok-Device header" },
      { status: 401 },
    );
  }

  try {
    await consume(uploadLimits(user?.id ?? null, deviceId, req));
  } catch (err) {
    if (!(err instanceof RateLimitError)) throw err;
    return NextResponse.json(
      { error: user ? err.message : `${err.message} Connect an account in the app for higher limits.` },
      { status: 429, headers: { "Retry-After": String(err.retryAfter) } },
    );
  }

  // Reject oversized bodies before reading them into memory.
  const declaredLength = Number(req.headers.get("content-length"));
  if (declaredLength > MAX_UPLOAD_BYTES + 64 * 1024) {
    return NextResponse.json({ error: "Image is too large (max 25 MB)" }, { status: 413 });
  }

  try {
    let bytes: Uint8Array;
    let declaredType: string | null = null;
    let meta: CaptureMeta = {};

    const ct = req.headers.get("content-type") ?? "";
    if (ct.startsWith("multipart/form-data")) {
      const form = await withTimeout(req.formData(), 20_000, "reading the upload");
      const file = form.get("imagedata") ?? form.get("file") ?? form.get("image");
      if (!(file instanceof Blob)) {
        throw new UploadError("Missing `imagedata` file field");
      }
      bytes = new Uint8Array(await file.arrayBuffer());
      declaredType = file.type || null;
      const policy = str(form, "access_policy");
      const createdRaw = str(form, "created_at");
      const created = createdRaw ? new Date(createdRaw) : null;
      const app = str(form, "app");
      const fromApp = appTag(app);
      meta = {
        title: str(form, "title"),
        description: str(form, "desc", "description"),
        // The source-app tag used to be only a suggestion on the capture page;
        // it is applied right away so new captures arrive already tagged.
        tags: normalizeTags([...normalizeTags(str(form, "tags")), ...(fromApp ? [fromApp] : [])]),
        app,
        sourceTitle: str(form, "source_title", "window_title"),
        sourceUrl: str(form, "referer_url", "source_url", "url"),
        ocrText: str(form, "ocr", "ocr_text"),
        accessPolicy: isAccessPolicy(policy) ? policy : "anyone",
        createdAt:
          created && !Number.isNaN(created.getTime()) && created.getTime() <= Date.now() + 60_000
            ? created
            : null,
      };
    } else if (ct.startsWith("image/")) {
      bytes = new Uint8Array(await req.arrayBuffer());
      declaredType = ct.split(";")[0];
    } else {
      throw new UploadError("Send multipart/form-data or an image/* body");
    }

    const capture = await storeCapture({
      userId: user?.id ?? null,
      deviceId,
      bytes,
      declaredType,
      meta,
    });
    const permalink = captureUrl(capture.id);
    return NextResponse.json(captureJson(capture, permalink), {
      status: 201,
      headers: { Location: permalink },
    });
  } catch (err) {
    if (err instanceof UploadError) {
      return NextResponse.json({ error: err.message }, { status: err.status });
    }
    console.error("upload failed", err);
    return NextResponse.json({ error: "Upload failed" }, { status: 500 });
  }
}
