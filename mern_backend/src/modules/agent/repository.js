// Threads: the row that ties a LangGraph `thread_id` to a person and a project.
//
// LangGraph's Postgres checkpointer stores its own tables (checkpoints,
// checkpoint_writes, checkpoint_blobs) and does not know or care who owns a
// thread. This table is the ownership check: every agent route resolves the
// thread through `getThread(threadId, userId)` before touching the graph, so a
// guessed thread id cannot read someone else's conversation or resume their
// pending approval.
import { query } from '../../db/pool.js';
import { newId } from '../../utils/ids.js';

/**
 * §13 of `schema.sql`, repeated here so a database that predates this feature
 * heals itself on first use instead of answering 500 with `42P01 relation
 * "agent_threads" does not exist`.
 *
 * There is no migration tool in this repo — `schema.sql` is applied by hand — so
 * every new table has this problem. Doing the CREATE here is the same choice the
 * CDS worker makes for the whole schema on first boot, narrowed to the one table
 * this feature owns. The statements are `IF NOT EXISTS`, so running them on an
 * up-to-date database costs one no-op round trip.
 *
 * `scripts/check-agent-ddl.mjs` asserts this string matches `schema.sql`, so the
 * copy cannot drift from the canonical DDL.
 */
export const AGENT_THREADS_DDL = [
  `CREATE TABLE IF NOT EXISTS agent_threads (
    thread_id VARCHAR(64) PRIMARY KEY,
    user_id VARCHAR(64) NOT NULL REFERENCES users(user_id) ON DELETE CASCADE,
    project_id VARCHAR(64) REFERENCES projects(project_id) ON DELETE CASCADE,
    title VARCHAR(120),
    created_at TIMESTAMPTZ NOT NULL DEFAULT CURRENT_TIMESTAMP,
    updated_at TIMESTAMPTZ NOT NULL DEFAULT CURRENT_TIMESTAMP
)`,
  // The global agent opens a thread with no project, so the original NOT NULL
  // has to come off a table created before it existed -- `CREATE TABLE IF NOT
  // EXISTS` would leave such a table untouched and every global thread would
  // fail with `23502 null value in column "project_id"`.
  //
  // `DROP NOT NULL` is a no-op on an already-nullable column, so this costs one
  // round trip on an up-to-date database rather than needing a version check.
  `ALTER TABLE agent_threads ALTER COLUMN project_id DROP NOT NULL`,
  `CREATE INDEX IF NOT EXISTS idx_agent_threads_user_project
     ON agent_threads (user_id, project_id, updated_at DESC)`,
  // PostgreSQL has no `CREATE TRIGGER IF NOT EXISTS`, so the trigger is guarded
  // by a catalog lookup. DROP+CREATE would also be idempotent but would take an
  // ACCESS EXCLUSIVE lock on every process start, which this avoids.
  `DO $$
   BEGIN
     IF NOT EXISTS (
       SELECT 1 FROM pg_trigger
        WHERE tgname = 'trg_agent_threads_updated_at'
          AND tgrelid = 'agent_threads'::regclass
     ) THEN
       CREATE TRIGGER trg_agent_threads_updated_at
         BEFORE UPDATE ON agent_threads
         FOR EACH ROW
         EXECUTE FUNCTION update_updated_at_column();
     END IF;
   END
   $$`,
].join(';\n')

// One attempt per process: a success is remembered, a failure is not, so a
// transient error is retried on the next request rather than poisoning the module.
let ensurePromise = null

async function ensureTable() {
  ensurePromise ??= query(AGENT_THREADS_DDL).catch((err) => {
    ensurePromise = null
    throw err
  })
  return ensurePromise
}

/** `projectId` may be null -- that is a global thread, not yet bound to a project. */
export async function createThread(userId, projectId, title = null) {
  await ensureTable();
  const { rows } = await query(
    `INSERT INTO agent_threads (thread_id, user_id, project_id, title)
     VALUES ($1, $2, $3, $4)
     RETURNING thread_id, project_id, title, created_at, updated_at`,
    [newId('thr'), userId, projectId ?? null, title],
  );
  return rows[0];
}

/**
 * Bind a global thread to a project, once it has one.
 *
 * Called after an approved plan creates a project, so the rest of the
 * conversation -- and every later turn -- is scoped to it without the user
 * having to say which project they meant again.
 *
 * `project_id IS NULL` in the WHERE clause is the whole safety of this: it can
 * only ever fill in a blank, never move a thread from one project to another.
 */
export async function bindThreadProject(threadId, projectId) {
  const { rows } = await query(
    `UPDATE agent_threads SET project_id = $2
      WHERE thread_id = $1 AND project_id IS NULL
      RETURNING thread_id, project_id`,
    [threadId, projectId],
  );
  return rows[0] ?? null;
}

/** Name an untitled thread from its first message, so the sidebar is readable. */
export async function titleThread(threadId, title) {
  const clean = String(title ?? '').replace(/\s+/g, ' ').trim().slice(0, 120);
  if (clean === '') return;
  await query(
    `UPDATE agent_threads SET title = $2 WHERE thread_id = $1 AND (title IS NULL OR title = '')`,
    [threadId, clean],
  );
}

export async function deleteThread(threadId, userId) {
  const { rows } = await query(
    'DELETE FROM agent_threads WHERE thread_id = $1 AND user_id = $2 RETURNING thread_id',
    [threadId, userId],
  );
  return rows[0] ?? null;
}

export async function getThread(threadId, userId) {
  await ensureTable();
  const { rows } = await query(
    `SELECT thread_id, project_id, title, created_at, updated_at
       FROM agent_threads
      WHERE thread_id = $1 AND user_id = $2`,
    [threadId, userId],
  );
  return rows[0] ?? null;
}

/**
 * The user's threads, newest first.
 *
 * `projectId` null means every thread, which is what the global agent's sidebar
 * shows -- a conversation that happens to be bound to a project is still one of
 * your chats. The LEFT JOIN is what makes that listable: an INNER JOIN would
 * silently drop every unbound (global) thread, and the project name is needed
 * for the badge next to each row.
 */
export async function listThreads(userId, projectId) {
  await ensureTable();
  const { rows } = await query(
    `SELECT t.thread_id, t.project_id, t.title, t.created_at, t.updated_at,
            p.project_name
       FROM agent_threads t
       LEFT JOIN projects p ON p.project_id = t.project_id
      WHERE t.user_id = $1 AND ($2::varchar IS NULL OR t.project_id = $2)
      ORDER BY t.updated_at DESC
      LIMIT 50`,
    [userId, projectId ?? null],
  );
  return rows;
}

/** Bumped on every turn so the thread list sorts by real activity. */
export async function touchThread(threadId) {
  await query('UPDATE agent_threads SET updated_at = CURRENT_TIMESTAMP WHERE thread_id = $1', [threadId]);
}
