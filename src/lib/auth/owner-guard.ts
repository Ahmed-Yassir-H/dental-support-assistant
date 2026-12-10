// Decides who may use the owner-only parts of the app (uploading documents,
// and later the dashboard).
//
// TEMPORARY until milestone 6 adds owner login: owner pages and APIs work only
// while developing on your own machine (`npm run dev`), and are switched off
// on the live site. Failing closed like this means a deploy before login
// exists can't accidentally let strangers change the assistant's knowledge.
import "server-only";
import { isSameOrigin } from "@/lib/security/same-origin";

export class AccessDenied extends Error {
  constructor(
    message: string,
    readonly status: 401 | 403,
  ) {
    super(message);
    this.name = "AccessDenied";
  }
}

export const ownerAreaEnabled = () => process.env.NODE_ENV !== "production";

/** Checks an incoming owner API request: same site, and owner area switched on. */
export function assertOwnerRequest(request: Request) {
  if (!isSameOrigin(request)) {
    throw new AccessDenied("Requests from other websites are not allowed.", 403);
  }
  if (!ownerAreaEnabled()) {
    throw new AccessDenied("The owner area is switched off until owner login is added.", 401);
  }
}
