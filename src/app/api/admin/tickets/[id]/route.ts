// POST /api/admin/tickets/:id {"note"?}: mark a hand-off ticket as resolved.
import { errorResponse } from "@/lib/api-errors";
import { resolveTicket } from "@/lib/admin/queries";
import { requireOwnerApi } from "@/lib/auth/owner-guard";
import { getDb } from "@/lib/db";

export async function POST(request: Request, ctx: RouteContext<"/api/admin/tickets/[id]">) {
  try {
    await requireOwnerApi(request);
    const { id } = await ctx.params;
    const body = (await request.json().catch(() => ({}))) as { note?: unknown };
    await resolveTicket(getDb(), id, typeof body.note === "string" ? body.note : undefined);
    return new Response(null, { status: 204 });
  } catch (error) {
    return errorResponse(error);
  }
}
