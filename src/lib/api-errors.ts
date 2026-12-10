// Turns errors into safe JSON responses. Known problems get a clear message;
// anything unexpected gets a generic message, and the details (with secrets
// removed) go to the server log only.
import "server-only";
import { AdminError } from "@/lib/admin/queries";
import { AuthError } from "@/lib/auth/login";
import { AccessDenied } from "@/lib/auth/owner-guard";
import { BookingError } from "@/lib/bookings/service";
import { ChatError } from "@/lib/chat/service";
import { UploadError } from "@/lib/documents/file-type";
import { EnvError } from "@/lib/env";
import { redactSecrets } from "@/lib/redact";

export function errorResponse(error: unknown) {
  if (error instanceof AuthError) {
    const headers: Record<string, string> = error.retryAfterSeconds ? { "Retry-After": String(error.retryAfterSeconds) } : {};
    return Response.json({ error: error.message }, { status: error.status, headers });
  }
  if (
    error instanceof UploadError ||
    error instanceof AccessDenied ||
    error instanceof ChatError ||
    error instanceof BookingError ||
    error instanceof AdminError
  ) {
    return Response.json({ error: error.message }, { status: error.status });
  }
  if (error instanceof EnvError) {
    console.error(error.message);
    const details = process.env.NODE_ENV === "production" ? "" : ` (${error.problems.join("; ")})`;
    return Response.json({ error: `The server isn't fully configured yet${details}.` }, { status: 503 });
  }
  console.error(redactSecrets(error instanceof Error ? (error.stack ?? error.message) : String(error)));
  return Response.json({ error: "Something went wrong on the server." }, { status: 500 });
}
