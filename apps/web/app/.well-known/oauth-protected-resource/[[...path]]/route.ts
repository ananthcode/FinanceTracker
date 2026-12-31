import { mcpUrl, siteUrl } from "@/lib/assistant/oauth";

export const dynamic = "force-dynamic";

/** Tells an assistant where to sign in for the connection address (RFC 9728, R11). */
export async function GET(_request: Request, { params }: { params: Promise<{ path?: string[] }> }) {
  const path = (await params).path?.join("/") ?? "";
  if (path !== "" && path !== "api/mcp") return new Response(null, { status: 404 });
  return Response.json({ resource: mcpUrl(), authorization_servers: [siteUrl()], bearer_methods_supported: ["header"], resource_name: "Finance Tracker" });
}
