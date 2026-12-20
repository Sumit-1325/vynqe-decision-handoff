import { randomUUID } from 'node:crypto';
import type { Pool } from 'pg';

type Receipt = { payload_digest: string; acknowledgement: { accepted: true; receipt_id: string } };

export async function receipt(
  pool: Pool,
  org: string,
  action: string,
  digest: string,
  accept: boolean,
) {
  const client = await pool.connect();
  try {
    await client.query('BEGIN');
    await client.query("SELECT set_config('app.organization_id',$1,true)", [org]);
    let inserted = false;
    if (accept) {
      const result = await client.query(
        `
 INSERT INTO mock.mock_receipts(organization_id,action_id,payload_digest,acknowledgement)
 VALUES ($1,$2,$3,$4)
 ON CONFLICT (organization_id,action_id) DO NOTHING`,
        [org, action, digest, { accepted: true, receipt_id: randomUUID() }],
      );
      inserted = result.rowCount === 1;
    }

    // A separate statement sees a concurrent insert after ON CONFLICT waits.
    const { rows } = await client.query<Receipt>(
      `
 SELECT payload_digest,acknowledgement FROM mock.mock_receipts
 WHERE organization_id=$1 AND action_id=$2`,
      [org, action],
    );
    await client.query('COMMIT');
    return { inserted, saved: rows[0] };
  } catch (error) {
    await client.query('ROLLBACK');
    throw error;
  } finally {
    client.release();
  }
}
