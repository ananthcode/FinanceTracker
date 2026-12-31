import { z } from "zod";
import { approveAssistant, AssistantError, assistantForApproval } from "@ft/db";
import { ApiError, errors } from "@/lib/api/errors";
import { route } from "@/lib/api/handler";
import { hashSecret, isOurResource, newSecret, siteUrl } from "@/lib/assistant/oauth";
import { hitRateLimit } from "@/lib/rate-limit";

const Body = z.strictObject({
  clientId: z.uuid(),
  redirectUri: z.string().max(500),
  challenge: z.string().regex(/^[A-Za-z0-9_-]{43}$/),
  state: z.string().max(2000).nullable(),
  resource: z.string().max(500).nullable(),
  allow: z.boolean(),
  canRecord: z.boolean(),
});

/**
 * POST /api/oauth/approve: the signed-in user's answer on the approval page (R11, FR-002). Answers with where
 * to go next. Only this site's own page can send it (the route wrapper checks the origin), and the browser is
 * only ever sent to an address the assistant registered.
 */
export const POST = route({ auth: "user", name: "/api/oauth/approve", body: Body }, async ({ body, user, supabase }) => {
  if (!user!.setupComplete) throw errors.forbidden();
  if (!(await hitRateLimit("assistant-approve", user!.id, 3600, 30))) throw errors.tryLater();
  const assistant = await assistantForApproval(supabase!, body.clientId, body.redirectUri);
  if (!assistant || !isOurResource(body.resource)) throw errors.validation("This connection request is not valid. Start again from the assistant.");

  const to = new URL(body.redirectUri);
  if (body.allow) {
    const code = newSecret("ftc");
    try {
      await approveAssistant(supabase!, { clientId: body.clientId, redirectUri: body.redirectUri, challenge: body.challenge, codeHash: hashSecret(code), canRecord: body.canRecord });
    } catch (err) {
      if (err instanceof AssistantError && err.code === "LIMIT_REACHED") {
        throw new ApiError(409, "LIMIT_REACHED", "You have 20 connected assistants. Disconnect one in Settings first.");
      }
      throw err;
    }
    to.searchParams.set("code", code);
  } else {
    to.searchParams.set("error", "access_denied");
  }
  if (body.state !== null) to.searchParams.set("state", body.state);
  to.searchParams.set("iss", siteUrl());
  return Response.json({ to: to.toString() }, { headers: { "Cache-Control": "no-store" } });
});
