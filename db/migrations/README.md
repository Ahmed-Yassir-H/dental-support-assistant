# Database migrations

Plain SQL files that build the database step by step. `npm run db:migrate`
applies new ones in order; `npm run db:status` shows what's applied and pending.

## Rules

1. **Name**: `0001_short_description.sql`, then `0002_…`. Four digits,
   lowercase, underscores. The number decides the order.
2. **Never edit a file after it has been applied** (to any database: your dev
   branch or production). The runner stores a fingerprint of each applied file
   and refuses to continue if one changes. To change the schema, add a new
   file, for example `0002_add_ticket_priority.sql`.
3. **No `BEGIN` / `COMMIT`** in the files. The runner wraps each file in a
   transaction, so a file either applies completely or not at all.
4. **Re-runnable where it's cheap**: `CREATE EXTENSION IF NOT EXISTS vector;`
   is fine. Tables don't need `IF NOT EXISTS`, since each file runs only once.

## Neon setup

1. Create a free project at console.neon.tech (region close to your Vercel
   region), using the default Postgres version.
2. Create a branch called `dev` and use its connection string locally. Keep
   the `main` branch for the deployed site. Neon branches are cheap copies,
   so a mistake on `dev` never touches production data.
3. Copy the **pooled** connection string (host contains `-pooler`) into
   `.env.local` as `DATABASE_URL`. Paste it into the file, not into chat.
4. Run `npm run check:env -- --ping` to confirm the connection and that
   pgvector is available.
