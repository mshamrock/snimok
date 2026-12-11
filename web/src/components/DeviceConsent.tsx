import { adoptDeviceCaptures, forgetDevice } from "@/app/(library)/actions";
import { imageUrl } from "@/lib/captures";
import type { Capture } from "@/db/schema";

/**
 * Asks before a Mac's anonymous captures join the signed-in account. Shown
 * when this browser carries a device the account has not linked yet — which
 * is the normal first-run case, but also what a stranger's /claim link looks
 * like, so the user sees the actual pictures before deciding.
 */
export function DeviceConsent({ total, latest }: { total: number; latest: Capture[] }) {
  const nf = new Intl.NumberFormat("en");
  return (
    <section aria-labelledby="device-consent" className="card mb-6 space-y-4 border-accent/60 p-4">
      <div className="space-y-1">
        <h2 id="device-consent" className="font-semibold">
          {nf.format(total)} capture{total === 1 ? "" : "s"} from a Mac {total === 1 ? "is" : "are"} not in your account
        </h2>
        <p className="text-sm text-muted">
          They were taken by a Snimok app that is not signed in. Add them only if they are yours: once added, that
          Mac&apos;s future captures land in your account too.
        </p>
      </div>
      <div className="flex gap-2 overflow-x-auto">
        {latest.map((c) => (
          // eslint-disable-next-line @next/next/no-img-element
          <img
            key={c.id}
            src={imageUrl(c)}
            alt={c.title ?? "Capture"}
            className="h-20 w-32 shrink-0 rounded-sm bg-stage object-contain ring-1 ring-border"
          />
        ))}
      </div>
      <div className="flex flex-wrap gap-2">
        <form action={adoptDeviceCaptures}>
          <button className="btn btn-primary">Add to my account</button>
        </form>
        <form action={forgetDevice}>
          <button className="btn">Not mine</button>
        </form>
      </div>
    </section>
  );
}
