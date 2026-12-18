-- Issue #122 (owner decision 2026-12-18): a background pass that skips entries the model declined tells the book's
-- workspace OWNERs with one in-app notification a book, owner and UTC day, BACKGROUND_REFUSED, counting the entries
-- skipped; nothing was changed. Kinds and outcomes stay TEXT under CHECKs (7.H item 10): this widens three of them,
-- and every value the previous release writes is still admitted, so the previous release keeps working against it.

-- AlterTable
ALTER TABLE "Notification" ADD COLUMN "period" TEXT,
ADD COLUMN "refusedCount" INTEGER;

-- CreateIndex
CREATE UNIQUE INDEX "Notification_workspaceId_userId_bookId_period_key" ON "Notification"("workspaceId", "userId", "bookId", "period");

-- Each kind carries exactly the rows it is about; only a background notice has a day and a count.
ALTER TABLE "Notification" DROP CONSTRAINT "Notification_kind_shape";
ALTER TABLE "Notification" ADD CONSTRAINT "Notification_kind_shape" CHECK (
    ("kind" = 'COMMENT' AND "bookId" IS NOT NULL AND "threadId" IS NOT NULL AND "commentId" IS NOT NULL
        AND "editorQuestionId" IS NULL AND "membershipId" IS NULL AND "period" IS NULL AND "refusedCount" IS NULL)
    OR ("kind" = 'EDITOR_QUESTION_ANSWERED' AND "bookId" IS NOT NULL AND "editorQuestionId" IS NOT NULL
        AND "threadId" IS NULL AND "commentId" IS NULL AND "membershipId" IS NULL AND "period" IS NULL AND "refusedCount" IS NULL)
    OR ("kind" = 'INVITE_ACCEPTED' AND "membershipId" IS NOT NULL
        AND "bookId" IS NULL AND "threadId" IS NULL AND "commentId" IS NULL AND "editorQuestionId" IS NULL
        AND "period" IS NULL AND "refusedCount" IS NULL)
    OR ("kind" = 'BACKGROUND_REFUSED' AND "bookId" IS NOT NULL AND "actorId" IS NULL
        AND "period" ~ '^[0-9]{4}-[0-9]{2}-[0-9]{2}$' AND "refusedCount" BETWEEN 1 AND 1000000
        AND "threadId" IS NULL AND "commentId" IS NULL AND "editorQuestionId" IS NULL AND "membershipId" IS NULL)
);
ALTER TABLE "NotificationPreference" DROP CONSTRAINT "NotificationPreference_kind_known";
ALTER TABLE "NotificationPreference" ADD CONSTRAINT "NotificationPreference_kind_known" CHECK (
    "kind" IN ('COMMENT', 'EDITOR_QUESTION_ANSWERED', 'INVITE_ACCEPTED', 'BACKGROUND_REFUSED')
);

-- A later pass the same day adds its count to the day's notice and marks it unread again: app_user may set the count
-- (beside `readAt`, as before), nothing else, and still deletes none.
GRANT UPDATE ("refusedCount") ON TABLE "Notification" TO app_user;

-- A version every call of which the model declined is DONE with this outcome (its baseline moves past the text).
ALTER TABLE "BibleFactExtraction" DROP CONSTRAINT "BibleFactExtraction_outcome_known";
ALTER TABLE "BibleFactExtraction" ADD CONSTRAINT "BibleFactExtraction_outcome_known" CHECK ("outcome" IS NULL OR "outcome" IN (
    'OK', 'NO_CHANGE', 'SUPERSEDED', 'SUBJECT_GONE', 'BOOK_DELETED', 'AUTHOR_NOT_PERMITTED', 'CEILING', 'KILL_SWITCH', 'AI_UNAVAILABLE',
    'NOT_EVALUATED', 'MODEL_RATE_LIMITED', 'GUARD_REFUSED', 'REPEATS_PROMPT', 'CALL_FAILED', 'ABORTED', 'CLAIM_EXPIRED', 'ATTEMPTS_SPENT',
    'CALL_OVER_BUDGET', 'INTERNAL', 'DAILY_SHARE', 'MONTHLY_SHARE', 'BOOK_READ_ONLY', 'MODEL_REFUSED'));

-- A scene every piece of which the model declined: nothing read, nothing retracted, not sent again until it changes.
ALTER TABLE "SceneDraftRead" DROP CONSTRAINT "SceneDraftRead_known";
ALTER TABLE "SceneDraftRead" ADD CONSTRAINT "SceneDraftRead_known" CHECK (
    "outcome" IN ('OK', 'EMPTY', 'CALL_OVER_BUDGET', 'GUARD_REFUSED', 'PASSED_OVER', 'MODEL_REFUSED')
    AND "textKey" ~ '^[0-9a-f]{64}$'
    -- -1: never read at all (a first failure counted on a scene with no read yet keeps it due)
    AND "revision" >= -1 AND "failures" >= 0 AND "factsKept" >= 0 AND "costMicroUsd" >= 0
);
