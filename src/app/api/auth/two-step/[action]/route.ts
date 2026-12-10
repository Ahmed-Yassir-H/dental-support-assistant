// Two-step login settings for the signed-in owner:
//   POST /api/auth/two-step/setup              -> {qrDataUrl, manualKey}
//   POST /api/auth/two-step/enable  {"code"}   -> {recoveryCodes} (shown once)
//   POST /api/auth/two-step/disable {"code"}   -> 204
// Turning it on or off signs out every other browser.
import { errorResponse } from "@/lib/api-errors";
import { AuthError, confirmMfaSetup, disableMfa, startMfaSetup } from "@/lib/auth/login";
import { requireOwnerApi } from "@/lib/auth/owner-guard";
import { getDb } from "@/lib/db";

export async function POST(request: Request, ctx: RouteContext<"/api/auth/two-step/[action]">) {
  try {
    const owner = await requireOwnerApi(request);
    const { action } = await ctx.params;
    const db = getDb();
    const body = (await request.json().catch(() => ({}))) as { code?: unknown };
    const code = typeof body.code === "string" ? body.code.slice(0, 40) : "";

    switch (action) {
      case "setup":
        return Response.json(await startMfaSetup(db, owner.id));
      case "enable":
        return Response.json(await confirmMfaSetup(db, { ownerId: owner.id, code, currentToken: owner.token }));
      case "disable":
        await disableMfa(db, { ownerId: owner.id, code, currentToken: owner.token });
        return new Response(null, { status: 204 });
      default:
        throw new AuthError("Unknown action.", 404);
    }
  } catch (error) {
    return errorResponse(error);
  }
}
