-- Subphase 8.3 (deploy 1 of 2; D55): where a PATTERN version came from. A plan's step and the pattern it was pinned to
-- (`key@contentHash`), on an element's version and on a relation's alike. Plain ids and codes, no foreign key: the
-- history outlives the plan, as `sourceSceneId` outlives its scene. Set at insert, never changed (the version tables'
-- append-only triggers). Nothing writes either before 8.4.
ALTER TABLE "BibleEntryVersion" ADD COLUMN "sourcePatternStepId" TEXT;
ALTER TABLE "BibleEntryVersion" ADD COLUMN "sourcePatternPin" TEXT;
ALTER TABLE "BibleRelationVersion" ADD COLUMN "sourcePatternStepId" TEXT;
ALTER TABLE "BibleRelationVersion" ADD COLUMN "sourcePatternPin" TEXT;

-- A PATTERN version names its step and its pin; no other version names either.
ALTER TABLE "BibleEntryVersion" ADD CONSTRAINT "BibleEntryVersion_pattern_names_step"
    CHECK (CASE WHEN "source"::text = 'PATTERN'
        THEN "sourcePatternStepId" IS NOT NULL AND "sourcePatternPin" IS NOT NULL
        ELSE "sourcePatternStepId" IS NULL AND "sourcePatternPin" IS NULL END);
ALTER TABLE "BibleRelationVersion" ADD CONSTRAINT "BibleRelationVersion_pattern_names_step"
    CHECK (CASE WHEN "source"::text = 'PATTERN'
        THEN "sourcePatternStepId" IS NOT NULL AND "sourcePatternPin" IS NOT NULL
        ELSE "sourcePatternStepId" IS NULL AND "sourcePatternPin" IS NULL END);

-- The generators a session or a default switches off: PATTERNS joins the closed list (8.4 offers the switch), and
-- "not all of them" is now at most five of six.
CREATE OR REPLACE FUNCTION interview_generator_list_ok(list jsonb) RETURNS boolean
LANGUAGE sql
IMMUTABLE
AS $$
    SELECT jsonb_typeof(list) = 'array'
        AND jsonb_array_length(list) <= 5
        AND list <@ '["FRONTIER", "LADDER", "RELATIONS", "SOURCES", "CONTINUITY", "PATTERNS"]'::jsonb
        AND NOT EXISTS (SELECT 1 FROM jsonb_array_elements(list) AS e WHERE jsonb_typeof(e) <> 'string')
        AND jsonb_array_length(list) = (SELECT count(DISTINCT e) FROM jsonb_array_elements(list) AS e);
$$;

ALTER TABLE "InterviewSession" DROP CONSTRAINT "InterviewSession_generators_off_known";
ALTER TABLE "InterviewSession" ADD CONSTRAINT "InterviewSession_generators_off_known"
    CHECK (
        "generatorsOff" IS NOT NULL
        AND cardinality("generatorsOff") <= 5
        AND "generatorsOff" <@ ARRAY['FRONTIER', 'LADDER', 'RELATIONS', 'SOURCES', 'CONTINUITY', 'PATTERNS']::text[]
        AND interview_text_array_distinct("generatorsOff")
    );
