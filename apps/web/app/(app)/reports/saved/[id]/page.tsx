import Link from "next/link";
import { notFound } from "next/navigation";
import { z } from "zod";
import { DEFAULT_PREFERENCES, drawReport, exampleReport, REPORT_CSS, reportDesignSchema } from "@ft/core";
import { getPreferences, getReport } from "@ft/db";
import { SavedReportView } from "@/components/reports/SavedReport";
import { drawOptions, viewReport } from "@/lib/assistant/reports";
import { createServerSupabase } from "@/lib/supabase/server";

/**
 * One saved report, drawn with today's figures each time it is opened (R11 US2, FR-012). `example` is the
 * app's own. The page's words from the assistant are escaped when drawn (core), never treated as HTML.
 */
export default async function SavedReportPage({ params }: { params: Promise<{ id: string }> }) {
  const { id } = await params;
  const example = id === "example";
  if (!example && !z.uuid().safeParse(id).success) notFound();

  const supabase = await createServerSupabase();
  const { data } = await supabase.auth.getUser();
  const [preferences, saved] = await Promise.all([getPreferences(supabase, data.user?.id ?? ""), example ? null : getReport(supabase, id)]);
  if (!example && !saved) notFound();
  const prefs = preferences ?? DEFAULT_PREFERENCES;
  const parsed = example ? null : reportDesignSchema.safeParse(saved!.design);
  const design = example ? exampleReport() : parsed!.success ? { ...parsed!.data, title: saved!.title } : null;

  const html = design ? drawReport(await viewReport(design, supabase, prefs), drawOptions(prefs, saved?.madeBy ?? null)) : null;
  return (
    <section aria-label="Saved report" className="flex flex-col gap-4">
      <p className="text-sm">
        <Link href="/reports/saved" className="text-brand-strong hover:underline dark:text-brand">
          Saved reports
        </Link>
      </p>
      {example && (
        <p className="text-sm text-muted-foreground">
          An example made by Finance Tracker from your own figures. A connected assistant can make others and add its comments.
        </p>
      )}
      <SavedReportView id={example ? null : id} title={design?.title ?? saved!.title} html={html} css={REPORT_CSS} />
    </section>
  );
}
