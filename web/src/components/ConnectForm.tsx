"use client";

import { useActionState } from "react";
import { approveDeviceCode, type ConnectState } from "@/app/connect/actions";

export function ConnectForm({
  code,
  email,
  sameNetwork,
  place,
  minutesAgo,
}: {
  code: string;
  email: string;
  /** The app asked from this browser's network: the usual, safe case. */
  sameNetwork: boolean;
  place: string | null;
  minutesAgo: number;
}) {
  const [state, action, pending] = useActionState<ConnectState, FormData>(
    approveDeviceCode,
    undefined,
  );
  if (state?.ok) {
    return (
      <div className="card w-full max-w-md p-8 text-center space-y-3">
        <div className="mx-auto flex h-12 w-12 items-center justify-center rounded-full bg-green-500/15 text-green-600 text-2xl">
          ✓
        </div>
        <h1 className="text-xl font-semibold">Desktop app connected</h1>
        <p className="text-sm text-muted">
          You can close this tab and go back to Snimok. Your pending screenshot
          is uploading now.
        </p>
      </div>
    );
  }
  return (
    <form action={action} className="card w-full max-w-md p-8 space-y-4">
      <h1 className="text-xl font-semibold">Connect Snimok for Mac</h1>
      <p className="text-sm text-muted">
        A Snimok app wants to upload screenshots to{" "}
        <span className="font-medium text-foreground">{email}</span> and change
        its settings. Only continue if you clicked “Connect account…” in Snimok
        on your Mac just now.
      </p>
      <dl className="grid grid-cols-[auto_1fr] gap-x-4 gap-y-1 rounded-md border border-border bg-background px-4 py-3 text-sm">
        <dt className="label">Code</dt>
        <dd className="data">{code}</dd>
        <dt className="label">Requested</dt>
        <dd className="data">{minutesAgo < 1 ? "just now" : `${minutesAgo} min ago`}</dd>
        {place ? (
          <>
            <dt className="label">From</dt>
            <dd className="data">{place}</dd>
          </>
        ) : null}
      </dl>
      {sameNetwork ? null : (
        <div className="space-y-3 rounded-md border border-danger/50 bg-danger/10 p-3 text-sm" role="alert">
          <p>
            <strong>This request came from a different network than this browser.</strong>{" "}
            That happens with a VPN or iCloud Private Relay. But if someone sent
            you this link, stop here: connecting would give them access to your
            account.
          </p>
          <label className="flex items-start gap-2">
            <input type="checkbox" name="confirm" value="mine" required className="mt-0.5" />
            <span>I started this on my own Mac</span>
          </label>
        </div>
      )}
      <input type="hidden" name="code" value={code} />
      {state?.error ? (
        <p className="text-sm text-danger" role="alert">
          {state.error}
        </p>
      ) : null}
      <button className="btn btn-primary w-full" disabled={pending}>
        {pending ? "Connecting…" : "Connect"}
      </button>
    </form>
  );
}
