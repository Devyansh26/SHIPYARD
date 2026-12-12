-- Global agent: let an agent thread exist before its project does.
--
-- Run this ONCE against your Neon database. There is no migration tool in this
-- repo, and `schema.sql` is `IF NOT EXISTS`-guarded, so re-applying that file
-- does NOT change an existing table's constraints.
--
-- Apply it with the runner (no psql needed — it reads mern_backend/.env):
--   cd mern_backend
--   npm run db:apply src/modules/agent/migration.sql
--
-- Or paste it into the Neon SQL editor, or use psql if you have it:
--   psql "$DATABASE_URL" -f mern_backend/src/modules/agent/migration.sql
--
-- ---------------------------------------------------------------------------
-- WHY
--
-- The canvas agent dock always opens a thread inside a project, so project_id
-- was NOT NULL. The global agent at /agent starts OUTSIDE any project — that is
-- what lets the first message be "ship github.com/me/shop", with the plan
-- creating the project — and the row is bound to a project afterwards, by the
-- create_project op.
--
-- Without this, every global thread fails on insert with:
--   error: null value in column "project_id" of relation "agent_threads"
--   violates not-null constraint   (SQLSTATE 23502)
--
-- ---------------------------------------------------------------------------
-- IDEMPOTENCY
--
-- `DROP NOT NULL` is a no-op on an already-nullable column, so this is safe to
-- run repeatedly. That is also why the same statement sits in
-- `AGENT_THREADS_DDL` in `modules/agent/repository.js`, which `ensureTable()`
-- runs on first agent use — so a database heals itself even if this file is
-- never applied by hand. This file is the canonical, reviewable copy; the one in
-- the module is the self-healing copy. Keep them in step.
--
-- A thread that is still unbound (project_id IS NULL) is legitimate, not a
-- broken row: a question answered from read tools never needs a project.
-- ON DELETE CASCADE still applies once bound, so deleting a project takes its
-- agent threads with it.

-- The table may not exist yet on a database that has never run the agent.
-- Creating it here would duplicate schema.sql §13, so this only relaxes the
-- column when the table is present and leaves the CREATE to schema.sql.
DO $$
BEGIN
    IF NOT EXISTS (
        SELECT 1 FROM information_schema.tables WHERE table_name = 'agent_threads'
    ) THEN
        RAISE NOTICE 'agent_threads does not exist yet — apply schema.sql first (or just use the agent once; ensureTable() creates it).';
        RETURN;
    END IF;

    ALTER TABLE agent_threads ALTER COLUMN project_id DROP NOT NULL;
    RAISE NOTICE 'agent_threads.project_id is now nullable.';
END
$$;

-- Verify:
--   SELECT is_nullable FROM information_schema.columns
--    WHERE table_name = 'agent_threads' AND column_name = 'project_id';
--   -- expected: YES
