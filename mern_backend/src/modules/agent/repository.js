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
    project_id VARCHAR(64) NOT NULL REFERENCES projects(project_id) ON DELETE CASCADE,
    title VARCHAR(120),
    created_at TIMESTAMPTZ NOT NULL DEFAULT CURRENT_TIMESTAMP,
    updated_at TIMESTAMPTZ NOT NULL DEFAULT CURRENT_TIMESTAMP
)`,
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

export async function createThread(userId, projectId, title = null) {
  await ensureTable();
  const { rows } = await query(
    `INSERT INTO agent_threads (thread_id, user_id, project_id, title)
     VALUES ($1, $2, $3, $4)
     RETURNING thread_id, project_id, title, created_at, updated_at`,
    [newId('thr'), userId, projectId, title],
  );
  return rows[0];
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

export async function listThreads(userId, projectId) {
  await ensureTable();
  const { rows } = await query(
    `SELECT thread_id, project_id, title, created_at, updated_at
       FROM agent_threads
      WHERE user_id = $1 AND ($2::varchar IS NULL OR project_id = $2)
      ORDER BY updated_at DESC
      LIMIT 50`,
    [userId, projectId ?? null],
  );
  return rows;
}

/** Bumped on every turn so the thread list sorts by real activity. */
export async function touchThread(threadId) {
  await query('UPDATE agent_threads SET updated_at = CURRENT_TIMESTAMP WHERE thread_id = $1', [threadId]);
}
