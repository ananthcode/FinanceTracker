"use client";

import Link from "next/link";
import { useRouter } from "next/navigation";
import { useState } from "react";
import type { AssistantConnection } from "@ft/db";
import { ConfirmDialog } from "@/components/ConfirmDialog";
import { DateText } from "@/components/DateText";
import { Alert, AlertDescription } from "@/components/ui/alert";
import { Button } from "@/components/ui/button";
import { apiFetch } from "@/lib/api/client";

/**
 * Settings › AI assistants (R11 US1; FR-003, FR-014, FR-017): the address to connect to, how to do it in
 * Claude, and every connected assistant with its recording switch and Disconnect, both effective at once.
 */
export function Assistants({ address, connected }: { address: string; connected: AssistantConnection[] | null }) {
  const router = useRouter();
  const [busy, setBusy] = useState<string | null>(null);
  /** The switch just used, shown at once; the page's own answer takes over when it arrives. */
  const [asked, setAsked] = useState<{ id: string; canRecord: boolean } | null>(null);
  const [leaving, setLeaving] = useState<AssistantConnection | null>(null);
  const [status, setStatus] = useState<{ ok: boolean; text: string } | null>(null);

  async function send(c: AssistantConnection, init: { method: string; body?: unknown }, done: string) {
    setBusy(c.id);
    setStatus(null);
    const res = await apiFetch(`/api/me/assistants/${c.id}`, init);
    setBusy(null);
    setLeaving(null);
    if (!res.ok) setAsked(null);
    setStatus(res.ok ? { ok: true, text: done } : { ok: false, text: res.error?.message ?? "That did not work. Please try again." });
    router.refresh();
  }

  async function copy() {
    try {
      await navigator.clipboard.writeText(address);
      setStatus({ ok: true, text: "Address copied." });
    } catch {
      setStatus({ ok: false, text: "The browser did not allow copying. Select the address and copy it." });
    }
  }

  return (
    <section id="ai-assistants" aria-labelledby="ai-assistants-title" className="flex scroll-mt-4 flex-col gap-3">
      <h2 id="ai-assistants-title" className="text-lg font-medium">
        AI assistants
      </h2>
      <p className="max-w-prose text-sm text-muted-foreground">
        Connect Claude, or another assistant that supports MCP, to ask about your money and get visual reports. It can only look things up unless you
        allow recording. What it looks up is sent to the company that runs it.
      </p>
      <div className="flex flex-wrap items-center gap-2">
        <span className="text-sm">Address</span>
        <code id="assistant-address" className="rounded-md border border-border bg-muted px-2 py-1 text-sm break-all">
          {address}
        </code>
        <Button type="button" variant="outline" size="sm" onClick={() => void copy()}>
          Copy
        </Button>
      </div>
      <details className="text-sm">
        <summary className="cursor-pointer font-medium">How to connect</summary>
        <div className="mt-2 flex max-w-prose flex-col gap-3">
          <div>
            <h3 className="font-medium">Claude on the web, desktop or phone</h3>
            <ol className="list-decimal pl-5">
              <li>In Claude, open Settings, then Connectors, and choose to add a custom connector.</li>
              <li>Name it Finance Tracker and paste the address above.</li>
              <li>Choose Connect, sign in here if asked, and allow it.</li>
            </ol>
            <p className="mt-1 text-muted-foreground">Claude reaches the address from the internet, so it must start with https and not be on your own computer.</p>
          </div>
          <div>
            <h3 className="font-medium">Claude Code</h3>
            <p>Run this in a terminal, then type /mcp in Claude Code and sign in:</p>
            <code className="mt-1 block rounded-md border border-border bg-muted px-2 py-1 break-all">claude mcp add --transport http finance-tracker {address}</code>
          </div>
          <div>
            <h3 className="font-medium">Other assistants</h3>
            <p>
              Any assistant that can add a remote MCP server with sign-in (OAuth) can use the same address. ChatGPT offers this only on some plans, and it
              has not been tested yet.
            </p>
          </div>
          <div>
            <h3 className="font-medium">Good to know</h3>
            <ul className="list-disc pl-5">
              <li>Finance Tracker works out every figure. The assistant writes the words, and it can be wrong: check what matters.</li>
              <li>Where a chat cannot show a report, it gives a summary and a link to the saved report.</li>
              <li>An assistant cannot delete transactions, open attachments, or change your settings.</li>
              <li>A connection that is not used for 90 days ends by itself.</li>
            </ul>
          </div>
        </div>
      </details>

      {status && (
        <Alert variant={status.ok ? "default" : "destructive"} role={status.ok ? "status" : "alert"}>
          <AlertDescription>{status.text}</AlertDescription>
        </Alert>
      )}

      {connected === null ? (
        <p className="text-sm">The connected assistants could not be read. Reload the page to try again.</p>
      ) : connected.length === 0 ? (
        <p className="text-sm text-muted-foreground">No assistant is connected.</p>
      ) : (
        <ul aria-label="Connected assistants" className="flex flex-col divide-y divide-border rounded-md border border-border">
          {connected.map((c) => (
            <li key={c.id} className="flex flex-wrap items-center gap-x-4 gap-y-2 p-3">
              <div className="flex min-w-0 flex-1 basis-56 flex-col">
                <span className="font-medium break-words">{c.name}</span>
                <span className="text-sm text-muted-foreground">
                  {c.host} · connected <DateText instant={c.approvedAt} />
                  {c.lastUsedAt ? (
                    <>
                      {" "}
                      · last used <DateText instant={c.lastUsedAt} />
                    </>
                  ) : (
                    " · not used yet"
                  )}
                </span>
              </div>
              <label className="flex items-center gap-2 text-sm">
                <input
                  type="checkbox"
                  checked={asked?.id === c.id ? asked.canRecord : c.canRecord}
                  disabled={busy !== null}
                  aria-label={`Allow recording by ${c.name}`}
                  onChange={(e) => {
                    const canRecord = e.target.checked;
                    setAsked({ id: c.id, canRecord });
                    void send(
                      c,
                      { method: "PATCH", body: { canRecord } },
                      canRecord ? `${c.name} may now add and correct transactions when you ask.` : `${c.name} can now only look things up.`,
                    );
                  }}
                />
                Allow recording
              </label>
              <Button type="button" variant="outline" size="sm" disabled={busy !== null} aria-label={`Disconnect ${c.name}`} onClick={() => setLeaving(c)}>
                Disconnect
              </Button>
            </li>
          ))}
        </ul>
      )}
      <p className="text-sm">
        <Link href="/reports/saved" className="text-brand-strong hover:underline dark:text-brand">
          Saved reports
        </Link>
      </p>

      {leaving && (
        <ConfirmDialog
          title={`Disconnect ${leaving.name}?`}
          confirmLabel="Disconnect"
          busy={busy !== null}
          onConfirm={() => void send(leaving, { method: "DELETE" }, `${leaving.name} was disconnected.`)}
          onCancel={() => setLeaving(null)}
        >
          It loses access at once. Your records and saved reports stay, and what it already read stays with the company that runs it.
        </ConfirmDialog>
      )}
    </section>
  );
}
