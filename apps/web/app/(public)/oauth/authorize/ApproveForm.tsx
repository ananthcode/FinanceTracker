"use client";

import { useState } from "react";
import { Alert, AlertDescription } from "@/components/ui/alert";
import { Button } from "@/components/ui/button";
import { apiFetch } from "@/lib/api/client";

/** What the assistant asks for, in plain words, and the user's answer (R11 US1 1; recording off, FR-014). */
export function ApproveForm({
  request,
  name,
  again,
  host,
  local,
  email,
}: {
  request: { clientId: string; redirectUri: string; challenge: string; state: string | null; resource: string | null };
  name: string;
  /** This assistant is already connected. */
  again: boolean;
  host: string;
  local: boolean;
  email: string;
}) {
  const [canRecord, setCanRecord] = useState(false);
  const [busy, setBusy] = useState(false);
  const [sent, setSent] = useState(false);
  const [error, setError] = useState<string | null>(null);

  async function answer(allow: boolean) {
    setBusy(true);
    setError(null);
    const res = await apiFetch<{ to: string }>("/api/oauth/approve", { body: { ...request, allow, canRecord: allow && canRecord } });
    if (!res.ok || !res.data) {
      setBusy(false);
      setError(res.error?.message ?? "That did not work. Please try again.");
      return;
    }
    setSent(true);
    window.location.assign(res.data.to);
  }

  return (
    <>
      <h1 className="text-2xl font-semibold">Connect {name}?</h1>
      <p>
        An assistant calling itself <strong>{name}</strong> wants to use your Finance Tracker
        {email && (
          <>
            {" "}
            as <strong>{email}</strong>
          </>
        )}
        .
      </p>
      <p id="approve-destination" className="rounded-md border border-border p-3 text-sm">
        {local ? (
          <>
            Your answer goes to <strong>an app on this computer</strong>. Allow it only if you just started connecting one.
          </>
        ) : (
          <>
            Your answer goes to <strong>{host}</strong>. Allow it only if you just started connecting there.
          </>
        )}
      </p>
      <div className="flex flex-col gap-2">
        <h2 className="font-medium">It will be able to</h2>
        <ul className="list-disc pl-5 text-sm">
          <li>See your accounts and balances, transactions, people, payment plan, warranties, templates and reports</li>
          <li>Make visual reports, and change the reports saved in your account</li>
        </ul>
        <h2 className="mt-2 font-medium">It will never be able to</h2>
        <ul className="list-disc pl-5 text-sm">
          <li>Delete or reset your records, export or import them, or open your attachments</li>
          <li>Change your sign-in, your settings or other users</li>
        </ul>
      </div>
      <label className="flex items-start gap-2 text-sm">
        <input type="checkbox" className="mt-1" checked={canRecord} disabled={busy} onChange={(e) => setCanRecord(e.target.checked)} />
        <span>
          <span className="font-medium">Also allow recording</span>
          <br />
          It may add and correct transactions when you ask. You can switch this on or off later in Settings.
        </span>
      </label>
      <p className="text-sm text-muted-foreground">
        What it looks up is sent to the company that runs the assistant, under that company&apos;s privacy terms. You can disconnect it at any time in
        Settings.{again && " It is already connected; allowing it again adds a second connection."}
      </p>
      {error && (
        <Alert variant="destructive" role="alert">
          <AlertDescription>{error}</AlertDescription>
        </Alert>
      )}
      <div className="flex gap-2">
        <Button type="button" disabled={busy} onClick={() => void answer(true)}>
          Allow
        </Button>
        <Button type="button" variant="outline" disabled={busy} onClick={() => void answer(false)}>
          Refuse
        </Button>
      </div>
      <p role="status" className="text-sm">
        {sent && "Done. You can return to your assistant if this page stays open."}
      </p>
    </>
  );
}
