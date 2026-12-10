-- 0002_chat_outcomes.sql: what the chat (milestone 4) needs on top of 0001.
--
-- This is how a schema changes once it's live: a NEW migration file. 0001 is
-- never edited, because databases that already ran it would never see the edit.

-- Two more ways an assistant reply can end:
--   'handoff'   - the customer asked to talk to a person (ticket created)
--   'smalltalk' - "hi", "thanks"... (no facts, no citations, not a gap in the docs)
ALTER TABLE messages DROP CONSTRAINT messages_outcome_check;
ALTER TABLE messages ADD CONSTRAINT messages_outcome_check
  CHECK (outcome IN ('answered', 'not_confident', 'handoff', 'smalltalk', 'booking', 'error'));

-- Why a ticket exists. Only 'not_confident' tickets mean "our documents don't
-- answer this", which is what the owner's unanswered-questions list is for.
ALTER TABLE tickets ADD COLUMN reason text NOT NULL DEFAULT 'not_confident'
  CHECK (reason IN ('not_confident', 'requested_human'));

CREATE OR REPLACE VIEW unanswered_questions AS
SELECT
  (array_agg(m.content ORDER BY m.created_at DESC))[1]  AS question,
  count(*)                                               AS times_asked,
  count(*) FILTER (WHERE t.status = 'open')              AS open_tickets,
  max(m.created_at)                                      AS last_asked_at
FROM tickets t
JOIN messages m ON m.id = t.message_id
WHERE t.reason = 'not_confident'
GROUP BY lower(regexp_replace(btrim(m.content), '\s+', ' ', 'g'));
