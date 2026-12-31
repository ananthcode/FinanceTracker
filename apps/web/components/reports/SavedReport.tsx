"use client";

import { useRouter } from "next/navigation";
import { useRef, useState, useTransition } from "react";
import { pdfFromJpegPages } from "@ft/core";
import { ConfirmDialog } from "@/components/ConfirmDialog";
import { Dialog } from "@/components/Dialog";
import { useDisplay } from "@/components/providers/DisplayProvider";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { apiFetch } from "@/lib/api/client";
import { printReport, reportFileName, reportPages, reportPng } from "@/lib/report-image";

function save(blob: Blob, name: string) {
  const url = URL.createObjectURL(blob);
  const a = document.createElement("a");
  a.href = url;
  a.download = name;
  document.body.append(a);
  a.click();
  a.remove();
  URL.revokeObjectURL(url);
}

/**
 * A saved report with Refresh, Rename, Delete and downloads (R11 US2). With hide-balances on, the whole
 * report is covered: bars and shades would give the amounts away as well as the numbers do. The files are
 * made in this browser; nothing is uploaded.
 */
export function SavedReportView({ id, title, html, css }: { id: string | null; title: string; html: string | null; css: string }) {
  const router = useRouter();
  const { hideBalances } = useDisplay();
  const frame = useRef<HTMLDivElement>(null);
  const [refreshing, startRefresh] = useTransition();
  const [busy, setBusy] = useState(false);
  const [asking, setAsking] = useState<"rename" | "delete" | null>(null);
  const [name, setName] = useState(title);
  const [canPrint, setCanPrint] = useState(false);
  const [status, setStatus] = useState<{ ok: boolean; text: string } | null>(null);

  async function download(kind: "png" | "pdf") {
    if (!html) return;
    setBusy(true);
    setStatus(null);
    try {
      const blob =
        kind === "png" ? await reportPng(html, css) : new Blob([pdfFromJpegPages(await reportPages(html, css)) as Uint8Array<ArrayBuffer>], { type: "application/pdf" });
      const file = reportFileName(title, kind);
      save(blob, file);
      setStatus({ ok: true, text: `Downloaded ${file}.` });
    } catch {
      // Some browsers do not let a page turn itself into a picture.
      setCanPrint(true);
      setStatus({ ok: false, text: "This browser could not make the file. Use Print instead, and choose Save as PDF." });
    } finally {
      setBusy(false);
    }
  }

  async function change(init: { method: string; body?: unknown }, done: () => void) {
    setBusy(true);
    const res = await apiFetch(`/api/me/reports/${id}`, init);
    setBusy(false);
    setAsking(null);
    if (res.ok) done();
    else setStatus({ ok: false, text: res.error?.message ?? "That did not work. Please try again." });
  }

  const usable = html !== null && !hideBalances;
  return (
    <>
      <div className="flex flex-wrap gap-2">
        <Button type="button" variant="outline" size="sm" disabled={refreshing || !html} onClick={() => startRefresh(() => router.refresh())}>
          {refreshing ? "Refreshing…" : "Refresh"}
        </Button>
        <Button type="button" variant="outline" size="sm" disabled={busy || !usable} onClick={() => void download("png")}>
          Save image
        </Button>
        <Button type="button" variant="outline" size="sm" disabled={busy || !usable} onClick={() => void download("pdf")}>
          Save PDF
        </Button>
        {canPrint && usable && (
          <Button type="button" variant="outline" size="sm" onClick={() => printReport(html, css, title)}>
            Print
          </Button>
        )}
        {id && (
          <>
            <Button
              type="button"
              variant="outline"
              size="sm"
              disabled={busy}
              onClick={() => {
                setName(title);
                setAsking("rename");
              }}
            >
              Rename
            </Button>
            <Button type="button" variant="outline" size="sm" disabled={busy} onClick={() => setAsking("delete")}>
              Delete
            </Button>
          </>
        )}
      </div>
      <p role="status" className={`text-sm ${status && !status.ok ? "text-red-700 dark:text-red-300" : "text-muted-foreground"}`}>
        {status?.text}
      </p>

      <style dangerouslySetInnerHTML={{ __html: css }} />
      {html === null ? (
        <p>This report was made with a version of the app that is no longer supported. Ask your assistant to make it again.</p>
      ) : hideBalances ? (
        <div className="rounded-lg border border-border p-6">
          <h1 className="text-xl font-semibold">{title}</h1>
          <p className="mt-1 text-sm">This report is hidden because Hide balances is on. Switch it off to see the report.</p>
        </div>
      ) : (
        <div ref={frame} id="saved-report" dangerouslySetInnerHTML={{ __html: html }} />
      )}

      {asking === "rename" && (
        <Dialog title="Rename report" onClose={() => setAsking(null)}>
          <form
            className="flex flex-col gap-3"
            onSubmit={(e) => {
              e.preventDefault();
              void change({ method: "PATCH", body: { title: name.trim() } }, () => {
                setStatus({ ok: true, text: "Renamed." });
                router.refresh();
              });
            }}
          >
            <Label htmlFor="report-name">Name</Label>
            <Input id="report-name" required maxLength={120} value={name} onChange={(e) => setName(e.target.value)} />
            <div className="flex justify-end gap-2">
              <Button type="button" variant="outline" onClick={() => setAsking(null)}>
                Cancel
              </Button>
              <Button type="submit" disabled={busy || name.trim() === ""}>
                Rename
              </Button>
            </div>
          </form>
        </Dialog>
      )}
      {asking === "delete" && (
        <ConfirmDialog
          title="Delete this report?"
          confirmLabel="Delete"
          destructive
          busy={busy}
          onCancel={() => setAsking(null)}
          onConfirm={() =>
            void change({ method: "DELETE" }, () => {
              router.replace("/reports/saved");
              router.refresh();
            })
          }
        >
          The report &ldquo;{title}&rdquo; is removed for good. Your transactions and accounts are not touched.
        </ConfirmDialog>
      )}
    </>
  );
}
