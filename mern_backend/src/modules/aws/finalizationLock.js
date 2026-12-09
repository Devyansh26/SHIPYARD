import { pool } from '../../db/pool.js';

/** Serialize AWS status sync so one completed CodeBuild job is finalized once. */
export async function withAwsDeploymentStatusLock(deploymentId, callback) {
  const client = await pool.connect();
  let locked = false;
  try {
    const result = await client.query("SELECT pg_try_advisory_lock(hashtext($1), hashtext('shipyard-aws-status')) AS locked", [String(deploymentId)]);
    locked = Boolean(result.rows[0]?.locked);
    if (!locked) return { locked: false, value: null };
    return { locked: true, value: await callback() };
  } finally {
    if (locked) await client.query("SELECT pg_advisory_unlock(hashtext($1), hashtext('shipyard-aws-status'))", [String(deploymentId)]).catch(() => {});
    client.release();
  }
}
