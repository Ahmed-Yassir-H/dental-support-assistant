// DELETE /api/documents/:id: removes a document and all its chunks, so the
// assistant immediately stops using it.
import { errorResponse } from "@/lib/api-errors";
import { requireOwnerApi } from "@/lib/auth/owner-guard";
import { getDb } from "@/lib/db";
import { deleteDocument } from "@/lib/documents/ingest";

export async function DELETE(request: Request, ctx: RouteContext<"/api/documents/[id]">) {
  try {
    await requireOwnerApi(request);
    const { id } = await ctx.params;
    await deleteDocument(getDb(), id);
    return new Response(null, { status: 204 });
  } catch (error) {
    return errorResponse(error);
  }
}
