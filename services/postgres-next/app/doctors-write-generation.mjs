import {randomUUID} from 'node:crypto';
const KEY='doctors_disk_write_generation_v1';
const valid=value=>typeof value==='string'&&/^[A-Za-z0-9_-]{12,128}$/.test(value);

// Adopt the previous scope exactly once, before the worker can run.
// ON CONFLICT keeps the winner of concurrent startups; read the committed
// value within the same serializable transaction. No old jobs are modified.
export async function prepareDoctorWriteGeneration(sql,env={}){
  const old=env.DOCTORS_DISK_WRITE_EPOCH;
  const seed=valid(old)?old:randomUUID();
  return sql.begin({isolation:'serializableReadWrite',idempotent:true},async tx=>{
    await tx`INSERT INTO migration_state (stream_id,cursor_value) VALUES (${KEY},${seed}) ON CONFLICT (stream_id) DO NOTHING`;
    const [[row]]=await tx`SELECT cursor_value FROM migration_state WHERE stream_id=${KEY}`;
    if(!valid(row?.cursor_value))throw Error('Invalid persisted doctor write generation.');
    return row.cursor_value;
  });
}
