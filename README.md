<p><img src="web/src/app/icon.svg" width="72" height="72" alt="Snimok"></p>

# Snimok

A Gyazo-style screenshot service: a tiny macOS app captures a region of the
screen, uploads it, and opens a unique link in your browser. Everything else
(viewing, editing, resizing, the timeline of past captures, accounts) lives in
the web app.

```
web/       Next.js 16 app for Vercel (Postgres via Neon, images in Vercel Blob)
desktop/   Swift menu-bar app for macOS 13+ (SwiftPM, no Xcode project needed)
```

## How it works

1. Click the Snimok icon (Dock/Launchpad/menu bar) or press **⌘⇧7**. The cursor
   becomes a crosshair; drag over the area you want (Space toggles window mode,
   Esc cancels).
2. The PNG is POSTed to `/api/upload` with the device's API token. The server
   stores it in Vercel Blob, records it in Postgres and returns a permalink
   `https://<host>/i/<id>`.
3. The link is copied to the clipboard and opened in the default browser.
4. The capture page mirrors Gyazo: Share menu (link, image URL, Markdown,
   HTML), Edit (pen, marker, line, arrow, rectangle, ellipse, text — Enter
   breaks the line, ⌘↵ finishes, and anything too wide wraps at the edge of the
   image — pixelate,
   crop, resize; drawn objects stay selectable until crop/resize/save: move,
   resize with handles, delete, recolour, re-edit text by double-click; saving
   replaces the image in place so the link never changes),
   Lock (anyone with the link / only me), Copy image, Download, Delete, ← →
   navigation through your timeline, tags (new captures are tagged with their
   source app automatically, e.g. `#google-chrome`; your most-used tags are
   offered as suggestions), a description, and
   metadata: user, upload time, app, source page (title + URL) and the text
   recognised on the image.
5. `/captures` is the library: a sidebar (Captures with the total, Tags, Apps,
   Sites, plus GIFs and Only-me filters), four layouts remembered per browser
   (large / medium / small tiles and a list; `snimok_view` cookie), an Upload
   button for images from disk, and the timeline grouped by day in the
   viewer's time zone. Search covers titles, descriptions, tags, OCR text, app
   and source page; the box understands `#tag`, `app:Safari`,
   `site:github.com`, `is:gif` and `is:private`, and suggests your tags and
   apps as you type. `/tags`, `/apps` and `/sites` list every value with
   counts and link back to the filtered timeline. `/recap/<year>` is the yearly
   recap: a day-by-day heatmap (every cell opens that day), images / GIFs /
   edited / storage, most active month, weekday and hour, longest streak,
   busiest day, top tags, apps and sites, with ‹ › to move between years.
6. The desktop app records the frontmost app, its window title and, for
   browsers, the URL of the active tab, runs Apple Vision OCR on the image
   (Russian + English) and sends everything with the upload.
   *Watermark* (off by default) stamps `snimok.xyz` into the bottom-left corner
   of every capture and GIF frame, in dark ink on light backgrounds and light
   ink on dark ones (sampled under the stamp; OCR runs on the clean image
   first; captures too small to carry it are left clean). It is an account
   setting: Settings → Desktop app → Watermark on the website, mirrored by the
   app's menu item (both write the same switch), with a Size slider (25–200 %
   of the automatic ~3.5 % of the short side; 100 % by default). The app reads it from
   `GET /api/desktop/settings` while the crosshair is up; an install that
   belongs to no account uses its own menu toggle. Installs are tied to
   accounts in `device_links` whenever a signed-in browser meets the device. ⌘⇧7 captures an
   area, ⌘⇧8 a window.

Signing in is optional. Every install has a random device id; uploads without
an account are stored as anonymous captures owned by that device, and the app
opens links through `/claim?device=…&next=…`, which drops a device cookie in the
browser so it can edit those captures and see them under `/captures`. A device
is never linked to an account just because a browser carries its cookie: anyone
can send a `/claim` link, so a signed-in user sees a banner in the library with
the Mac's captures and links them only by clicking *Add to my account* (a Server
Action, so cross-site posts are rejected); *Not mine* forgets the device. After
that, new uploads of the linked Mac join the account automatically. Approving
the app's device-code sign-in also links the Mac that requested the code
(`device_codes.device_id`), never the browser's cookie. Accounts are email +
password. Every `?next=` redirect goes through `safeNext()` in
`src/lib/redirect.ts`, which only allows paths on this site.

"Only me" captures are stored under a `private/` key with a 128-bit random
suffix that never leaves the server: their images load through `/r/<id>`,
which checks who is asking, and switching a capture's visibility moves its
file (the old public URL stops working). Captures made private before this
existed are moved with the button on `/admin`. With `CLOUDFLARE_ZONE_ID` and a
`CLOUDFLARE_API_TOKEN` (permission *Cache Purge*) set, removed public files are
also purged from Cloudflare's edge cache at once.

The device-code approval page shows when and where the code was requested; if
that network differs from the browser's, it warns that someone may have sent
the link and requires an explicit "I started this on my own Mac". Uploads are
checked by magic bytes (PNG, JPEG, GIF, WebP only) and rate-limited in Postgres
(`src/lib/ratelimit.ts`): anonymous 60/hour per Mac and 60/hour, 300/day per
network; accounts 600/hour; sign-in codes 20/hour per network.

## SEO

- **Indexable pages:** `/`, `/download` and `/gyazo-alternative` — each with a
  canonical URL, its own title and description, Open Graph / Twitter cards
  (`public/og.png`, rendered by `swift scripts/make-og.swift`) and JSON-LD
  (Organization, WebSite, SoftwareApplication, WebPage, BreadcrumbList; helpers
  in `src/lib/site.ts`). The home page has a question-style FAQ.
- **Not indexed:** capture pages carry `noindex, nofollow, noimageindex` (they
  stay crawlable so the tag is seen and link previews keep working); login and
  sign-up are `noindex, follow`; the signed-in app, APIs and `/r/` are
  disallowed in `src/app/robots.ts`. `src/app/sitemap.ts` lists the public pages.
- **Images host:** every build writes `robots.txt` to the R2 bucket behind
  `img.snimok.xyz` (`scripts/ensure-img-robots.mjs`): search engines are kept
  out, link-preview bots (Slack, Telegram, X, Facebook, Discord…) are allowed.
- **One host:** `src/proxy.ts` 308-redirects page requests on `www.snimok.xyz`
  and `snimok-ten.vercel.app` to `https://snimok.xyz` (API calls are left alone).

## Icons

The mark (an amber tile with viewfinder corners and a lens) lives in
`web/src/app/icon.svg` and `components/Logo.tsx`. Raster versions are
generated from the same geometry by `swift scripts/make-favicons.swift`
(run in `web/`): `src/app/favicon.ico` (16 px hand-fitted to the pixel grid,
32, 48), `src/app/apple-icon.png` (180, full-bleed) and the manifest icons in
`public/` (192, 512, maskable 512). Next.js emits the `<link>` tags; the
manifest is `src/app/manifest.ts`. The Mac app's icon is drawn by
`desktop/Resources/make-icon.swift`.

## Admin

`/admin` lists every account with its captures, images, GIFs, storage, last
capture, sign-up date and linked Macs (sortable by column), plus totals and
the captures that belong to no account yet. Access is by email:
`ADMIN_EMAILS=a@x.com,b@y.com` in the Vercel environment. Everyone else gets a
plain 404 (title included), and the header shows an *Admin* link only to admins.
Locally, the `snimok-web-admin` launch entry makes the dev test account an admin.

## Analytics (Google Analytics 4)

Set `NEXT_PUBLIC_GA_ID=G-…` (GA4 → Admin → Data streams → Web → Measurement
ID) for the **Production** environment on Vercel and redeploy; without it no
analytics code is loaded, so local and preview builds send nothing.

- Page views are sent manually with the pathname only: no query strings
  (searches, filters), and capture pages are reported as `/i/:id` titled
  "Capture", so capture links and titles never reach Google. Same-site
  referrers get the same treatment; other sites are reduced to their origin.
- Consent Mode v2: analytics cookies are denied until the visitor clicks
  *Allow* in the corner banner (remembered in `localStorage`); ads signals
  and Google signals are always off.
- In the GA property turn off Enhanced measurement → *Outbound clicks* and
  *File downloads*: they would report image and download URLs of captures.

Local check: the `snimok-web-ga` entry in `.claude/launch.json` runs the dev
server with a fake ID; inspect `window.dataLayer`.

## Storage: Cloudflare R2 (recommended)

Images live in an S3-compatible bucket. Cloudflare R2's free tier (10 GB,
1 M writes and 10 M reads per month, no egress fees) fits a personal library;
Vercel Blob on the Hobby plan gets suspended for 30 days once its limits are hit.

1. Cloudflare dashboard → **R2 Object Storage** → *Create bucket* (e.g. `snimok`,
   location Automatic).
2. R2 → *Manage R2 API Tokens* → *Create API token*: permission **Object Read &
   Write**, scoped to that bucket. Copy the Access Key ID and Secret Access Key.
   The Account ID is shown on the same page (also in the dashboard URL).
3. In the Vercel project add the environment variables (Production + Preview):
   `R2_ACCOUNT_ID`, `R2_BUCKET`, `R2_ACCESS_KEY_ID`, `R2_SECRET_ACCESS_KEY`.
   Optional `R2_PUBLIC_BASE_URL` if the bucket has a public custom domain
   (then images are served straight from Cloudflare instead of through `/r/<id>`;
   "Only me" images are still streamed through `/r/<id>`).
   Production uses `https://img.snimok.xyz`; after adding the variable run
   `POST /api/admin/migrate-storage?key=$DEBUG_KEY` with body `{"mode":"publicize"}`
   (repeat until `remaining` is 0) to rewrite existing private references.
4. Redeploy. `GET /api/debug/blob?key=$DEBUG_KEY` shows a `default-storage (r2)`
   probe that puts, reads and deletes a test object.
5. Move existing captures off Vercel Blob:

   ```bash
   cd web && SNIMOK_URL=https://snimok.xyz ADMIN_KEY=<DEBUG_KEY> node scripts/migrate-storage.mjs
   ```

   The server route copies 25 captures per call; captures imported from Gyazo
   are re-fetched from Gyazo when the Blob store is unreachable.

## Deploying the web app to Vercel

1. In the Vercel dashboard open the project → **Storage** and create:
   - a **Neon Postgres** database (injects `DATABASE_URL`),
   - a **Blob** store (injects `BLOB_READ_WRITE_TOKEN`, or `BLOB_STORE_ID` with
     OIDC auth on newer connections; both work). If you created the store with
     **private** access, add the env var `BLOB_ACCESS=private`: images are then
     streamed through `/r/<id>` instead of being served from the blob URL.
2. Optionally set `NEXT_PUBLIC_APP_URL` to your public URL (custom domain).
   Without it the production URL of the project is used.
3. Redeploy. `npm run build` runs `scripts/migrate.mjs`, which applies the SQL
   migrations in `web/drizzle/` before `next build`.

To deploy from a git repo set the project **Root Directory** to `web`.

### Local development

```bash
cd web
npm install
npm run dev
```

Without `DATABASE_URL` the app uses an embedded Postgres (PGlite) in
`web/.pglite`, and without `BLOB_READ_WRITE_TOKEN` uploads are stored in
`web/.uploads`. Both are development-only fallbacks.

Schema changes: edit `src/db/schema.ts`, then `npm run db:generate`.

## Building the macOS app

```bash
cd desktop
SNIMOK_SERVER_URL=https://snimok.xyz ./build.sh   # without it: http://localhost:3000
open build            # Snimok.app and Snimok.zip
```

The app is ad-hoc signed, so on first launch right-click → Open (or run
`xattr -dr com.apple.quarantine Snimok.app`). macOS will ask for **Screen
Recording** permission the first time. The server URL can be changed later from
the menu bar icon → *Server URL…*.

**Screen Recording permission and rebuilds.** macOS ties the permission to the
app's code signature. With the default ad-hoc signature every rebuild looks like
a new app and asks again (old entries linger in System Settings → Privacy &
Security → Screen Recording; remove them or run
`tccutil reset ScreenCapture com.snimok.mac`). For a stable identity create a
self-signed *Code Signing* certificate named "Snimok Dev" (Keychain Access →
Certificate Assistant → Create a Certificate → type "Code Signing", or with
`openssl req -x509` + `security import` + `security add-trusted-cert -p codeSign`);
`build.sh` picks it up automatically, or pass `SNIMOK_SIGN_IDENTITY=<name>`.

**GIF recording** (⌘⇧8 by default, "Record GIF" in the menu): drag the area
in Snimok's own overlay; recording starts immediately and a floating panel shows
the elapsed time with **Stop** and **Cancel** (the shortcut again also stops;
15 s max). Frames come from ScreenCaptureKit at up to 10 fps with their real
durations and are encoded to an animated GIF (≤ 720 px, shrinking until the
file is under 4 MB), then uploaded like a screenshot. GIFs show a GIF badge and
cannot be edited in the browser editor. Window capture is on ⌘⇧9.

Launching the app starts a capture. To start it silently (for example as a
login item) pass `--no-capture`; the menu bar icon and the ⌘⇧7 hotkey still work.

## Importing from Gyazo

**In the browser:** Settings → *Import from Gyazo* → paste a Gyazo access token
(https://gyazo.com/oauth/applications → *New application*, any name, callback
`http://localhost` → **Your access token**) → *Import from Gyazo*. The page
calls `POST /api/import/gyazo` in slices (each under Vercel's 60 s limit) until
the whole library is copied: images keep their original capture dates, app,
page title and URL, description and OCR text, and get the tag `gyazo`. Imports
are idempotent (`captures.source_id = gyazo:<image_id>`), so re-running only
adds what is missing: if the import stops (closed tab, network, Gyazo rate
limit), press *Continue import* and it resumes from page 1, skipping what is
already here in seconds. Each slice imports up to six images in parallel and
transient errors are retried with backoff; the page shows Gyazo's reported
total, the current page and your Gyazo plan. The token is held in the page
during the import and never stored server-side.

To test the importer without a Gyazo account run `node scripts/mock-gyazo.mjs`
and start the dev server with `GYAZO_API_BASE=http://localhost:4567` (the
`snimok-web-mockgyazo` entry in `.claude/launch.json` does exactly that).

**From the command line** (same result, useful for very large libraries):
`web/scripts/import-gyazo.mjs`.

1. Get a Gyazo API token as above.
2. In Snimok open **Settings → API tokens** and create a token.
3. Run (Node 18+):

   ```bash
   cd web
   GYAZO_TOKEN=... SNIMOK_TOKEN=... npm run import:gyazo -- --dry-run   # preview
   GYAZO_TOKEN=... SNIMOK_TOKEN=... npm run import:gyazo                # import
   ```

Progress is saved to `import-gyazo.state.json`, so the script can be re-run to
resume or retry failures. Options: `--limit N`, `--concurrency N`,
`--from-json file.json` (use a saved Gyazo API response instead of the API).
Images over 4.4 MB are skipped (Vercel's request limit); Gyazo GIF/video
captures without a downloadable image URL are skipped too. Set `SNIMOK_URL` to
point at another deployment.

## API

| Method | Path | Notes |
| --- | --- | --- |
| `POST` | `/api/upload` | `Authorization: Bearer <token>` for account uploads, or `X-Snimok-Device: <id>` for anonymous ones; multipart field `imagedata` (Gyazo-compatible) or raw `image/*` body. Optional fields: `title`, `desc`, `tags` (comma-separated), `app`, `source_title`, `referer_url`, `ocr`, `access_policy` (`anyone`/`only_me`), `created_at`. Returns `permalink_url`, `image_url`, tags, size. |
| `GET` | `/claim?device=&next=` | Sets the device cookie and redirects to `next` (used by the app to open links). |
| `GET` | `/api/captures/:id` | Public JSON metadata. |
| `PUT` | `/api/captures/:id` | Owner (account or device) only, replaces the image (used by the editor). |
| `DELETE` | `/api/captures/:id` | Owner (account or device) only. |
| `GET` | `/r/:id` | 302 to the current image file (stable direct link). |
| `POST` | `/api/desktop/code` | Start device sign-in → `{code, verify_url}`. |
| `GET` | `/api/desktop/poll?code=` | `pending` → `{status:"ok", token}` once approved. |

Personal API tokens for scripts can be created under **Settings**.
