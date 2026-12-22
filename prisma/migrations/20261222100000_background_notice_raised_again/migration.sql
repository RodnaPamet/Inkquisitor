-- Issue #122, the review's background-refusals/U-3: a background notice raised again the same day (a later pass adds
-- its count and marks it unread) is dated, and listed, as its LATEST raise. It kept its first insert's time, so the bell
-- (newest first, the newest 50 only) placed it below everything that arrived since, dated by the day's first pass, and
-- past 50 newer notifications it was counted in the badge but not listed at all.
--
-- app_user may now set `createdAt` too, and only as that raise: for app_user a changed `createdAt` is the DATABASE's
-- clock (as `book_deleted_at_is_now`), and on any other kind of notification it is refused. The owning role (the
-- retention, a test's backdating) is unaffected. Additive: the previous release never sets the column, so it keeps
-- working against this.

CREATE OR REPLACE FUNCTION notification_created_at_is_a_raise() RETURNS trigger
LANGUAGE plpgsql
VOLATILE
AS $$
BEGIN
    IF current_setting('role') <> 'app_user' OR NEW."createdAt" IS NOT DISTINCT FROM OLD."createdAt" THEN
        RETURN NEW;
    END IF;
    IF OLD."kind" <> 'BACKGROUND_REFUSED' THEN
        RAISE EXCEPTION 'NOTIFICATION_CREATED_AT_FIXED: only a background notice raised again moves its time';
    END IF;
    NEW."createdAt" := (now() AT TIME ZONE 'UTC');
    RETURN NEW;
END;
$$;

DROP TRIGGER IF EXISTS notification_created_at_is_a_raise ON "Notification";
CREATE TRIGGER notification_created_at_is_a_raise
    BEFORE UPDATE OF "createdAt" ON "Notification"
    FOR EACH ROW EXECUTE FUNCTION notification_created_at_is_a_raise();

GRANT UPDATE ("createdAt") ON TABLE "Notification" TO app_user;
