// POST /api/admin/bookings/:id: cancel an upcoming booking (the time becomes free).
import { errorResponse } from "@/lib/api-errors";
import { cancelBooking } from "@/lib/admin/queries";
import { requireOwnerApi } from "@/lib/auth/owner-guard";
import { getDb } from "@/lib/db";

export async function POST(request: Request, ctx: RouteContext<"/api/admin/bookings/[id]">) {
  try {
    await requireOwnerApi(request);
    const { id } = await ctx.params;
    await cancelBooking(getDb(), id);
    return new Response(null, { status: 204 });
  } catch (error) {
    return errorResponse(error);
  }
}
