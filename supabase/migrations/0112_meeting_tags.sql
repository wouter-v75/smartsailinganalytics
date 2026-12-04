-- ============================================================================
-- SSA — 0112  Free tags on technical meetings.
--
-- Topics (0111) are a fixed set of six — sails, rig, boat, systems,
-- performance, other — which is right for a filter chip row and too coarse
-- for "which meetings were about the new J2", "the canting-ram issue",
-- "North Sails", "pre-Worlds". Tags are the team's own words, added from the
-- meeting page with "Add tags", and filter the Meetings list.
--
-- Free text, not a vocabulary table: the list of tags in use is read back
-- from this column for suggestions, so a tag nobody uses any more simply stops
-- being suggested. Capped at 30 per meeting and 40 characters each; the route
-- trims and de-duplicates case-insensitively before it gets here.
--
-- RLS is unchanged — the column inherits 0111's coach / TL3 / team_manager gate.
--
-- Additive and idempotent. Follows 0111.
-- ============================================================================

ALTER TABLE public.meetings
    ADD COLUMN IF NOT EXISTS tags TEXT[] NOT NULL DEFAULT '{}';

ALTER TABLE public.meetings DROP CONSTRAINT IF EXISTS meetings_tags_bounded;
ALTER TABLE public.meetings ADD CONSTRAINT meetings_tags_bounded
    CHECK (cardinality(tags) <= 30);

-- "Meetings tagged X" — the list filter.
CREATE INDEX IF NOT EXISTS meetings_tags_idx ON public.meetings USING GIN (tags);

COMMENT ON COLUMN public.meetings.tags IS
    'Free-text tags added on the meeting page (≤30, ≤40 chars each). Suggestions are the distinct tags already in use on the boat.';
