// Decides who may use the owner-only parts of the app (uploading documents,
// and later the dashboard).
//
// TEMPORARY until milestone 6 adds owner login: owner pages and APIs work only
// while developing on your own machine (`npm run dev`), and are switched off
// on the live site. Failing closed like this means a deploy before login
// exists can't accidentally let strangers change the assistant's knowledge.
import "server-only";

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

/**
 * Checks an incoming owner API request.
 * The Origin check stops cross-site request forgery: another website can make
 * your browser send a request here, but the browser labels it with that
 * site's origin, which won't match ours.
 */
export function assertOwnerRequest(request: Request) {
  const origin = request.headers.get("origin");
  const host = request.headers.get("host");
  if (origin && host && new URL(origin).host !== host) {
    throw new AccessDenied("Requests from other websites are not allowed.", 403);
  }
  if (!ownerAreaEnabled()) {
    throw new AccessDenied("The owner area is switched off until owner login is added.", 401);
  }
}
