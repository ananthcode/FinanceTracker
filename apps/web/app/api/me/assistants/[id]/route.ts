import { z } from "zod";
import { disconnectAssistant, setAssistantRecording } from "@ft/db";
import { errors } from "@/lib/api/errors";
import { route } from "@/lib/api/handler";

const Permission = z.strictObject({ canRecord: z.boolean() });
const idOf = (id: string) => {
  if (!z.uuid().safeParse(id).success) throw errors.notFound();
  return id;
};

/** PATCH /api/me/assistants/:id: allow or stop recording by one connected assistant, at once (R11, FR-003). */
export const PATCH = route<typeof Permission, { id: string }>(
  { auth: "user", name: "/api/me/assistants/:id", body: Permission },
  async ({ params, body, supabase }) => {
    if (!(await setAssistantRecording(supabase!, idOf(params.id), body.canRecord))) throw errors.notFound();
    return Response.json({ canRecord: body.canRecord });
  },
);

/** DELETE /api/me/assistants/:id: disconnect; its keys stop working at once (R11, FR-003). */
export const DELETE = route<undefined, { id: string }>({ auth: "user", name: "/api/me/assistants/:id" }, async ({ params, supabase }) => {
  if (!(await disconnectAssistant(supabase!, idOf(params.id)))) throw errors.notFound();
  return new Response(null, { status: 204 });
});
