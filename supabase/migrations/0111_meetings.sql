-- ============================================================================
-- SSA — 0111  Technical meetings: notes, transcript and tracked actions.
--
-- The team asked for somewhere to keep the notes of its TECHNICAL meetings —
-- sails, rig, boat and systems, performance — held during a regatta or between
-- regattas. Campaign → Day already has Speed-team and Debrief cards, but those
-- live on `debriefs`, which is UNIQUE (session_id): one of each per SAILING DAY.
-- A meeting with the sailmaker in the office in February has no sailing day to
-- hang off, and a regatta day with a rig meeting AND a sails meeting has room
-- for neither. So a meeting is its own row, keyed by the date it was held.
--
-- WHO READS IT. Technical meetings carry design and sail decisions that are
-- commercially sensitive, so — Wouter, 4 Dec 2026 — read AND write are the
-- campaign-edit tier only: coach, tl3, team_manager (and site admin). A tl1,
-- owner, consultant or guest sees nothing, not even that a meeting happened.
-- Note has_team_role's ladder: tl3 passes tl1/tl2 gates and owner passes tl1
-- gates; neither ladder reaches UP into this set, so naming exactly these three
-- roles is exactly "TL3 and above". The boat check stops a coach whose
-- membership is scoped to one boat reading the other boat's meetings.
--
-- AUDIO IS NOT STORED. The recording is compressed and chunked in the browser,
-- transcribed, summarised, and then dropped — it never lands in Bunny Storage
-- and no column here points at one. What is kept is the TEXT: the summary
-- sections and the raw transcript (searchable, and the thing to check a
-- surprising line of the summary against).
--
-- LINKS TO THE BOAT. `sail_ids` and `rig_tune_ids` are arrays of ids rather
-- than join tables, for the same reason as 0106's sail chart: a retired or
-- deleted sail must not silently unlink history. The UI shows a dangling id as
-- "no longer in the inventory".
--
-- `event` is free text matching sessions.event (0028): the shape of a regatta
-- is emergent from that column, there is no events table to reference. NULL
-- means "between regattas".
--
-- Additive and idempotent. Follows 0110.
-- ============================================================================

CREATE TABLE IF NOT EXISTS public.meetings (
    id                 UUID PRIMARY KEY DEFAULT gen_random_uuid(),
    team_id            UUID NOT NULL REFERENCES public.teams(id) ON DELETE CASCADE,
    boat_id            UUID NOT NULL REFERENCES public.boats(id) ON DELETE CASCADE,

    -- The calendar day it was held and the venue-local start, in minutes after
    -- midnight. Deliberately NOT a timestamptz: every clock in this app is
    -- venue-local wall time, and a TIMESTAMPTZ here would invite the same
    -- read-it-as-UTC shift that CLAUDE.md lists as a day-long trap.
    held_on            DATE NOT NULL,
    start_min          INT CHECK (start_min IS NULL OR start_min BETWEEN 0 AND 1439),

    title              TEXT NOT NULL CHECK (char_length(title) BETWEEN 1 AND 140),
    topics             TEXT[] NOT NULL DEFAULT '{}',
    event              TEXT CHECK (event IS NULL OR char_length(event) <= 80),
    location           TEXT CHECK (location IS NULL OR char_length(location) <= 80),
    -- Names, not user ids: the sailmaker, the designer and the spar builder are
    -- in these meetings and are not SSA users.
    attendees          TEXT[] NOT NULL DEFAULT '{}',

    discussion         TEXT,
    decisions          TEXT,
    open_questions     TEXT,

    transcript         TEXT,
    -- { durationSec, parts, gap, source: 'live'|'upload', processed_at }
    transcript_meta    JSONB NOT NULL DEFAULT '{}'::jsonb,

    -- Same shape as debriefs.documents: [{key, thumb_key, name, bytes, content_type, uploaded_at, uploaded_by}]
    documents          JSONB NOT NULL DEFAULT '[]'::jsonb,

    sail_ids           UUID[] NOT NULL DEFAULT '{}',
    rig_tune_ids       UUID[] NOT NULL DEFAULT '{}',

    created_by_user_id UUID REFERENCES public.users(id) ON DELETE SET NULL,
    created_at         TIMESTAMPTZ NOT NULL DEFAULT now(),
    updated_at         TIMESTAMPTZ NOT NULL DEFAULT now()
);

ALTER TABLE public.meetings DROP CONSTRAINT IF EXISTS meetings_topics_known;
ALTER TABLE public.meetings ADD CONSTRAINT meetings_topics_known
    CHECK (topics <@ ARRAY['sails', 'rig', 'boat', 'systems', 'performance', 'other']::TEXT[]);

ALTER TABLE public.meetings DROP CONSTRAINT IF EXISTS meetings_documents_shape;
ALTER TABLE public.meetings ADD CONSTRAINT meetings_documents_shape
    CHECK (jsonb_typeof(documents) = 'array');

-- Full-text search over everything a person might remember a meeting by. A
-- generated column so it can never go stale against the text it indexes.
ALTER TABLE public.meetings ADD COLUMN IF NOT EXISTS search tsvector
    GENERATED ALWAYS AS (
        setweight(to_tsvector('english'::regconfig, coalesce(title, '')), 'A') ||
        setweight(to_tsvector('english'::regconfig,
            coalesce(decisions, '') || ' ' || coalesce(open_questions, '') || ' ' ||
            coalesce(discussion, '') || ' ' || coalesce(event, '')), 'B') ||
        setweight(to_tsvector('english'::regconfig, coalesce(transcript, '')), 'D')
    ) STORED;

CREATE INDEX IF NOT EXISTS meetings_boat_date_idx ON public.meetings (team_id, boat_id, held_on DESC);
CREATE INDEX IF NOT EXISTS meetings_search_idx    ON public.meetings USING GIN (search);
CREATE INDEX IF NOT EXISTS meetings_sails_idx     ON public.meetings USING GIN (sail_ids);

COMMENT ON TABLE public.meetings IS
    'Technical meeting notes (sails/rig/boat/performance), during or between regattas. '
    'Coach/TL3/team_manager only. Audio is never stored — transcript text only.';

DROP TRIGGER IF EXISTS meetings_touch ON public.meetings;
CREATE TRIGGER meetings_touch BEFORE UPDATE ON public.meetings
    FOR EACH ROW EXECUTE FUNCTION public.touch_updated_at();

-- ── Actions ─────────────────────────────────────────────────────────────────
-- Tracked: an owner, an optional due date, open or done. Owner is a NAME for
-- the same reason attendees are — "North Sails" or "the spar builder" can owe
-- the team a job.
CREATE TABLE IF NOT EXISTS public.meeting_actions (
    id                 UUID PRIMARY KEY DEFAULT gen_random_uuid(),
    meeting_id         UUID NOT NULL REFERENCES public.meetings(id) ON DELETE CASCADE,
    team_id            UUID NOT NULL REFERENCES public.teams(id) ON DELETE CASCADE,  -- denorm for RLS
    boat_id            UUID NOT NULL REFERENCES public.boats(id) ON DELETE CASCADE,  -- denorm for RLS

    body               TEXT NOT NULL CHECK (char_length(body) BETWEEN 1 AND 600),
    owner              TEXT CHECK (owner IS NULL OR char_length(owner) <= 80),
    due_on             DATE,
    status             TEXT NOT NULL DEFAULT 'open' CHECK (status IN ('open', 'done')),
    done_at            TIMESTAMPTZ,
    sort               INT NOT NULL DEFAULT 0,

    created_by_user_id UUID REFERENCES public.users(id) ON DELETE SET NULL,
    created_at         TIMESTAMPTZ NOT NULL DEFAULT now(),
    updated_at         TIMESTAMPTZ NOT NULL DEFAULT now()
);

CREATE INDEX IF NOT EXISTS meeting_actions_meeting_idx ON public.meeting_actions (meeting_id, sort);
-- "Open actions across every meeting", which is the list the team works from.
CREATE INDEX IF NOT EXISTS meeting_actions_open_idx
    ON public.meeting_actions (team_id, boat_id, due_on) WHERE status = 'open';

DROP TRIGGER IF EXISTS meeting_actions_touch ON public.meeting_actions;
CREATE TRIGGER meeting_actions_touch BEFORE UPDATE ON public.meeting_actions
    FOR EACH ROW EXECUTE FUNCTION public.touch_updated_at();

-- An action's team/boat must be its meeting's. Without this a row could be
-- planted under someone else's meeting with your own team id and pass RLS.
CREATE OR REPLACE FUNCTION public.meeting_actions_match_meeting()
RETURNS TRIGGER AS $$
DECLARE
    m RECORD;
BEGIN
    SELECT team_id, boat_id INTO m FROM public.meetings WHERE id = NEW.meeting_id;
    IF NOT FOUND THEN
        RAISE EXCEPTION 'meeting % not found', NEW.meeting_id;
    END IF;
    NEW.team_id := m.team_id;
    NEW.boat_id := m.boat_id;
    -- done_at follows status, so it cannot be forgotten or forged by the app.
    IF NEW.status = 'done' AND (TG_OP = 'INSERT' OR OLD.status IS DISTINCT FROM 'done') THEN
        NEW.done_at := now();
    ELSIF NEW.status = 'open' THEN
        NEW.done_at := NULL;
    END IF;
    RETURN NEW;
END;
$$ LANGUAGE plpgsql SECURITY DEFINER SET search_path = public;

DROP TRIGGER IF EXISTS meeting_actions_match ON public.meeting_actions;
CREATE TRIGGER meeting_actions_match BEFORE INSERT OR UPDATE ON public.meeting_actions
    FOR EACH ROW EXECUTE FUNCTION public.meeting_actions_match_meeting();

-- ── RLS ─────────────────────────────────────────────────────────────────────
ALTER TABLE public.meetings        ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.meeting_actions ENABLE ROW LEVEL SECURITY;

-- One predicate for everything, on both tables: see the header.
DO $$
DECLARE
    t   TEXT;
    gate TEXT := '(public.is_admin() OR (public.has_team_role(team_id, ARRAY[''coach'', ''tl3'', ''team_manager'']) AND public.has_boat_access(team_id, boat_id)))';
BEGIN
    FOREACH t IN ARRAY ARRAY['meetings', 'meeting_actions'] LOOP
        EXECUTE format('DROP POLICY IF EXISTS %I ON public.%I', t || '_select', t);
        EXECUTE format('DROP POLICY IF EXISTS %I ON public.%I', t || '_insert', t);
        EXECUTE format('DROP POLICY IF EXISTS %I ON public.%I', t || '_update', t);
        EXECUTE format('DROP POLICY IF EXISTS %I ON public.%I', t || '_delete', t);
        EXECUTE format('CREATE POLICY %I ON public.%I FOR SELECT TO authenticated USING %s', t || '_select', t, gate);
        EXECUTE format('CREATE POLICY %I ON public.%I FOR INSERT TO authenticated WITH CHECK %s', t || '_insert', t, gate);
        EXECUTE format('CREATE POLICY %I ON public.%I FOR UPDATE TO authenticated USING %s WITH CHECK %s', t || '_update', t, gate, gate);
        EXECUTE format('CREATE POLICY %I ON public.%I FOR DELETE TO authenticated USING %s', t || '_delete', t, gate);
        EXECUTE format('GRANT SELECT, INSERT, UPDATE, DELETE ON public.%I TO authenticated', t);
        EXECUTE format('REVOKE ALL ON public.%I FROM anon', t);
    END LOOP;
END $$;
