-- ============================================================================
-- SSA — 0113  Meetings: the crew list for attendees, and a Meeting notes field.
--
-- Two things, both from Wouter on 4 Dec 2026.
--
-- (1) meeting_crew_names() — below.
--
-- (2) meetings.notes: a "Meeting notes" section above Decisions, for the notes
--     as written — typed, or pasted in from someone's laptop or a shared doc.
--     They are kept verbatim; "SSA AI Mistral summarise" reads them and fills
--     Decisions / Discussion / Open questions / Actions, but never rewrites
--     them. The search vector is rebuilt to include them (a generated column
--     cannot be altered in place, so it is dropped and re-added; the table is
--     days old and small).
--
-- The first cut suggested names from the boat's debrief glossary (the words
-- primed into the speech recogniser) plus anyone who had attended before. The
-- glossary is deliberately NOT a crew list: it carries rival tacticians and
-- suppliers (Vasco, Dougie) because they are SPOKEN about and must be spelt
-- right — Wouter, 4 Dec 2026: "fill from crew list ONLY".
--
-- The crew list is the team's own SSA members. A coach or TL3 cannot read it
-- directly — memberships_select_* lets a user see only their own rows (or all,
-- for a manager/admin) — so this is a SECURITY DEFINER function that returns
-- NAMES ONLY, and only to someone who passes 0111's meeting gate for that boat.
--
-- Who counts: active users with a current, non-guest membership in the team
-- that reaches this boat (boat_id NULL = every boat). Guests are visitors, not
-- crew. Outside people (sailmaker, designer) are still typed in by hand; they
-- are just never suggested.
--
-- Additive and idempotent. Follows 0112.
-- ============================================================================

-- ── (2) Meeting notes ───────────────────────────────────────────────────────
ALTER TABLE public.meetings ADD COLUMN IF NOT EXISTS notes TEXT;

DROP INDEX IF EXISTS public.meetings_search_idx;
ALTER TABLE public.meetings DROP COLUMN IF EXISTS search;
ALTER TABLE public.meetings ADD COLUMN search tsvector
    GENERATED ALWAYS AS (
        setweight(to_tsvector('english'::regconfig, coalesce(title, '')), 'A') ||
        setweight(to_tsvector('english'::regconfig,
            coalesce(decisions, '') || ' ' || coalesce(open_questions, '') || ' ' ||
            coalesce(notes, '') || ' ' || coalesce(discussion, '') || ' ' ||
            coalesce(event, '')), 'B') ||
        setweight(to_tsvector('english'::regconfig, coalesce(transcript, '')), 'D')
    ) STORED;
CREATE INDEX IF NOT EXISTS meetings_search_idx ON public.meetings USING GIN (search);

-- ── (1) Crew list ───────────────────────────────────────────────────────────

CREATE OR REPLACE FUNCTION public.meeting_crew_names(p_team_id UUID, p_boat_id UUID)
RETURNS TABLE (name TEXT)
LANGUAGE plpgsql
STABLE
SECURITY DEFINER
SET search_path = public
AS $$
BEGIN
    IF NOT (public.is_admin()
            OR (public.has_team_role(p_team_id, ARRAY['coach', 'tl3', 'team_manager'])
                AND public.has_boat_access(p_team_id, p_boat_id))) THEN
        RAISE EXCEPTION 'not allowed';
    END IF;

    RETURN QUERY
    SELECT DISTINCT u.name
      FROM public.memberships m
      JOIN public.users u ON u.id = m.user_id
     WHERE m.team_id = p_team_id
       AND (m.boat_id IS NULL OR m.boat_id = p_boat_id)
       AND m.role IS DISTINCT FROM 'guest'
       AND u.status = 'active'
       AND (m.valid_from IS NULL OR m.valid_from <= now())
       AND (m.valid_to   IS NULL OR m.valid_to   >= now())
       AND btrim(u.name) <> ''
     ORDER BY u.name;
END;
$$;

COMMENT ON FUNCTION public.meeting_crew_names(UUID, UUID) IS
    'Names of the team''s active, non-guest members on a boat — the suggestion list for meeting attendees. Names only; gated like the meetings table (coach/tl3/team_manager + boat access, or admin).';

REVOKE ALL ON FUNCTION public.meeting_crew_names(UUID, UUID) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION public.meeting_crew_names(UUID, UUID) TO authenticated;
