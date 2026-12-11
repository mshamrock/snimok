import { Header } from "@/components/Header";
import { ConnectForm } from "@/components/ConnectForm";
import { requireUser } from "@/lib/auth";
import { fromSameNetwork, minutesSince, pendingCode } from "@/lib/devicecodes";

export const metadata = { title: "Connect desktop app" };

export default async function ConnectPage({
  searchParams,
}: {
  searchParams: Promise<Record<string, string | string[] | undefined>>;
}) {
  const { code } = await searchParams;
  const codeStr = typeof code === "string" ? code.trim().toLowerCase() : "";
  const user = await requireUser(`/connect?code=${encodeURIComponent(codeStr)}`);
  const row = codeStr ? await pendingCode(codeStr) : null;
  const sameNetwork = row ? await fromSameNetwork(row) : false;
  return (
    <>
      <Header />
      <main className="flex flex-1 items-center justify-center p-6">
        {row ? (
          <ConnectForm
            code={row.code}
            email={user.email}
            sameNetwork={sameNetwork}
            place={row.requesterPlace}
            minutesAgo={minutesSince(row.createdAt)}
          />
        ) : codeStr ? (
          <div className="card w-full max-w-md p-8 text-center text-sm text-muted">
            This sign-in link has expired or was already used. Start again
            from the Snimok menu bar icon → “Connect account…”.
          </div>
        ) : (
          <div className="card w-full max-w-md p-8 text-center text-sm text-muted">
            Open this page from the Snimok desktop app (menu bar icon →
            “Connect account…”).
          </div>
        )}
      </main>
    </>
  );
}
