import { DatabaseSync } from 'node:sqlite';

const db = new DatabaseSync('/app/data/voicestage.db', { readOnly: true });
const projects = db.prepare(
  'SELECT id, title, status, updated_at, ratio, target_duration FROM projects ORDER BY id',
).all();
const jobs = db.prepare(
  'SELECT id, project_id, status, stage, progress, created_at, started_at, finished_at FROM jobs ORDER BY created_at DESC LIMIT 40',
).all();
console.log(JSON.stringify({
  snapshotAt: new Date().toISOString(),
  projects,
  jobs,
}, null, 2));
