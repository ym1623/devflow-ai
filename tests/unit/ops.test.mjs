import assert from 'node:assert/strict';
import fs from 'node:fs';
import http from 'node:http';
import os from 'node:os';
import path from 'node:path';
import { after, test } from 'node:test';
import { sendAlert } from '../../scripts/ops/alert.mjs';
import { evaluateChecks, runMonitor } from '../../scripts/ops/monitor.mjs';
import {
  OFFSITE_CLONE_TIMEOUT_MS,
  OFFSITE_PART_MAX_BYTES,
  OFFSITE_PUSH_TIMEOUT_MS,
  assembleParts,
  backupArchiveBase,
  backupPartFileName,
  extractGithubToken,
  parseEnvText,
  rotateBackupNames,
  snapshotGitSteps,
  splitFileIntoParts,
} from '../../scripts/ops/offsite-backup.mjs';

const servers = [];
after(async () => {
  await Promise.all(servers.map((server) => new Promise((resolve) => server.close(resolve))));
});

const startReceiver = async (handler) => {
  const requests = [];
  const server = http.createServer((req, res) => {
    let body = '';
    req.on('data', (chunk) => { body += chunk; });
    req.on('end', () => {
      requests.push({ method: req.method, url: req.url, headers: req.headers, body });
      handler(req, res, body, requests.length);
    });
  });
  await new Promise((resolve) => server.listen(0, '127.0.0.1', resolve));
  servers.push(server);
  return { url: `http://127.0.0.1:${server.address().port}`, requests };
};

test('alert posts JSON to generic webhook and delivers ntfy topic messages', async () => {
  const receiver = await startReceiver((req, res) => {
    res.writeHead(200, { 'Content-Type': 'application/json' });
    res.end('{"ok":true}');
  });
  const generic = await sendAlert(
    { title: '磁盘告警', message: '剩余 1GB', severity: 'warning' },
    { DEVFLOW_ALERT_WEBHOOK: `${receiver.url}/hook` },
  );
  assert.equal(generic.ok, true);
  assert.equal(generic.results[0].channel, 'webhook');
  const payload = JSON.parse(receiver.requests[0].body);
  assert.equal(payload.source, 'devflow-ai');
  assert.equal(payload.title, '磁盘告警');
  assert.equal(payload.severity, 'warning');

  const ntfy = await sendAlert(
    { title: 'TTS 降级', message: 'edge failed', severity: 'critical' },
    { DEVFLOW_ALERT_NTFY_TOPIC: 'secret-topic-123', DEVFLOW_NTFY_SERVER: receiver.url },
  );
  assert.equal(ntfy.ok, true);
  assert.equal(receiver.requests[1].url, '/secret-topic-123');
  assert.equal(receiver.requests[1].headers.priority, '5');
  assert.match(receiver.requests[1].body, /edge failed/);
  assert.ok(!JSON.stringify(ntfy).includes('secret-topic-123'), 'topic is not echoed in results');
});

test('alert reports failure when no channel works and when none is configured', async () => {
  const receiver = await startReceiver((req, res) => {
    res.writeHead(500);
    res.end('boom');
  });
  const failed = await sendAlert({ title: 'x', message: 'y' }, { DEVFLOW_ALERT_WEBHOOK: `${receiver.url}/fail` });
  assert.equal(failed.ok, false);
  assert.match(failed.results[0].detail, /HTTP 500/);
  const none = await sendAlert({ title: 'x', message: 'y' }, {});
  assert.equal(none.ok, false);
  assert.equal(none.results[0].channel, 'none');
});

test('monitor evaluates health, disk, failed jobs and TTS degradation with dedupe/cooldown', () => {
  const now = Date.parse('2026-12-18T12:00:00.000Z');
  const snapshot = {
    health: { ok: true, status: 200, body: { ok: true, tts: { edge: true, local: { available: true, provider: 'espeak' }, runtime: { degraded: true, provider: 'espeak', attempts: 2, retries: 1, reason: 'edge down', at: new Date(now - 60000).toISOString() } } } },
    disk: { freeBytes: 4 * 1024 ** 3, totalBytes: 100 * 1024 ** 3, freePercent: 4 },
    failedJobs: [{ id: 'job_bad', projectId: 'prj_1', stage: '配音合成', error: 'boom' }],
    tts: { edge: true, local: { available: true, provider: 'espeak' }, runtime: { degraded: true, provider: 'espeak', attempts: 2, retries: 1, reason: 'edge down', at: new Date(now - 60000).toISOString() } },
  };
  const first = evaluateChecks(snapshot, {}, now, { diskFreeGb: 5, diskFreePercent: 3 });
  const keys = first.alerts.map((alert) => alert.key);
  assert.ok(keys.includes('disk'));
  assert.ok(keys.includes('job:job_bad'));
  assert.ok(keys.includes('tts-degraded'));
  assert.equal(first.checks.health, true);
  assert.equal(first.checks.failedJobs, 1);
  assert.equal(first.checks.tts.degraded, true);

  // second run within cooldown: no duplicate disk/tts/job alert
  const second = evaluateChecks(snapshot, first.nextState, now + 60_000, { diskFreeGb: 5, diskFreePercent: 3 });
  assert.deepEqual(second.alerts, []);

  // a new failed job still alerts; health failure alerts
  const third = evaluateChecks(
    { ...snapshot, health: { ok: false, status: 503, body: { ok: false }, error: 'HTTP 503' }, failedJobs: [{ id: 'job_new', projectId: 'prj_2', stage: '合成', error: 'oops' }] },
    first.nextState,
    now + 120_000,
    { diskFreeGb: 5, diskFreePercent: 3 },
  );
  assert.ok(third.alerts.some((alert) => alert.key === 'health'));
  assert.ok(third.alerts.some((alert) => alert.key === 'job:job_new'));
});

test('monitor dry-run does not send alerts and runMonitor delivers via configured webhook', async () => {
  const receiver = await startReceiver((req, res) => {
    res.writeHead(200, { 'Content-Type': 'application/json' });
    res.end('{"ok":true}');
  });
  const now = Date.now();
  const snapshot = {
    health: { ok: true, status: 200, body: { ok: true, tts: { edge: true, local: { available: true } } } },
    disk: { freeBytes: 100 * 1024 ** 3, totalBytes: 200 * 1024 ** 3, freePercent: 50 },
    failedJobs: [{ id: 'job_cli', projectId: 'prj_cli', stage: '渲染', error: 'simulated failure' }],
    tts: { edge: true, local: { available: true } },
  };
  const stateFileA = path.join(os.tmpdir(), `devflow-test-monitor-${process.pid}-${Date.now()}-a.json`);
  const stateFileB = path.join(os.tmpdir(), `devflow-test-monitor-${process.pid}-${Date.now()}-b.json`);
  const dry = await runMonitor({
    snapshot,
    now,
    send: false,
    env: { DEVFLOW_ALERT_WEBHOOK: `${receiver.url}/hook` },
    stateFile: stateFileA,
  });
  assert.equal(dry.dryRun, true);
  assert.equal(dry.alerts.length, 1);
  assert.equal(receiver.requests.length, 0);

  const sent = await runMonitor({
    snapshot,
    now: now + 1000,
    send: true,
    env: { DEVFLOW_ALERT_WEBHOOK: `${receiver.url}/hook` },
    stateFile: stateFileB,
  });
  assert.equal(sent.ok, true);
  assert.equal(sent.deliveries[0].delivered, true);
  assert.equal(receiver.requests.length, 1);
  assert.match(receiver.requests[0].body, /job_cli/);
  for (const file of [stateFileA, stateFileB]) {
    if (fs.existsSync(file)) fs.rmSync(file, { force: true });
  }
});

test('offsite helpers parse env, rotate names and extract gh token', () => {
  const env = parseEnvText('# comment\nexport DEVFLOW_BACKUP_PASSPHRASE="abc=123"\nDEVFLOW_AUTH_USER=\'admin\'\nEMPTY=\n');
  assert.equal(env.DEVFLOW_BACKUP_PASSPHRASE, 'abc=123');
  assert.equal(env.DEVFLOW_AUTH_USER, 'admin');
  assert.equal(env.EMPTY, '');
  const names = ['devflow-backup-20261218-010000.tar.gz.enc', 'devflow-backup-20261217-010000.tar.gz.enc', 'manifest.json', 'devflow-backup-20261218-020000.tar.gz.enc'];
  assert.deepEqual(rotateBackupNames(names, 2), ['devflow-backup-20261218-010000.tar.gz.enc', 'devflow-backup-20261218-020000.tar.gz.enc']);
  assert.equal(extractGithubToken('github.com:\n    oauth_token: gho_abc123\n    user: test\n'), 'gho_abc123');
  assert.equal(extractGithubToken('github.com:\n  token: ghp_xyz789\n'), 'ghp_xyz789');
  assert.equal(extractGithubToken('nothing'), '');
});

test('offsite backup reuses cloned git objects with an orphan bounded snapshot and longer upload timeouts', () => {
  const cloned = snapshotGitSteps({ cloned: true, encryptedName: 'devflow-backup-20261222-000000.tar.gz.enc' });
  const clonedCommands = [...cloned.prepare, ...cloned.finalize].map(([cmd, args]) => `${cmd} ${args.join(' ')}`);
  assert.ok(clonedCommands.some((line) => line === 'checkout --orphan backup-snapshot'), 'keeps cloned object DB and switches to orphan snapshot');
  assert.ok(clonedCommands.some((line) => line === 'push --force origin backup-snapshot:main'), 'force-pushes bounded orphan snapshot to main');
  assert.equal(clonedCommands.some((line) => line.startsWith('init ') || line.startsWith('remote add')), false, 'cloned path must not re-init a fresh repo');
  const fallback = snapshotGitSteps({ cloned: false, encryptedName: 'devflow-backup-20261222-000000.tar.gz.enc' });
  const fallbackCommands = [...fallback.prepare, ...fallback.finalize].map(([cmd, args]) => `${cmd} ${args.join(' ')}`);
  assert.ok(fallbackCommands.some((line) => line === 'init -b main'));
  assert.ok(fallbackCommands.some((line) => line === 'remote add origin __REMOTE__'));
  assert.ok(fallbackCommands.some((line) => line === 'push --force origin main'));
  assert.ok(OFFSITE_CLONE_TIMEOUT_MS >= 240000, 'clone timeout covers growing snapshot downloads');
  assert.ok(OFFSITE_PUSH_TIMEOUT_MS >= 300000, 'push timeout gives headroom over old 180s timeout');
});

test('offsite failure output is preserved by deploy.sh and offsite snapshot script keeps error diagnostics', () => {
  const root = path.resolve(path.dirname(new URL(import.meta.url).pathname.replace(/^\/([A-Za-z]:)/, '$1')), '../..');
  const deploySource = fs.readFileSync(path.join(root, 'deploy.sh'), 'utf8');
  assert.match(deploySource, /if ! backup_json=\$\(\/usr\/bin\/node "\$APP_DIR\/scripts\/ops\/offsite-backup\.mjs"[\s\S]*?2>&1\); then/);
  assert.match(deploySource, /offsite backup FAILED: \$\{backup_json\}/);
  const offsiteSource = fs.readFileSync(path.join(root, 'scripts/ops/offsite-backup.mjs'), 'utf8');
  assert.doesNotMatch(offsiteSource, /fs\.rmSync\(path\.join\(cloneDir, '\.git'\)/, 'must not discard cloned git objects');
  assert.match(offsiteSource, /OFFSITE_PUSH_TIMEOUT_MS/);
});

test('offsite archives split below the GitHub 100MB limit, reassemble byte-identically and rotate by base name', () => {
  assert.ok(OFFSITE_PART_MAX_BYTES < 100 * 1024 * 1024, 'part limit stays under GitHub 100MB file limit');
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'devflow-offsite-parts-'));
  try {
    const source = path.join(dir, 'archive.tar.gz.enc');
    const payload = Buffer.alloc(25 * 1024 * 1024 + 123);
    for (let index = 0; index < payload.length; index += 1) payload[index] = (index * 31 + 7) % 251;
    fs.writeFileSync(source, payload);
    const parts = splitFileIntoParts(source, path.join(dir, 'parts'), 'devflow-backup-20261222-060000.tar.gz.enc', 10 * 1024 * 1024);
    assert.equal(parts.length, 3);
    assert.deepEqual(parts.map((part) => part.name), [
      'devflow-backup-20261222-060000.tar.gz.enc.part001',
      'devflow-backup-20261222-060000.tar.gz.enc.part002',
      'devflow-backup-20261222-060000.tar.gz.enc.part003',
    ]);
    for (const part of parts) {
      assert.ok(part.bytes <= 10 * 1024 * 1024);
      assert.match(part.sha256, /^[0-9a-f]{64}$/);
    }
    const assembled = path.join(dir, 'restored.enc');
    assembleParts(parts.map((part) => part.path), assembled);
    assert.ok(fs.readFileSync(assembled).equals(payload), 'reassembled archive matches original bytes');

    const small = path.join(dir, 'small.enc');
    fs.writeFileSync(small, Buffer.from('small-archive'));
    const single = splitFileIntoParts(small, path.join(dir, 'single'), 'devflow-backup-20261222-070000.tar.gz.enc', 1024);
    assert.equal(single.length, 1);
    assert.equal(single[0].name, 'devflow-backup-20261222-070000.tar.gz.enc');
    assert.equal(fs.readFileSync(single[0].path, 'utf8'), 'small-archive');

    const names = [
      ...parts.map((part) => part.name),
      'devflow-backup-20261221-060000.tar.gz.enc',
      'devflow-backup-20261220-060000.tar.gz.enc',
      'manifest.json',
    ];
    assert.deepEqual(rotateBackupNames(names, 2), [
      'devflow-backup-20261221-060000.tar.gz.enc',
      'devflow-backup-20261222-060000.tar.gz.enc',
    ]);
    assert.equal(backupArchiveBase(parts[0].name), 'devflow-backup-20261222-060000.tar.gz.enc');
    assert.deepEqual(backupPartFileName(names, 'devflow-backup-20261222-060000.tar.gz.enc'), parts.map((part) => part.name));
  } finally {
    fs.rmSync(dir, { recursive: true, force: true, maxRetries: 5, retryDelay: 50 });
  }
});
