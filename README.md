# Dental Support Assistant

[![CI](https://github.com/Ahmed-Yassir-H/dental-support-assistant/actions/workflows/ci.yml/badge.svg)](https://github.com/Ahmed-Yassir-H/dental-support-assistant/actions/workflows/ci.yml)

An AI front desk for dental clinics in Malaysia. It answers patients **only
from the clinic's own documents**, in Bahasa Malaysia, English or Chinese. It
checks every answer against the exact passage it comes from (staff see that
passage in the dashboard; patients just get a clean reply), says "I'm not
sure" and hands the question to a person when the documents don't cover it,
and books appointments inside the chat.

**Live demo:** https://dental-support-assistant.vercel.app (a fictional clinic
in Kuala Lumpur) · **For clinic owners:** https://dental-support-assistant.vercel.app/for-clinics

![The demo clinic's page: a question in Bahasa Malaysia answered, and a question the documents don't cover handed to the team](docs/screenshots/home.png)

## What it does

**For visitors**
- Ask about hours, prices, treatments and policies, in Bahasa Malaysia,
  English or Chinese. The reply comes back in the same language.
- Questions the documents don't answer get an honest "I'm not sure", and the
  visitor can leave an email or phone number for the team.
- Book a visit in the chat. Only free times are offered, and the database
  itself refuses two bookings for the same time.

**For the clinic owner** (password login, optional two-step codes)
- Upload PDF, Word (DOCX) or text files. The assistant starts using them at once.
- Read every conversation with the exact source behind each answer (document,
  page and quote), and handle the hand-off tickets.
- See an **"Unanswered questions"** list: what customers asked that the
  documents don't cover, so the owner knows which document to write next.
- See and cancel bookings.

## Results

A 61-question evaluation (`npm run eval`) runs real questions through the full
pipeline against the four sample documents, in English, Bahasa Malaysia and
Chinese ([full report](eval/results/latest.md)):

| Measure | Result |
|---|---|
| **Overall accuracy** | **61/61 (100%)** |
| Answerable questions answered correctly, citing the right document | 41/41 |
| Questions it should decline (not in the documents, medical advice, prompt injection) | 14/14 declined |
| Made-up answers | 0 |
| Wrong "I'm not sure" on answerable questions | 0 |
| Intents (booking, move a booking, ask for a person, small talk) | 6/6 |
| Bahasa Malaysia and Chinese questions answered in the same language | 10/10 |
| Average / 95th-percentile response time | 2.8 s / 3.7 s |

Three findings from building it:
- **A similarity cut-off isn't enough to decide "I don't know".** The best
  possible cut-off on search scores alone decides answer-or-decline correctly
  only **79%** of the time, because answerable and unanswerable questions
  score almost the same (0.632 vs 0.582 on average). Checking the model's
  quotes against the documents gets **100%**.
- **The evaluation caught a real bug.** An early run scored 48/50: the model
  sometimes writes look-alike Unicode characters (a non-breaking hyphen, a
  narrow space), so a correct quote failed the "is this quote really in the
  document?" check. Text is now normalized before comparing, and a test covers it.
- **Answering in the patient's language needs saying explicitly.** With
  English documents, the model once answered a Bahasa Malaysia question in
  English. The prompt now says plainly that the answer follows the patient's
  language, not the documents', and the evaluation checks every non-English reply.

The full run hit Groq's free-tier limit of 200,000 tokens a day near the end,
so the 14 affected questions were re-tested the next day and merged into the
report (`npm run eval -- --only=... --merge`; the report lists them). The
questions were written by the same person who wrote the documents and each
was run once, so treat these numbers as a regression check, not a benchmark.

## How it works

### The system

```mermaid
flowchart LR
  visitor(["Visitor"])
  owner(["Clinic owner"])
  subgraph vercel["Vercel, London"]
    pages["Next.js pages<br/>chat and dashboard"]
    api["API routes<br/>chat, bookings, documents, login"]
  end
  db[("Neon Postgres + pgvector<br/>passages and their vectors<br/>conversations, tickets, bookings<br/>owner sessions, rate limits")]
  groq["Groq<br/>chat model<br/>gpt-oss-120b"]
  gemini["Google Gemini<br/>embeddings"]
  turnstile["Cloudflare Turnstile<br/>bot check, optional"]
  visitor --> pages
  owner --> pages
  pages --> api
  api --> db
  api --> groq
  api --> gemini
  api -.-> turnstile
```

One database does everything: Postgres holds the passages with their vectors
(pgvector) and a full-text index, plus conversations, bookings, logins and rate
limits. There is no separate vector database or cache to keep in sync.

### Answering a question

```mermaid
sequenceDiagram
  autonumber
  actor V as Visitor
  participant API as Chat API
  participant DB as Postgres
  participant E as Gemini embeddings
  participant L as Groq chat model
  V->>API: Do you see children?
  API->>DB: rate limit check per visitor
  API->>E: turn the question into a vector
  API->>DB: vector search + keyword search
  DB-->>API: best 5 passages, merged by rank
  API->>L: question + passages, reply as JSON
  L-->>API: intent, answer, quotes
  API->>API: check the JSON shape, then check each quote is really in its passage
  alt every quote is found
    API->>DB: save the answer and its sources
    API-->>V: the answer (its sources stay in the dashboard)
  else no grounded answer, even after one retry
    API->>DB: save it and open a hand-off ticket
    API-->>V: I'm not sure + contact form
  end
```

- **Hybrid search.** Vector search finds passages with the same meaning
  ("youngest age you treat" finds "from their first birthday"). Keyword search
  finds exact terms such as prices and names. The two ranked lists are merged
  with Reciprocal Rank Fusion, which needs no tuning between the two kinds of score.
- **Structured replies.** The model must reply in JSON: the intent (question,
  booking, talk to a person, small talk), whether the documents answer it, the
  answer, and the exact quotes it relied on. The JSON is checked with zod
  before anything is used.
- **Grounding check.** Each quote must appear in the passage it claims to come
  from. If one doesn't, the model gets one retry with the reason. After that,
  the visitor gets "I'm not sure" and the owner gets a ticket, rather than an
  answer nobody can verify.
- **Sources are for staff.** The checked quotes are saved with each answer and
  shown in the dashboard. They're never sent to the patient's browser: patients
  get a clean reply, not file names and quotes.
- **Three languages.** The model answers in the patient's language, while its
  quotes stay word for word in the document's language, so the grounding check
  still works. The fixed replies ("I'm not sure…", "Choose a time below") come
  in Bahasa Malaysia, English and Chinese, and the evaluation checks that each
  reply is in the language of the question.
- **Any OpenAI-compatible provider.** The provider, base URL, model and key all
  come from environment variables, so switching from Groq to OpenAI, Gemini or
  Claude is a configuration change. Backup models are tried if the main one fails.

### Uploading a document

```mermaid
flowchart LR
  up["Owner uploads a file"] --> type{"Real file type?<br/>file signature check,<br/>not just the extension"}
  type -- no --> bad["Refused"]
  type -- yes --> dup{"Same file<br/>already uploaded?"}
  dup -- yes --> skip["Refused as a duplicate"]
  dup -- no --> text["Extract the text<br/>PDF, DOCX or TXT"]
  text --> chunk["Split into passages<br/>about 1,000 characters,<br/>150 characters of overlap"]
  chunk --> vec["One vector<br/>per passage"]
  vec --> store[("Postgres")]
```

A file renamed from `.exe` to `.pdf` is refused, because the first bytes of the
file must match its type and the text extractor must succeed too. Word files
are ZIP archives, so they are unpacked under size limits to stop "zip bombs".
Passages never cross a PDF page, so a citation can name its page.

## Screenshots

**Owner dashboard:** what needs attention, at a glance.

![Dashboard overview with open tickets, upcoming bookings, unanswered questions and the answer rate](docs/screenshots/dashboard-overview.png)

**Every answer keeps its sources.** The owner sees exactly which passage each reply was based on.

![A conversation in the dashboard, each answer labelled with its source passage](docs/screenshots/dashboard-conversation.png)

**Unanswered questions** show the owner which document to write next.

![The unanswered questions list](docs/screenshots/dashboard-unanswered.png)

<details>
<summary>More screenshots: booking, documents, tickets, bookings</summary>

**Booking in the chat.** Only free times are offered: an existing 11:00
scaling appointment removes the 10:30, 11:00 and 11:30 slots on Sat 12 Dec.

![The booking form inside the chat](docs/screenshots/booking.png)

![Documents page with the upload form](docs/screenshots/dashboard-documents.png)

![Hand-off tickets with contact details](docs/screenshots/dashboard-tickets.png)

![Upcoming bookings](docs/screenshots/dashboard-bookings.png)

</details>

## Security

- **Owner login:** passwords hashed with scrypt (OWASP settings). Sessions are
  random tokens in an HttpOnly, SameSite cookie, and the database stores only a
  SHA-256 hash of each token. Repeated wrong passwords lock login for longer
  and longer (30 seconds, doubling, up to 15 minutes).
- **Two-step login (TOTP):** works with any authenticator app. Secrets are
  encrypted with AES-256-GCM, a code can't be used twice, and the one-time
  recovery codes are stored hashed.
- **Rate limits** on chat, the contact form, bookings, login attempts and
  two-step codes, kept in Postgres so they hold across serverless instances.
  IP addresses are stored only as keyed hashes (HMAC).
- **Bot protection:** Cloudflare Turnstile on the first chat message and on
  bookings (optional; off without keys).
- **Cross-site requests:** state-changing API calls must come from the site's
  own origin.
- **Uploads:** file signatures checked, size limits, zip-bomb limits, strict
  text decoding.
- **Prompt injection:** documents and questions are treated as data. The
  evaluation includes injection attempts, which are declined.
- **Secrets:** keys live only in `.env.local` (git-ignored) and in Vercel's
  encrypted settings. A pre-commit hook blocks key-shaped strings, and CI scans
  the whole git history with gitleaks.
- **Headers:** `nosniff`, `X-Frame-Options: DENY`, a strict referrer policy and
  a permissions policy on every page.

## Tech stack

| Part | Choice |
|---|---|
| App | Next.js 16 (App Router, Cache Components), React 19, TypeScript |
| Styling | Tailwind CSS 4, light and dark mode |
| Database | PostgreSQL 18 on Neon, pgvector (HNSW index), full-text search, plain SQL migrations |
| Chat model | Groq `openai/gpt-oss-120b` via the OpenAI SDK, `gpt-oss-20b` as backup |
| Embeddings | Gemini `gemini-embedding-001`, cut to 768 dimensions |
| Document parsing | unpdf (PDF), fflate (DOCX) |
| Validation | zod |
| Tests | Vitest, with PGlite (Postgres + pgvector in memory) for database tests |
| CI / hosting | GitHub Actions, Vercel |

## Run it locally

You need Node.js 22 and three free accounts: [Neon](https://neon.com)
(database), [Groq](https://console.groq.com) (chat model) and
[Google AI Studio](https://aistudio.google.com) (embeddings).

```powershell
git clone https://github.com/Ahmed-Yassir-H/dental-support-assistant.git
cd dental-support-assistant
npm install                          # also turns on the pre-commit secret check
Copy-Item .env.example .env.local
```

Fill in `.env.local`:
- `DATABASE_URL`: your Neon pooled connection string.
- `GROQ_API_KEY` and `GEMINI_API_KEY`.
- `AUTH_SECRET` and `MFA_ENCRYPTION_KEY`: two different random values. Generate
  each with `node -e "console.log(require('crypto').randomBytes(32).toString('base64url'))"`.

Then:

```powershell
npm run check:env                                   # shows what's set, never the values
npm run db:migrate                                  # creates the tables
npm run sample-docs:load -- --target=<database>     # uploads the 4 sample documents
npm run owner -- --email=you@example.com --target=<database>   # creates your owner login
npm run dev                                         # http://localhost:3000
```

Scripts that change data ask for `--target=<database>` and print the right
value (the database host's first part, such as `ep-cool-name-123456`) if it's
missing, so they can't hit the wrong database by accident. The owner dashboard
is at `/admin`.

## Scripts

| Command | What it does |
|---|---|
| `npm run dev` | Development server |
| `npm run build` / `npm start` | Production build / run it |
| `npm run lint` · `npm run typecheck` | ESLint · TypeScript |
| `npm test` | All tests (no API keys or database needed) |
| `npm run check:env` | Validates `.env.local` without printing secrets (`-- --ping` sends one test request) |
| `npm run db:migrate` · `npm run db:status` | Apply / list SQL migrations |
| `npm run owner` | Create, reset or delete an owner login |
| `npm run sample-docs` · `npm run sample-docs:load` | Rebuild the sample documents · upload them |
| `npm run chat:try -- "question"` | Ask the assistant from the terminal |
| `npm run eval` | Run the 61-question evaluation and write `eval/results/` (`-- --only=id1,id2 --merge` re-tests a few) |

## Tests and CI

`npm test` runs 157 tests in 20 files: environment checks, file-type detection,
text extraction, chunking, search, the grounding check, the chat flow, bookings
and time zones (including daylight-saving changes), reply languages, rate limits, login and
two-step codes, the dashboard queries, and the evaluation scoring. Database
tests run against PGlite, a real Postgres with pgvector compiled to
WebAssembly, so they need no server and no keys.

GitHub Actions runs lint, type check, tests and a production build on every
push, with no secrets available, plus a gitleaks scan of the full history.
Every push to `main` deploys to Vercel.

## Project structure

```
src/
  app/            pages (chat, /admin dashboard) and API routes
  components/     chat window, booking form, dashboard UI
  lib/
    rag/          search, prompt, grounding check
    llm/          chat model and embeddings clients
    documents/    file-type check, text extraction, chunking, upload
    chat/         the chat flow and tickets
    bookings/     free times and booking rules
    auth/         passwords, sessions, two-step codes
    security/     rate limits, same-origin check, Turnstile
db/migrations/    plain SQL, applied in order
eval/             the 61 questions, scoring, results
scripts/          migrations, owner accounts, sample documents
tests/            Vitest tests
```

## Limitations and next steps

- Opening hours and the list of services are set in code
  (`src/lib/clinic.ts`), not editable from the dashboard yet.
- Visitors can't move or cancel a booking themselves: the assistant opens a
  ticket for the team instead.
- No Content Security Policy yet (the other security headers are set).
- The evaluation is small and run once. Next: harder and multi-turn questions,
  and repeated runs to measure how much results vary.
- The interface (buttons and forms) is in English; the assistant's replies
  follow the patient's language.
- Bookings follow the weekly opening hours and don't know about public
  holidays yet.
- Not in WhatsApp yet, which is where many Malaysian patients message clinics.
- The free Groq tier allows about 1,000 requests a day: plenty for a demo, not
  for a paying clinic.
