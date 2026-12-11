"use client";

import { useState } from "react";
import { secureBatch } from "@/app/admin/actions";

/** Runs secureBatch() until every "Only me" file sits at a private key. */
export function SecurePrivateButton({ pending }: { pending: number }) {
  const [left, setLeft] = useState(pending);
  const [moved, setMoved] = useState(0);
  const [failed, setFailed] = useState(0);
  const [running, setRunning] = useState(false);
  const [error, setError] = useState<string | null>(null);

  async function run() {
    setRunning(true);
    setError(null);
    let total = 0;
    let lastFailed = 0;
    try {
      for (;;) {
        const res = await secureBatch();
        if ("error" in res) throw new Error(res.error);
        total += res.moved;
        lastFailed = res.failed;
        setMoved(total);
        setFailed(lastFailed);
        setLeft(res.remaining);
        // Stop when done, or when a batch only hit files it cannot move.
        if (res.remaining === 0 || res.moved === 0) break;
      }
    } catch (err) {
      setError(err instanceof Error ? err.message : String(err));
    } finally {
      setRunning(false);
    }
  }

  if (left === 0 && !running) {
    return (
      <p className="data text-sm text-muted">
        All “Only me” files are private{moved ? ` · ${moved} moved` : ""}.
      </p>
    );
  }
  return (
    <div className="flex flex-wrap items-center gap-3 text-sm">
      <button className="btn btn-primary" onClick={run} disabled={running}>
        {running ? "Moving…" : `Make ${left} “Only me” files private`}
      </button>
      {moved || running ? <span className="data text-muted">{moved} moved · {left} left</span> : null}
      {failed ? <span className="data text-danger">{failed} could not be moved (see logs)</span> : null}
      {error ? <span className="text-danger">{error}</span> : null}
    </div>
  );
}
