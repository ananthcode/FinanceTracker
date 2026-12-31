import type { Metadata } from "next";
import Link from "next/link";
import { redirect } from "next/navigation";
import { z } from "zod";
import { assistantForApproval } from "@ft/db";
import { isOurResource } from "@/lib/assistant/oauth";
import { checkEnvironment } from "@/lib/environment-guard";
import { createServerSupabase } from "@/lib/supabase/server";
import { ApproveForm } from "./ApproveForm";

export const metadata: Metadata = { title: "Connect an AI assistant · Finance Tracker" };

const LOCAL = new Set(["localhost", "127.0.0.1", "[::1]"]);

/**
 * /oauth/authorize: the signed-in user decides whether an assistant may connect (R11, FR-002). The proxy has
 * already asked for sign-in. A request from an unknown assistant, or for an address it did not register, is
 * shown as an error here and never sent anywhere.
 */
export default async function AuthorizePage({ searchParams }: { searchParams: Promise<Record<string, string | string[] | undefined>> }) {
  const env = await checkEnvironment();
  if (env === "mismatch") redirect("/config-error");
  if (env === "unavailable") redirect("/unavailable");

  const params = await searchParams;
  const one = (key: string) => (typeof params[key] === "string" ? params[key] : undefined);
  const clientId = one("client_id");
  const redirectUri = one("redirect_uri");
  const challenge = one("code_challenge");
  const supabase = await createServerSupabase();
  const { data } = await supabase.auth.getUser();

  const wellFormed =
    z.uuid().safeParse(clientId).success &&
    !!redirectUri &&
    !!challenge &&
    /^[A-Za-z0-9_-]{43}$/.test(challenge) &&
    one("code_challenge_method") === "S256" &&
    one("response_type") === "code" &&
    (one("state")?.length ?? 0) <= 2000 &&
    isOurResource(one("resource"));
  const assistant = wellFormed ? await assistantForApproval(supabase, clientId!, redirectUri!) : null;

  if (!assistant) {
    return (
      <main className="mx-auto flex w-full max-w-md flex-1 flex-col gap-4 p-6">
        <h1 className="text-2xl font-semibold">This connection request is not valid</h1>
        <p>Nothing was connected. Start again from your AI assistant. If it happens again, remove Finance Tracker there and add it anew.</p>
        <Link href="/settings#ai-assistants" className="text-brand-strong hover:underline dark:text-brand">
          How to connect an assistant
        </Link>
      </main>
    );
  }

  const host = new URL(redirectUri!).hostname;
  return (
    <main className="mx-auto flex w-full max-w-md flex-1 flex-col gap-4 p-6">
      <ApproveForm
        request={{ clientId: clientId!, redirectUri: redirectUri!, challenge: challenge!, state: one("state") ?? null, resource: one("resource") ?? null }}
        name={assistant.name}
        again={assistant.connected}
        host={host}
        local={LOCAL.has(host)}
        email={data.user?.email ?? ""}
      />
    </main>
  );
}
