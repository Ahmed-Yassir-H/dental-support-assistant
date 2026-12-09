// GET /api/health: tells you whether the server is up and configured.
//
// In development it lists each feature as ready or missing, so you can check
// your .env.local from the browser. In production it says only ok or not ok,
// because which features are switched on is nobody else's business.
import { connection } from "next/server";
import { EnvError, getEnv, summarizeEnv } from "@/lib/env";

export async function GET() {
  // Without this, Next.js would run this handler once at build time and serve
  // that frozen answer forever. connection() makes it run on every request.
  await connection();

  const isProduction = process.env.NODE_ENV === "production";
  const noStore = { "Cache-Control": "no-store" };

  try {
    const env = getEnv();
    const body = isProduction ? { ok: true } : { ok: true, features: summarizeEnv(env) };
    return Response.json(body, { headers: noStore });
  } catch (error) {
    if (!(error instanceof EnvError)) throw error;
    console.error(error.message); // names the variables, never their values
    return Response.json(
      { ok: false, error: isProduction ? "Server misconfigured" : error.problems },
      { status: 500, headers: noStore },
    );
  }
}
