import { z } from "zod";
import { deleteReport, renameReport } from "@ft/db";
import { errors } from "@/lib/api/errors";
import { route } from "@/lib/api/handler";

const Rename = z.strictObject({ title: z.string().trim().min(1).max(120) });
const idOf = (id: string) => {
  if (!z.uuid().safeParse(id).success) throw errors.notFound();
  return id;
};

/** PATCH /api/me/reports/:id: rename one of the caller's saved reports (R11, FR-012). */
export const PATCH = route<typeof Rename, { id: string }>({ auth: "user", name: "/api/me/reports/:id", body: Rename }, async ({ params, body, supabase }) => {
  if (!(await renameReport(supabase!, idOf(params.id), body.title))) throw errors.notFound();
  return Response.json({ title: body.title });
});

/** DELETE /api/me/reports/:id: delete one of the caller's saved reports. The records it showed are not touched. */
export const DELETE = route<undefined, { id: string }>({ auth: "user", name: "/api/me/reports/:id" }, async ({ params, supabase }) => {
  if (!(await deleteReport(supabase!, idOf(params.id)))) throw errors.notFound();
  return new Response(null, { status: 204 });
});
