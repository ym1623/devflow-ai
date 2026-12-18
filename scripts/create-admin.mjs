#!/usr/bin/env node
/**
 * Create or reset a VoiceStage user from the command line (ops recovery path).
 *
 *   node scripts/create-admin.mjs --username admin --password 'StrongPass123' --role admin
 *   node scripts/create-admin.mjs --username admin --reset --password-env NEW_ADMIN_PASSWORD
 *   DEVFLOW_ADMIN_PASSWORD='StrongPass123' node scripts/create-admin.mjs --username admin --reset
 *
 * Passwords are hashed with scrypt before storage; terminal output never echoes
 * the password. The database is opened through the normal migration path.
 */
import process from 'node:process';
import { AuthError, createUser, getUserByUsername, updateUser } from '../backend/src/auth.ts';
import { DB_FILE } from '../backend/src/config.ts';

function arg(name) {
  const index = process.argv.indexOf(name);
  return index >= 0 ? process.argv[index + 1] || '' : '';
}
const hasFlag = (name) => process.argv.includes(name);

const username = String(arg('--username') || '').trim().toLowerCase();
const role = String(arg('--role') || 'admin').trim();
const displayName = arg('--display-name') || '';
const passwordEnv = arg('--password-env');
const password = arg('--password')
  || (passwordEnv ? process.env[passwordEnv] : '')
  || process.env.DEVFLOW_ADMIN_PASSWORD
  || process.env.DEVFLOW_BOOTSTRAP_ADMIN_PASS
  || '';
const reset = hasFlag('--reset') || hasFlag('--reset-password');

if (!username) {
  console.error('用法：node scripts/create-admin.mjs --username <name> [--password <pwd> | --password-env <VAR>] [--role admin|editor|viewer] [--reset]');
  console.error('也支持环境变量 DEVFLOW_ADMIN_PASSWORD，避免密码出现在命令行历史中。');
  process.exit(1);
}
if (!password) {
  console.error('缺少密码：使用 --password-env <VAR> 或设置 DEVFLOW_ADMIN_PASSWORD 环境变量。');
  process.exit(1);
}

try {
  const existing = getUserByUsername(username);
  if (existing) {
    if (!reset) {
      console.error(`用户 ${username} 已存在；如需重置密码或角色，请加 --reset。`);
      process.exit(1);
    }
    const user = await updateUser(existing.id, {
      password,
      role,
      status: 'active',
      ...(displayName ? { displayName } : {}),
    });
    console.log(JSON.stringify({ ok: true, action: 'updated', username, role: user?.role, db: DB_FILE }));
  } else {
    const user = await createUser({ username, password, role, displayName: displayName || username });
    console.log(JSON.stringify({ ok: true, action: 'created', username, role: user.role, db: DB_FILE }));
  }
} catch (error) {
  const message = error instanceof AuthError ? error.message : `创建/重置失败：${(error && error.message) || error}`;
  console.error(`[create-admin] ${message}`);
  process.exit(1);
}
