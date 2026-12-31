import Link from "next/link";
import { listReports } from "@ft/db";
import { DateText } from "@/components/DateText";
import { createServerSupabase } from "@/lib/supabase/server";

const link = "text-brand-strong hover:underline dark:text-brand";

/** Reports › Saved (R11 US2, FR-012): the visual reports made with connected assistants, and an example. */
export default async function SavedReportsPage() {
  const supabase = await createServerSupabase();
  const reports = await listReports(supabase);
  return (
    <section aria-labelledby="page-title" className="flex flex-col gap-4">
      <p className="text-sm">
        <Link href="/reports" className={link}>
          Reports
        </Link>
      </p>
      <h1 id="page-title" className="text-2xl font-semibold">
        Saved reports
      </h1>
      <p className="max-w-prose text-sm text-muted-foreground">
        Visual reports your AI assistant made for you. Only you can see them, and each one opens with today&apos;s figures.
      </p>
      {reports.length === 0 ? (
        <div className="flex max-w-prose flex-col gap-2 rounded-lg border border-border p-4">
          <p className="font-medium">No saved reports yet</p>
          <p className="text-sm">
            <Link href="/settings#ai-assistants" className={link}>
              Connect an AI assistant
            </Link>{" "}
            and ask it for one, for example: &ldquo;Make a visual report of where my money went this year.&rdquo;
          </p>
        </div>
      ) : (
        <ul aria-label="Saved reports" className="divide-y divide-border">
          {reports.map((r) => (
            <li key={r.id} className="flex flex-wrap items-baseline gap-x-3 py-2">
              <Link href={`/reports/saved/${r.id}`} className={`font-medium break-words ${link}`}>
                {r.title}
              </Link>
              <span className="text-sm text-muted-foreground">
                {r.madeBy && `${r.madeBy} · `}
                <DateText instant={r.updatedAt} />
              </span>
            </li>
          ))}
        </ul>
      )}
      <p className="text-sm">
        <Link href="/reports/saved/example" className={link}>
          See an example with your own figures
        </Link>
      </p>
    </section>
  );
}
