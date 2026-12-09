# Dental Support Assistant

An AI customer-support assistant for a small dental clinic. It answers only
from the clinic's own documents, cites the passage it used, hands off to a
human when it isn't confident, and takes bookings.

> Work in progress. Full README with screenshots, architecture diagram and
> evaluation results comes in milestone 9.

## Stack

Next.js 16 (App Router) · TypeScript · Tailwind CSS 4 · PostgreSQL + pgvector
(Neon) · any OpenAI-compatible LLM (Groq by default) · Vercel

## Run it locally

Requires Node.js 22.

```powershell
npm install                          # also turns on the pre-commit secret check
Copy-Item .env.example .env.local    # then put your real values in .env.local
npm run check:env                    # shows what's configured (never prints values)
npm run check:env -- --ping          # sends one test request to the chat model
npm run dev                          # http://localhost:3000
```

Check `http://localhost:3000/api/health` to see each feature's status.

## Scripts

| Command | What it does |
|---|---|
| `npm run dev` | Development server |
| `npm run build` | Production build |
| `npm run lint` | ESLint |
| `npm run typecheck` | TypeScript, no output files |
| `npm test` | Unit tests (Vitest) |
| `npm run check:env` | Validates `.env.local` without printing secrets |

## Secrets

Real keys live only in `.env.local`, which git ignores. `.env.example` holds
placeholders. A pre-commit hook (`.githooks/pre-commit`) blocks commits that
contain env files or key-shaped strings.
