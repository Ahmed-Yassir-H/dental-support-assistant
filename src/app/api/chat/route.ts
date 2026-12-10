// The chat API.
//   POST   /api/chat  {"message": "..."}  -> the assistant's reply
//   GET    /api/chat                      -> this visitor's conversation so far
//   DELETE /api/chat                      -> start a new conversation
//
// The conversation id lives in an HttpOnly cookie (see lib/chat/cookie.ts).
import { cookies } from "next/headers";
import { errorResponse } from "@/lib/api-errors";
import { CONVERSATION_COOKIE, CONVERSATION_COOKIE_OPTIONS } from "@/lib/chat/cookie";
import { ChatError, findConversation, loadHistory, sendMessage } from "@/lib/chat/service";
import { getDb } from "@/lib/db";
import { getJsonCompleter } from "@/lib/llm/chat";
import { getEmbedder } from "@/lib/llm/embeddings";
import { clientIp, rateLimit } from "@/lib/security/rate-limit";
import { isSameOrigin } from "@/lib/security/same-origin";

const MAX_BODY_BYTES = 8 * 1024;

/** Per visitor: a burst limit and a daily limit (protects the free LLM quota too). */
const LIMITS = [
  { name: "chat-minute", limit: 8, windowMs: 60_000 },
  { name: "chat-day", limit: 100, windowMs: 24 * 60 * 60_000 },
];

export async function POST(request: Request) {
  try {
    if (!isSameOrigin(request)) throw new ChatError("Requests from other websites are not allowed.", 403);

    const db = getDb();
    const ip = clientIp(request.headers);
    for (const { name, limit, windowMs } of LIMITS) {
      const result = await rateLimit(db, `${name}:${ip}`, limit, windowMs);
      if (!result.ok) {
        return Response.json(
          { error: `You're sending messages too quickly. Try again in ${result.retryAfterSeconds} seconds.` },
          { status: 429, headers: { "Retry-After": String(result.retryAfterSeconds) } },
        );
      }
    }

    if (Number(request.headers.get("content-length")) > MAX_BODY_BYTES) {
      throw new ChatError("Message too long.", 413);
    }
    const raw = await request.text();
    if (raw.length > MAX_BODY_BYTES) throw new ChatError("Message too long.", 413);
    let message: unknown;
    try {
      message = (JSON.parse(raw) as { message?: unknown }).message;
    } catch {
      throw new ChatError('Send JSON like {"message": "..."}.', 400);
    }
    if (typeof message !== "string") throw new ChatError('Send JSON like {"message": "..."}.', 400);

    const cookieStore = await cookies();
    const result = await sendMessage(
      { conversationId: cookieStore.get(CONVERSATION_COOKIE)?.value, message },
      { db, embed: getEmbedder(), completeJson: getJsonCompleter() },
    );
    if (result.isNew) cookieStore.set(CONVERSATION_COOKIE, result.conversationId, CONVERSATION_COOKIE_OPTIONS);
    return Response.json({ reply: result.reply });
  } catch (error) {
    return errorResponse(error);
  }
}

export async function GET() {
  try {
    const db = getDb();
    const conversationId = await findConversation(db, (await cookies()).get(CONVERSATION_COOKIE)?.value);
    const messages = conversationId ? await loadHistory(db, conversationId) : [];
    return Response.json({ messages }, { headers: { "Cache-Control": "no-store" } });
  } catch (error) {
    return errorResponse(error);
  }
}

export async function DELETE(request: Request) {
  if (!isSameOrigin(request)) return errorResponse(new ChatError("Requests from other websites are not allowed.", 403));
  (await cookies()).delete(CONVERSATION_COOKIE);
  return new Response(null, { status: 204 });
}
