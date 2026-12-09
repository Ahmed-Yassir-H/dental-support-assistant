-- 0001_init.sql: the first version of the database.
--
-- Conventions used throughout:
-- * uuid ids for rows whose id leaves the server (in a URL or a cookie), so
--   nobody can guess the next one. Plain auto-numbers for internal rows.
-- * timestamptz for every time: it stores an exact moment, so time zones and
--   daylight saving can't shift appointments.
-- * Rules live in the database (CHECK, UNIQUE, foreign keys, EXCLUDE), not
--   only in app code, so a bug in the app can't store impossible data.
-- * Status values use CHECK lists rather than ENUM types: easier to change in
--   a later migration.

CREATE EXTENSION IF NOT EXISTS vector;

-- ─── Knowledge base ────────────────────────────────────────────────────────

-- One row per uploaded file. We keep the extracted text (in chunks below),
-- never the file itself, so we never serve an uploaded file back to anyone.
CREATE TABLE documents (
  id            uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  filename      text NOT NULL CHECK (length(filename) BETWEEN 1 AND 255),
  file_type     text NOT NULL CHECK (file_type IN ('pdf', 'docx', 'txt')),
  size_bytes    integer NOT NULL CHECK (size_bytes > 0),
  -- SHA-256 of the file's bytes: the same file can't be uploaded twice.
  content_hash  text NOT NULL UNIQUE CHECK (content_hash ~ '^[0-9a-f]{64}$'),
  status        text NOT NULL DEFAULT 'processing'
                CHECK (status IN ('processing', 'ready', 'failed')),
  error         text,
  uploaded_at   timestamptz NOT NULL DEFAULT now(),
  -- An error message exists exactly when processing failed.
  CHECK ((status = 'failed') = (error IS NOT NULL))
);

-- Documents are split into short passages ("chunks"). Each chunk has its
-- embedding: 768 numbers that describe its meaning, used for search.
CREATE TABLE document_chunks (
  id           bigint GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
  -- Deleting a document deletes its chunks, so the assistant stops using it.
  document_id  uuid NOT NULL REFERENCES documents (id) ON DELETE CASCADE,
  chunk_index  integer NOT NULL CHECK (chunk_index >= 0),
  content      text NOT NULL CHECK (length(content) > 0),
  page         integer CHECK (page > 0), -- PDF page number, shown in citations
  embedding    vector(768) NOT NULL,
  -- Keyword index of the same text. Embeddings find meaning ("teeth
  -- whitening" ~ "bleaching"); keywords find exact names like "Invisalign".
  search_text  tsvector GENERATED ALWAYS AS (to_tsvector('english', content)) STORED,
  UNIQUE (document_id, chunk_index)
);

-- HNSW: an index that finds the closest embeddings without comparing the
-- question against every chunk. Cosine distance is the usual measure for text.
CREATE INDEX document_chunks_embedding_idx
  ON document_chunks USING hnsw (embedding vector_cosine_ops);
CREATE INDEX document_chunks_search_text_idx
  ON document_chunks USING gin (search_text);

-- ─── Chat ──────────────────────────────────────────────────────────────────

-- Customers are anonymous. The id lives in an HttpOnly cookie and is random
-- (122 random bits), so one customer can't open another's conversation.
CREATE TABLE conversations (
  id               uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  started_at       timestamptz NOT NULL DEFAULT now(),
  last_message_at  timestamptz NOT NULL DEFAULT now()
);
CREATE INDEX conversations_last_message_idx ON conversations (last_message_at DESC);

CREATE TABLE messages (
  id               bigint GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
  conversation_id  uuid NOT NULL REFERENCES conversations (id) ON DELETE CASCADE,
  role             text NOT NULL CHECK (role IN ('customer', 'assistant')),
  content          text NOT NULL CHECK (length(content) BETWEEN 1 AND 8000),
  -- How an assistant reply went. 'not_confident' means it said "I don't
  -- know" and a ticket was opened.
  outcome          text CHECK (outcome IN ('answered', 'not_confident', 'booking', 'error')),
  -- Best search score for the question. Lets us tune the "confident enough"
  -- threshold from real data in milestone 7.
  top_similarity   real CHECK (top_similarity BETWEEN -1 AND 1),
  created_at       timestamptz NOT NULL DEFAULT now(),
  -- Assistant replies always have an outcome; customer messages never do.
  CHECK ((role = 'assistant') = (outcome IS NOT NULL))
);
-- "All messages of this conversation, in order" is the most common query.
CREATE INDEX messages_conversation_idx ON messages (conversation_id, created_at);

-- Which passages an answer quoted. The document name and quote are copied
-- here on purpose: if the owner later deletes the document, old
-- conversations still show exactly what the assistant relied on.
CREATE TABLE message_citations (
  message_id     bigint NOT NULL REFERENCES messages (id) ON DELETE CASCADE,
  position       smallint NOT NULL CHECK (position > 0), -- the [1], [2] in the answer
  chunk_id       bigint REFERENCES document_chunks (id) ON DELETE SET NULL,
  document_name  text NOT NULL,
  quote          text NOT NULL CHECK (length(quote) > 0),
  PRIMARY KEY (message_id, position)
);
-- Postgres doesn't index foreign keys by itself. Without this, deleting a
-- document would scan every citation to find the ones to update.
CREATE INDEX message_citations_chunk_idx ON message_citations (chunk_id);

-- ─── Hand-off to a human ───────────────────────────────────────────────────

-- A ticket points at the customer's question (a message), instead of copying
-- its text, so the question is stored once.
CREATE TABLE tickets (
  id             uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  message_id     bigint NOT NULL UNIQUE REFERENCES messages (id) ON DELETE CASCADE,
  contact_name   text CHECK (length(contact_name) <= 100),
  contact_email  text CHECK (contact_email ~ '^[^@\s]+@[^@\s]+\.[^@\s]+$'),
  contact_phone  text CHECK (contact_phone ~ '^\+?[0-9 ()-]{6,20}$'),
  status         text NOT NULL DEFAULT 'open' CHECK (status IN ('open', 'resolved')),
  owner_note     text CHECK (length(owner_note) <= 2000),
  created_at     timestamptz NOT NULL DEFAULT now(),
  resolved_at    timestamptz,
  -- "Resolved" and "has a resolved time" always go together.
  CHECK ((status = 'resolved') = (resolved_at IS NOT NULL)),
  CHECK (resolved_at IS NULL OR resolved_at >= created_at)
);
-- Partial index: only open tickets, which is what the dashboard lists first.
CREATE INDEX tickets_open_idx ON tickets (created_at) WHERE status = 'open';

-- The dashboard's "unanswered questions" list. A view is a saved query, not a
-- table: it is built from tickets and messages each time, so it can never
-- disagree with them. Same question asked several ways? Grouped by its
-- lowercased, whitespace-trimmed text.
CREATE VIEW unanswered_questions AS
SELECT
  (array_agg(m.content ORDER BY m.created_at DESC))[1]  AS question,
  count(*)                                               AS times_asked,
  count(*) FILTER (WHERE t.status = 'open')              AS open_tickets,
  max(m.created_at)                                      AS last_asked_at
FROM tickets t
JOIN messages m ON m.id = t.message_id
GROUP BY lower(regexp_replace(btrim(m.content), '\s+', ' ', 'g'));

-- ─── Bookings ──────────────────────────────────────────────────────────────

CREATE TABLE bookings (
  id               uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  -- Keep the booking even if the chat is deleted.
  conversation_id  uuid REFERENCES conversations (id) ON DELETE SET NULL,
  customer_name    text NOT NULL CHECK (length(customer_name) BETWEEN 1 AND 100),
  customer_email   text CHECK (customer_email ~ '^[^@\s]+@[^@\s]+\.[^@\s]+$'),
  customer_phone   text CHECK (customer_phone ~ '^\+?[0-9 ()-]{6,20}$'),
  -- A service from the clinic's list (check-up, cleaning...). Kept short on
  -- purpose: we don't want medical details stored here.
  service          text NOT NULL CHECK (length(service) BETWEEN 1 AND 60),
  starts_at        timestamptz NOT NULL,
  ends_at          timestamptz NOT NULL,
  status           text NOT NULL DEFAULT 'confirmed' CHECK (status IN ('confirmed', 'cancelled')),
  created_at       timestamptz NOT NULL DEFAULT now(),
  cancelled_at     timestamptz,
  CHECK (ends_at > starts_at),
  CHECK (customer_email IS NOT NULL OR customer_phone IS NOT NULL),
  CHECK ((status = 'cancelled') = (cancelled_at IS NOT NULL)),
  -- No double booking, enforced by the database: two confirmed bookings may
  -- not have overlapping time ranges. Ranges are [start, end), so 9:00-9:30
  -- and 9:30-10:00 don't clash. Cancelled bookings free their slot.
  -- (One chair for now. With several dentists we'd add "dentist_id WITH =".)
  CONSTRAINT bookings_no_overlap
    EXCLUDE USING gist (tstzrange(starts_at, ends_at) WITH &&) WHERE (status = 'confirmed')
);
CREATE INDEX bookings_starts_at_idx ON bookings (starts_at);

-- ─── Owner login ───────────────────────────────────────────────────────────

CREATE TABLE owners (
  id                   uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  -- Stored lowercase, so Owner@x.com and owner@x.com can't be two accounts.
  email                text NOT NULL UNIQUE CHECK (email = lower(email) AND email LIKE '%_@_%'),
  password_hash        text NOT NULL,
  -- Two-step login (see the "TOTP two-step login" pattern). The secret is
  -- AES-256-GCM encrypted with MFA_ENCRYPTION_KEY, so a database leak alone
  -- can't generate codes.
  mfa_enabled          boolean NOT NULL DEFAULT false,
  mfa_secret_enc       text,
  mfa_last_step        bigint, -- last code's time step: each code works once
  mfa_recovery_hashes  text[] NOT NULL DEFAULT '{}', -- hashed one-time recovery codes
  created_at           timestamptz NOT NULL DEFAULT now(),
  CHECK (NOT mfa_enabled OR mfa_secret_enc IS NOT NULL)
);

-- A login session. The browser cookie holds a random token; we store only its
-- SHA-256 hash, so someone who reads the database still can't log in.
CREATE TABLE sessions (
  token_hash    text PRIMARY KEY CHECK (token_hash ~ '^[0-9a-f]{64}$'),
  owner_id      uuid NOT NULL REFERENCES owners (id) ON DELETE CASCADE,
  -- true = password was right, still waiting for the 6-digit code.
  awaiting_mfa  boolean NOT NULL DEFAULT false,
  created_at    timestamptz NOT NULL DEFAULT now(),
  expires_at    timestamptz NOT NULL,
  CHECK (expires_at > created_at)
);
CREATE INDEX sessions_owner_idx ON sessions (owner_id);
CREATE INDEX sessions_expires_idx ON sessions (expires_at);

-- ─── Rate limiting ─────────────────────────────────────────────────────────

-- Request counters shared by every server instance (see the "Durable rate
-- limit" pattern). Keys are HMAC hashes like "chat-ip:3f9a...", never a raw
-- IP address or email.
CREATE TABLE rate_limits (
  key         text PRIMARY KEY,
  hits        integer NOT NULL CHECK (hits >= 0),
  reset_at    timestamptz NOT NULL,
  updated_at  timestamptz NOT NULL DEFAULT now()
);
CREATE INDEX rate_limits_reset_idx ON rate_limits (reset_at);
