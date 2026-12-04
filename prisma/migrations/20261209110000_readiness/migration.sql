-- Phase 6.1, the readiness model (D38).
--
--   Book.publishingPath      the author's choice of final checklist: TRADITIONAL, SELF_PUBLISHING or NULL (not chosen;
--                            the Readiness page shows both). Readiness itself is STORED NOWHERE: it is computed from the
--                            book's rows on every read, so nothing can go stale after a change (roadmap 6.H item 4).
--   StoryThread.dropReason   a promise or clue the author dropped ON PURPOSE says why (encrypted by the extension,
--                            sanitised by the usecase). A thread counts as handled for readiness when it is paid off
--                            (PAID_OFF / REVEALED) or dropped WITH a reason; a DROPPED thread without one — dropped
--                            before 6.1 — is not "knowingly dropped" until the author gives one.

-- ═══ The publishing path ═══════════════════════════════════════════════════════════════════════════════════════════

ALTER TABLE "Book" ADD COLUMN "publishingPath" "PublishingPath";

-- ═══ A thread dropped on purpose ═══════════════════════════════════════════════════════════════════════════════════

ALTER TABLE "StoryThread" ADD COLUMN "dropReason" TEXT;

-- Only a DROPPED thread carries a reason (a move out of DROPPED clears it). Every existing row passes: the column is new.
ALTER TABLE "StoryThread" ADD CONSTRAINT "StoryThread_drop_reason_only_dropped" CHECK ("dropReason" IS NULL OR "state" = 'DROPPED');

-- A move INTO DROPPED needs a reason, and a dropped thread's reason cannot be taken away while it stays dropped
-- (whoever writes: the usecase refuses first, 400 DROP_REASON_REQUIRED). A thread already DROPPED before 6.1 (no reason)
-- may still be edited; it reads as not knowingly dropped until the author gives a reason.
CREATE OR REPLACE FUNCTION story_thread_drop_reason() RETURNS trigger AS $$
BEGIN
    IF NEW."state" = 'DROPPED' AND NEW."dropReason" IS NULL THEN
        IF TG_OP = 'INSERT' OR OLD."state" IS DISTINCT FROM 'DROPPED' OR OLD."dropReason" IS NOT NULL THEN
            RAISE EXCEPTION 'STORY_THREAD_DROP_NEEDS_REASON' USING ERRCODE = 'P0001';
        END IF;
    END IF;
    RETURN NEW;
END;
$$ LANGUAGE plpgsql;

DROP TRIGGER IF EXISTS story_thread_drop_reason ON "StoryThread";
CREATE TRIGGER story_thread_drop_reason BEFORE INSERT OR UPDATE OF "state", "dropReason" ON "StoryThread"
    FOR EACH ROW EXECUTE FUNCTION story_thread_drop_reason();
