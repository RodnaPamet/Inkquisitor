-- A-67 (the whole-repository audit), second review: a workspace's long model jobs in flight, counted across EVERY
-- book and every kind, whoever asks.
--
-- The worker runs the long jobs (a source ingestion, a research run, a stress test) on a queue of their own, at
-- LONG_JOB_CONCURRENCY slots. A workspace may hold at most LONG_JOBS_IN_FLIGHT_MAX of them at once, fewer than the
-- slots, so no ONE workspace fills them (two busy workspaces can, and a third's job waiting past its stale bound behind
-- them is ended CLAIM_EXPIRED unrun: jobs/types.ts says what the bound holds). Each dispatcher counts them
-- under the workspace's long-job lock in the requester's own transaction. That transaction is app_user's, and all
-- three tables carry the RESTRICTIVE `book_scope` policy (20261219120000_book_scope_backstop): a co-author's count
-- saw only its granted books' rows, so with the OWNER at the bound in one book, a co-author granted another book
-- queued as many again.
--
-- The count is this one function, SECURITY DEFINER, of the shape `export_workspace_in_flight` has: it runs as its
-- owner, the migrating role, which bypasses row-level security (a superuser, as in every deployment; it refuses to
-- count otherwise, rather than count fewer), and filters by the bound workspace itself. It answers ONE integer and
-- nothing else, for the workspace the transaction is bound to (`app.workspace_id`), and refuses a call naming any
-- other or none: a collaborator learns how many long jobs its workspace has in flight, which the refusal it guards
-- tells it anyway. Its stale rules are the callers' (long-job.repository.ts), each kind's own:
--   a source       QUEUED or RUNNING, its last sign of life (heartbeat, else claim, else upload) since `source_since`
--                  (effectiveSourceState: stale only past STALE_INGEST_MS);
--   a research run QUEUED or RUNNING, its claim (else its creation) after `research_since`
--                  (effectiveRunState: stale at STALE_RUN_MS);
--   a stress test  QUEUED or RUNNING, its heartbeat since `stress_since`
--                  (effectiveTestState: stale only past STALE_STRESS_TEST_MS).
--
-- `search_path` is pinned with pg_temp LAST, so the unqualified tables are the public schema's and no temporary
-- table stands in; app_user holds USAGE on public and no CREATE, so it cannot add an object the body would resolve.
-- EXECUTE is revoked from PUBLIC and granted to app_user alone (the owner keeps it).
--
-- Additive: a function the release before this one never calls.
CREATE FUNCTION long_jobs_in_flight(p_workspace text, source_since timestamp, research_since timestamp, stress_since timestamp) RETURNS integer
LANGUAGE plpgsql STABLE SECURITY DEFINER
SET search_path = pg_catalog, public, pg_temp
AS $$
DECLARE
    bound text := NULLIF(current_setting('app.workspace_id', true), '');
    n integer;
BEGIN
    IF bound IS NULL OR p_workspace IS DISTINCT FROM bound THEN
        RAISE EXCEPTION 'long_jobs_in_flight counts only the workspace its transaction is bound to'
            USING ERRCODE = 'insufficient_privilege';
    END IF;
    IF NOT COALESCE((SELECT r.rolsuper OR r.rolbypassrls FROM pg_catalog.pg_roles r WHERE r.rolname = current_user), false) THEN
        RAISE EXCEPTION 'long_jobs_in_flight must be owned by a role that bypasses row-level security';
    END IF;
    SELECT (SELECT count(*) FROM "Source" s
             WHERE s."workspaceId" = bound
               AND s."status" IN ('QUEUED', 'RUNNING')
               AND COALESCE(s."heartbeatAt", s."startedAt", s."createdAt") >= source_since)
         + (SELECT count(*) FROM "ResearchRun" r
             WHERE r."workspaceId" = bound
               AND r."status" IN ('QUEUED', 'RUNNING')
               AND COALESCE(r."startedAt", r."createdAt") > research_since)
         + (SELECT count(*) FROM "StressTest" t
             WHERE t."workspaceId" = bound
               AND t."status" IN ('QUEUED', 'RUNNING')
               AND t."heartbeatAt" >= stress_since)
      INTO n;
    RETURN n;
END
$$;

REVOKE ALL ON FUNCTION long_jobs_in_flight(text, timestamp, timestamp, timestamp) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION long_jobs_in_flight(text, timestamp, timestamp, timestamp) TO app_user;
