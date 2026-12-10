// The cookie that remembers which conversation belongs to this visitor.
// HttpOnly: page JavaScript (including any injected script) can't read it.
// SameSite=Lax: other websites can't send it along with their requests.
export const CONVERSATION_COOKIE = "conversation";

export const CONVERSATION_COOKIE_OPTIONS = {
  httpOnly: true,
  sameSite: "lax" as const,
  secure: process.env.NODE_ENV === "production",
  path: "/",
  maxAge: 60 * 60 * 24 * 30, // 30 days
};
