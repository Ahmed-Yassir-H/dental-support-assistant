// Manage owner accounts from your own terminal (there is no public sign-up page).
//
//   npm run owner -- --email=you@example.com --target=<database>            create
//   npm run owner -- --email=you@example.com --target=<database> --reset    new password,
//                                                 two-step OFF, every session signed out
//   npm run owner -- --email=you@example.com --target=<database> --delete   remove
//
// The password is typed into a hidden prompt (twice), so it never appears on
// screen, in your shell history or in chat. For automation only, it can come
// from the OWNER_PASSWORD environment variable instead.
//
// --target must name the database in DATABASE_URL (the script tells you the
// value). That stops you changing accounts in the wrong database by accident
// (the "Destructive script guard" pattern).
import { loadEnvConfig } from "@next/env";
import readline from "node:readline";
import { hashPassword, MIN_PASSWORD_LENGTH } from "../src/lib/auth/password";
import { getDb } from "../src/lib/db";
import { getEnv } from "../src/lib/env";

function stop(message: string): never {
  console.error(`\n${message}\n`);
  process.exit(1);
}

function askHidden(question: string): Promise<string> {
  return new Promise((resolve) => {
    const rl = readline.createInterface({ input: process.stdin, output: process.stdout, terminal: true });
    // Print the question, but not what is typed.
    const writer = rl as unknown as { _writeToOutput: (text: string) => void };
    const original = writer._writeToOutput.bind(rl);
    writer._writeToOutput = (text) => {
      if (text.includes(question)) original(text);
    };
    rl.question(question, (answer) => {
      rl.close();
      process.stdout.write("\n");
      resolve(answer);
    });
  });
}

async function readPassword() {
  if (process.env.OWNER_PASSWORD) return process.env.OWNER_PASSWORD;
  if (!process.stdin.isTTY) stop("Run this in a terminal so the password can be typed privately.");
  const first = await askHidden(`New password (at least ${MIN_PASSWORD_LENGTH} characters): `);
  const second = await askHidden("Type it again: ");
  if (first !== second) stop("The two passwords don't match. Nothing was changed.");
  return first;
}

async function main() {
  loadEnvConfig(process.cwd(), true);
  const args = process.argv.slice(2);
  const flag = (name: string) => args.find((a) => a.startsWith(`--${name}=`))?.slice(name.length + 3);
  const email = flag("email")?.trim().toLowerCase();
  if (!email || !/^[^@\s]+@[^@\s]+\.[^@\s]+$/.test(email)) stop("Give an email: --email=you@example.com");

  const url = getEnv().databaseUrl;
  if (!url) stop("DATABASE_URL is not set in .env.local.");
  const database = new URL(url).hostname.split(".")[0].replace(/-pooler$/, "");
  if (flag("target") !== database) {
    stop(`This changes owner accounts in the database "${database}".\nIf that is the right one, run again with --target=${database}`);
  }

  const db = getDb();
  const [existing] = await db.query<{ id: string }>("SELECT id FROM owners WHERE email = $1", [email]);

  if (args.includes("--delete")) {
    if (!existing) stop(`No owner ${email}.`);
    await db.query("DELETE FROM owners WHERE id = $1", [existing.id]); // sessions go with it (CASCADE)
    console.log(`\nDeleted owner ${email} and signed out all their sessions.\n`);
    return;
  }

  const reset = args.includes("--reset");
  if (existing && !reset) stop(`${email} already exists. Use --reset to set a new password.`);
  if (!existing && reset) stop(`No owner ${email} to reset.`);

  const password = await readPassword();
  if (password.length < MIN_PASSWORD_LENGTH) stop(`The password must be at least ${MIN_PASSWORD_LENGTH} characters. Nothing was changed.`);
  const hash = await hashPassword(password);

  if (reset) {
    // Also the "lost my phone" recovery: two-step goes off and every session ends.
    await db.query(
      `UPDATE owners SET password_hash = $2, mfa_enabled = false, mfa_secret_enc = NULL,
              mfa_last_step = NULL, mfa_recovery_hashes = '{}' WHERE id = $1`,
      [existing.id, hash],
    );
    await db.query("DELETE FROM sessions WHERE owner_id = $1", [existing.id]);
    console.log(`\nNew password set for ${email}. Two-step login is off and all sessions were signed out.\n`);
  } else {
    await db.query("INSERT INTO owners (email, password_hash) VALUES ($1, $2)", [email, hash]);
    console.log(`\nOwner ${email} created. Sign in at /admin/login, then turn on two-step login under Security.\n`);
  }
}

main().catch((error) => stop(error instanceof Error ? error.message : String(error)));
