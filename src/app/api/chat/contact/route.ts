// POST /api/chat/contact {"ticketId", "name"?, "email"?, "phone"?}
// Lets a customer leave contact details on a hand-off ticket from their own
// conversation, so staff can get back to them.
import { cookies } from "next/headers";
import { errorResponse } from "@/lib/api-errors";
import { CONVERSATION_COOKIE } from "@/lib/chat/cookie";
import { ChatError, findConversation, saveTicketContact } from "@/lib/chat/service";
import { getDb } from "@/lib/db";
import { clientIp, rateLimit } from "@/lib/security/rate-limit";
import { isSameOrigin } from "@/lib/security/same-origin";

export async function POST(request: Request) {
  try {
    if (!isSameOrigin(request)) throw new ChatError("Requests from other websites are not allowed.", 403);
    const db = getDb();
    const limited = await rateLimit(db, `chat-contact:${clientIp(request.headers)}`, 5, 60_000);
    if (!limited.ok) throw new ChatError("Too many attempts. Try again in a minute.", 429);

    const conversationId = await findConversation(db, (await cookies()).get(CONVERSATION_COOKIE)?.value);
    if (!conversationId) throw new ChatError("Unknown ticket.", 404);

    const body = (await request.json().catch(() => ({}))) as Record<string, unknown>;
    const text = (v: unknown) => (typeof v === "string" ? v.slice(0, 200) : undefined);
    await saveTicketContact(db, conversationId, {
      ticketId: text(body.ticketId) ?? "",
      name: text(body.name),
      email: text(body.email),
      phone: text(body.phone),
    });
    return Response.json({ ok: true });
  } catch (error) {
    return errorResponse(error);
  }
}
