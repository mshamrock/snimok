import "server-only";
import { headers } from "next/headers";
import { appUrl } from "@/lib/env";

export type BlobAccess = "public" | "private";
export type StoredObject = { url: string; pathname: string; access: BlobAccess };
/** `private: true` keeps the object off the public bucket domain ("Only me" captures). */
export type PutOptions = { private?: boolean };
export type OpenedObject = {
  stream: ReadableStream<Uint8Array>;
  contentType: string;
  size: number | null;
};

export interface ObjectStorage {
  put(pathname: string, bytes: Uint8Array, contentType: string, opts?: PutOptions): Promise<StoredObject>;
  /** Streams an object; needed for private stores whose URLs are not public. */
  open(url: string, access: BlobAccess): Promise<OpenedObject | null>;
  delete(url: string): Promise<void>;
}

// Remembered across requests once we learn the connected store is private.
const g = globalThis as typeof globalThis & { __snimokBlobPrivate?: boolean };

/**
 * Access mode of the connected Blob store. Set BLOB_ACCESS=private|public to
 * skip auto-detection (the failed "public" attempt on a private store is slow
 * because the SDK retries it).
 */
function configuredAccess(): BlobAccess | null {
  const v = process.env.BLOB_ACCESS?.trim().toLowerCase();
  return v === "private" || v === "public" ? v : null;
}

function jwtExpiresIn(token: string | undefined): number | null {
  try {
    if (!token) return null;
    const payload = JSON.parse(Buffer.from(token.split(".")[1], "base64url").toString());
    return typeof payload.exp === "number" ? Math.round(payload.exp - Date.now() / 1000) : null;
  } catch {
    return null;
  }
}

/**
 * Auth options for the Blob SDK. With a read-write token nothing is needed.
 * With the OIDC-based store connection we pass the per-request token from the
 * `x-vercel-oidc-token` header explicitly: relying on the SDK's own lookup
 * (request context / process.env) proved unreliable in warm functions, where
 * a stale token made it retry for the whole invocation.
 */
async function blobAuth(): Promise<{ token?: string; oidcToken?: string }> {
  if (process.env.BLOB_READ_WRITE_TOKEN) return { token: process.env.BLOB_READ_WRITE_TOKEN };
  let fromHeader: string | null = null;
  try {
    fromHeader = (await headers()).get("x-vercel-oidc-token");
  } catch {
    /* outside a request scope */
  }
  const oidcToken = fromHeader ?? process.env.VERCEL_OIDC_TOKEN;
  const ttl = jwtExpiresIn(oidcToken);
  if (ttl !== null && ttl < 30) {
    console.warn(`[blob] OIDC token ${fromHeader ? "from header" : "from env"} expires in ${ttl}s`);
  }
  return oidcToken ? { oidcToken } : {};
}

function isPrivateStoreError(err: unknown): boolean {
  const msg = err instanceof Error ? err.message : String(err);
  return /private store|private access/i.test(msg);
}

/** Unguessable hex string for object keys (never Math.random: keys of private objects are secrets). */
function secretSuffix(bytes = 16): string {
  return Array.from(crypto.getRandomValues(new Uint8Array(bytes)), (b) => b.toString(16).padStart(2, "0")).join("");
}

/** Legacy: Vercel Blob. Works with public and private stores. */
const vercelBlob: ObjectStorage = {
  async put(pathname, bytes, contentType, opts) {
    const { put } = await import("@vercel/blob");
    const body = Buffer.from(bytes);
    const common = {
      contentType,
      addRandomSuffix: true,
      cacheControlMaxAge: 60 * 60 * 24 * 365,
      ...(await blobAuth()),
    };
    const configured = configuredAccess();
    const t0 = Date.now();
    if (!opts?.private && configured !== "private" && !g.__snimokBlobPrivate) {
      try {
        const res = await put(pathname, body, { access: "public", ...common });
        return { url: res.url, pathname: res.pathname, access: "public" };
      } catch (err) {
        if (configured === "public" || !isPrivateStoreError(err)) throw err;
        console.warn(
          `[blob] store is private (detected after ${Date.now() - t0} ms); set BLOB_ACCESS=private to skip this probe`,
        );
        g.__snimokBlobPrivate = true;
      }
    }
    const res = await put(pathname, body, { access: "private", ...common });
    console.log(`[blob] private put ok in ${Date.now() - t0} ms`);
    return { url: res.url, pathname: res.pathname, access: "private" };
  },
  async open(url, access) {
    if (access === "private") {
      const { get } = await import("@vercel/blob");
      const res = await get(url, { access: "private", ...(await blobAuth()) });
      if (!res || res.statusCode !== 200) return null;
      return { stream: res.stream, contentType: res.blob.contentType, size: res.blob.size };
    }
    const res = await fetch(url, { cache: "no-store" });
    if (!res.ok || !res.body) return null;
    return {
      stream: res.body,
      contentType: res.headers.get("content-type") ?? "application/octet-stream",
      size: Number(res.headers.get("content-length")) || null,
    };
  },
  async delete(url) {
    const { del } = await import("@vercel/blob");
    await del(url, { ...(await blobAuth()) });
  },
};

/** Local development: files under ./.uploads served by /uploads/[...path]. */
const LOCAL_DIR = ".uploads";
/** Key prefix of objects that must never be served from a public URL. */
export const PRIVATE_PREFIX = "private/";
const localFiles: ObjectStorage = {
  async put(pathname, bytes, contentType, opts) {
    const fs = await import("node:fs/promises");
    const path = await import("node:path");
    const ext = path.extname(pathname);
    const stem = pathname.slice(0, pathname.length - ext.length);
    // Private objects live under private/, which /uploads refuses to serve.
    const unique = opts?.private ? `${PRIVATE_PREFIX}${stem}-${secretSuffix()}${ext}` : `${stem}-${secretSuffix(6)}${ext}`;
    const abs = path.join(process.cwd(), LOCAL_DIR, unique);
    await fs.mkdir(path.dirname(abs), { recursive: true });
    await fs.writeFile(abs, bytes);
    await fs.writeFile(`${abs}.type`, contentType);
    return { url: `${appUrl()}/uploads/${unique}`, pathname: unique, access: opts?.private ? "private" : "public" };
  },
  async open(url) {
    const rel = new URL(url).pathname.replace(/^\/uploads\//, "");
    const obj = await readLocalObject(rel);
    if (!obj) return null;
    return {
      stream: new Blob([new Uint8Array(obj.bytes)]).stream(),
      contentType: obj.contentType,
      size: obj.bytes.byteLength,
    };
  },
  async delete(url) {
    const fs = await import("node:fs/promises");
    const path = await import("node:path");
    const rel = new URL(url).pathname.replace(/^\/uploads\//, "");
    const abs = path.join(process.cwd(), LOCAL_DIR, rel);
    await fs.rm(abs, { force: true });
    await fs.rm(`${abs}.type`, { force: true });
  },
};

/* ------------------------------------------------------------------------ */
/* Cloudflare R2 (any S3-compatible bucket works the same way)               */

type R2Config = {
  bucket: string;
  endpoint: string;
  accessKeyId: string;
  secretAccessKey: string;
  /** Public base URL (custom domain / r2.dev) – when set, objects are public. */
  publicBase: string | null;
};

function r2Config(): R2Config | null {
  const bucket = process.env.R2_BUCKET;
  const accessKeyId = process.env.R2_ACCESS_KEY_ID;
  const secretAccessKey = process.env.R2_SECRET_ACCESS_KEY;
  const endpoint =
    process.env.R2_ENDPOINT ??
    (process.env.R2_ACCOUNT_ID ? `https://${process.env.R2_ACCOUNT_ID}.r2.cloudflarestorage.com` : undefined);
  if (!bucket || !accessKeyId || !secretAccessKey || !endpoint) return null;
  return {
    bucket,
    endpoint,
    accessKeyId,
    secretAccessKey,
    publicBase: process.env.R2_PUBLIC_BASE_URL?.replace(/\/$/, "") || null,
  };
}

const gs3 = globalThis as typeof globalThis & { __snimokS3?: import("@aws-sdk/client-s3").S3Client };

async function s3Client(cfg: R2Config) {
  if (gs3.__snimokS3) return gs3.__snimokS3;
  const { S3Client } = await import("@aws-sdk/client-s3");
  gs3.__snimokS3 = new S3Client({
    region: "auto",
    endpoint: cfg.endpoint,
    forcePathStyle: true,
    credentials: { accessKeyId: cfg.accessKeyId, secretAccessKey: cfg.secretAccessKey },
  });
  return gs3.__snimokS3;
}

/** Private objects are referenced as r2://<bucket>/<key>; public ones by their https URL. */
function r2Key(cfg: R2Config, url: string): string | null {
  const prefix = `r2://${cfg.bucket}/`;
  if (url.startsWith(prefix)) return url.slice(prefix.length);
  if (cfg.publicBase && url.startsWith(`${cfg.publicBase}/`)) return decodeURI(url.slice(cfg.publicBase.length + 1));
  return null;
}

/**
 * Deletes a public object from Cloudflare's edge cache, so a capture switched
 * to "Only me" (or deleted) stops loading from img.* right away instead of
 * when the cached copy expires. Needs CLOUDFLARE_ZONE_ID and a
 * CLOUDFLARE_API_TOKEN with the "Cache Purge" permission; without them the
 * object is still gone from the bucket, only edge copies linger.
 */
async function purgeEdgeCache(url: string): Promise<void> {
  const zone = process.env.CLOUDFLARE_ZONE_ID;
  const token = process.env.CLOUDFLARE_API_TOKEN;
  if (!zone || !token) return;
  try {
    const res = await fetch(`https://api.cloudflare.com/client/v4/zones/${zone}/purge_cache`, {
      method: "POST",
      headers: { Authorization: `Bearer ${token}`, "Content-Type": "application/json" },
      body: JSON.stringify({ files: [url] }),
    });
    if (!res.ok) console.warn(`[r2] cache purge failed: HTTP ${res.status}`);
  } catch (err) {
    console.warn(`[r2] cache purge failed: ${err instanceof Error ? err.message : err}`);
  }
}

const r2Storage: ObjectStorage = {
  async put(pathname, bytes, contentType, opts) {
    const cfg = r2Config();
    if (!cfg) throw new Error("R2 is not configured");
    const { PutObjectCommand } = await import("@aws-sdk/client-s3");
    const dot = pathname.lastIndexOf(".");
    const stem = dot > 0 ? pathname.slice(0, dot) : pathname;
    const ext = dot > 0 ? pathname.slice(dot) : "";
    // The bucket is public behind img.*, so a private object is only as
    // private as its key: a 128-bit random key that never leaves the server
    // (it is streamed through /r/<id> after an access check).
    const key = opts?.private ? `${PRIVATE_PREFIX}${stem}-${secretSuffix()}${ext}` : `${stem}-${secretSuffix(6)}${ext}`;
    const client = await s3Client(cfg);
    await client.send(
      new PutObjectCommand({
        Bucket: cfg.bucket,
        Key: key,
        Body: Buffer.from(bytes),
        ContentType: contentType,
        CacheControl: opts?.private ? "private, no-store" : "public, max-age=31536000, immutable",
      }),
    );
    return cfg.publicBase && !opts?.private
      ? { url: `${cfg.publicBase}/${encodeURI(key)}`, pathname: key, access: "public" }
      : { url: `r2://${cfg.bucket}/${key}`, pathname: key, access: "private" };
  },
  async open(url) {
    const cfg = r2Config();
    if (!cfg) throw new Error("R2 is not configured");
    const key = r2Key(cfg, url);
    if (!key) return null;
    const { GetObjectCommand } = await import("@aws-sdk/client-s3");
    const client = await s3Client(cfg);
    try {
      const res = await client.send(new GetObjectCommand({ Bucket: cfg.bucket, Key: key }));
      if (!res.Body) return null;
      return {
        stream: res.Body.transformToWebStream() as ReadableStream<Uint8Array>,
        contentType: res.ContentType ?? "application/octet-stream",
        size: res.ContentLength ?? null,
      };
    } catch (err) {
      if ((err as { name?: string }).name === "NoSuchKey") return null;
      throw err;
    }
  },
  async delete(url) {
    const cfg = r2Config();
    if (!cfg) return;
    const key = r2Key(cfg, url);
    if (!key) return;
    const { DeleteObjectCommand } = await import("@aws-sdk/client-s3");
    const client = await s3Client(cfg);
    await client.send(new DeleteObjectCommand({ Bucket: cfg.bucket, Key: key }));
    if (url.startsWith("https://")) await purgeEdgeCache(url);
  },
};

/* ------------------------------------------------------------------------ */

export type StorageKind = "r2" | "vercel-blob" | "local";

/** Which backend new uploads go to. */
export function storageKind(): StorageKind {
  if (r2Config()) return "r2";
  // A connected Blob store injects either a read-write token or, with the
  // newer OIDC-based connection, BLOB_STORE_ID (the SDK then authenticates
  // with the runtime's VERCEL_OIDC_TOKEN).
  if (process.env.BLOB_READ_WRITE_TOKEN || process.env.BLOB_STORE_ID) return "vercel-blob";
  if (process.env.NODE_ENV !== "production" || process.env.ALLOW_LOCAL_UPLOADS === "1") return "local";
  throw new Error(
    "No object storage configured. Set R2_* variables (Cloudflare R2) or attach a Vercel Blob store.",
  );
}

export function storage(): ObjectStorage {
  switch (storageKind()) {
    case "r2":
      return r2Storage;
    case "vercel-blob":
      return vercelBlob;
    default:
      return localFiles;
  }
}

/** The backend that holds an existing object, judged by its stored URL (mixed states happen mid-migration). */
export function storageFor(url: string): ObjectStorage {
  if (url.startsWith("r2://")) return r2Storage;
  const cfg = r2Config();
  if (cfg?.publicBase && url.startsWith(cfg.publicBase)) return r2Storage;
  if (/\.blob\.vercel-storage\.com\//.test(url)) return vercelBlob;
  if (url.includes("/uploads/")) return localFiles;
  return storage();
}

export function isOnVercelBlob(url: string): boolean {
  return /\.blob\.vercel-storage\.com\//.test(url);
}

/** Reads a locally stored object (dev only). */
export async function readLocalObject(
  rel: string,
): Promise<{ bytes: Buffer; contentType: string } | null> {
  const fs = await import("node:fs/promises");
  const path = await import("node:path");
  const root = path.join(process.cwd(), LOCAL_DIR);
  const abs = path.normalize(path.join(root, rel));
  if (!abs.startsWith(root + path.sep)) return null;
  try {
    const [bytes, type] = await Promise.all([
      fs.readFile(abs),
      fs.readFile(`${abs}.type`, "utf8").catch(() => "application/octet-stream"),
    ]);
    return { bytes, contentType: type.trim() };
  } catch {
    return null;
  }
}
