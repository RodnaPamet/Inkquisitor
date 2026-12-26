-- A-59 (the whole-repository audit, owner decision 2026-12-22), second review: the workspace's in-flight exports,
-- counted across EVERY book, whoever asks.
--
-- At most EXPORTS_IN_FLIGHT_WORKSPACE_MAX exports are queued or running a workspace, counted under the workspace's
-- request lock in the requester's own transaction. That transaction is app_user's, and `Export` carries the
-- RESTRICTIVE `book_scope` policy (20261219120000_book_scope_backstop), so a co-author's count saw only its granted
-- books' exports: with the OWNER at the bound on one book, a co-author granted another queued as many again, and
-- fifty co-authors on separate books held the one exporter queue for hours.
--
-- The count is this one function, SECURITY DEFINER: it runs as its owner, the migrating role, which bypasses
-- row-level security (a superuser, as in every deployment; it refuses to count otherwise, rather than count fewer),
-- and it filters by the bound workspace itself. It answers ONE integer and nothing else, for the workspace the
-- transaction is bound to (`app.workspace_id`), and refuses a call naming any other or none: a collaborator learns
-- how many exports its workspace has in flight, which the refusal it guards tells it anyway. Its stale rule is the
-- caller's (`inFlightWhere` in export-file.repository.ts): a QUEUED row made since `queued_since`, a RUNNING one
-- started (or made, when it never says) since `running_since`.
--
-- `search_path` is pinned with pg_temp LAST, so the unqualified "Export" is the public schema's and no temporary
-- table stands in; app_user holds USAGE on public and no CREATE, so it cannot add an object the body would resolve.
-- EXECUTE is revoked from PUBLIC and granted to app_user alone (the owner keeps it).
--
-- Additive: a function the release before this one never calls.
CREATE FUNCTION export_workspace_in_flight(p_workspace text, queued_since timestamp, running_since timestamp) RETURNS integer
LANGUAGE plpgsql STABLE SECURITY DEFINER
SET search_path = pg_catalog, public, pg_temp
AS $$
DECLARE
    bound text := NULLIF(current_setting('app.workspace_id', true), '');
    n integer;
BEGIN
    IF bound IS NULL OR p_workspace IS DISTINCT FROM bound THEN
        RAISE EXCEPTION 'export_workspace_in_flight counts only the workspace its transaction is bound to'
            USING ERRCODE = 'insufficient_privilege';
    END IF;
    IF NOT COALESCE((SELECT r.rolsuper OR r.rolbypassrls FROM pg_catalog.pg_roles r WHERE r.rolname = current_user), false) THEN
        RAISE EXCEPTION 'export_workspace_in_flight must be owned by a role that bypasses row-level security';
    END IF;
    SELECT count(*)::integer INTO n
      FROM "Export" e
     WHERE e."workspaceId" = bound
       AND ((e."status" = 'QUEUED' AND e."createdAt" >= queued_since)
         OR (e."status" = 'RUNNING' AND COALESCE(e."startedAt", e."createdAt") >= running_since));
    RETURN n;
END
$$;

REVOKE ALL ON FUNCTION export_workspace_in_flight(text, timestamp, timestamp) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION export_workspace_in_flight(text, timestamp, timestamp) TO app_user;
