-- 12.5 (D74): a game's four voices join both lists the database holds.
--
--   InterviewSession_personas_known   a session's closed list (the panel's three since 4.3, the game's four now)
--   interview_persona_list_ok         a workspace's and a book's defaults (never the panel's); a game's defaults may name
--                                     a game's voices. Which voices which project may name is the usecase's
--                                     (`personasFor`, 400 PERSONA_NOT_FOR_MEDIUM); the database holds the closed list.
--
-- Forward only, and readable by the release before: every row it accepted before is accepted now.

CREATE OR REPLACE FUNCTION interview_persona_list_ok(list jsonb) RETURNS boolean
LANGUAGE sql
IMMUTABLE
AS $$
    SELECT jsonb_typeof(list) = 'array'
        AND jsonb_array_length(list) <= 3
        AND list <@ '["gentle-mentor", "ruthless-editor", "socratic", "devils-advocate", "target-reader", "genre-specialist", "game-player", "game-systems-designer", "game-producer", "game-playtester"]'::jsonb
        AND NOT EXISTS (SELECT 1 FROM jsonb_array_elements(list) AS e WHERE jsonb_typeof(e) <> 'string')
        AND jsonb_array_length(list) = (SELECT count(DISTINCT e) FROM jsonb_array_elements(list) AS e);
$$;

ALTER TABLE "InterviewSession" DROP CONSTRAINT "InterviewSession_personas_known";
ALTER TABLE "InterviewSession" ADD CONSTRAINT "InterviewSession_personas_known"
    CHECK (
        cardinality("personaKeys") <= 3
        AND "personaKeys" <@ ARRAY['gentle-mentor', 'ruthless-editor', 'socratic', 'devils-advocate', 'target-reader', 'genre-specialist', 'panel-target-reader', 'panel-ruthless-editor', 'panel-genre-specialist', 'game-player', 'game-systems-designer', 'game-producer', 'game-playtester']::text[]
        AND interview_text_array_distinct("personaKeys")
    );
