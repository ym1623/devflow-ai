#!/usr/bin/env node
/**
 * Alert delivery for VoiceStage operations (T-39).
 *
 * Channels (any configured):
 *  - DEVFLOW_ALERT_NTFY_TOPIC (+ optional DEVFLOW_NTFY_SERVER, default ntfy.sh):
 *    free push notification channel; ops subscribe to the random topic stored
 *    only in the server .env.
 *  - DEVFLOW_ALERT_WEBHOOK: generic JSON webhook (or ntfy URL).
 *  - DEVFLOW_FEISHU_CONFIG: path to an existing Feishu app config JSON
 *    ({app_id, app_secret, default_chat}); reads it read-only inside container.
 *
 * CLI: node scripts/ops/alert.mjs --test [--title ...] [--message ...]
 */
import fs from 'node:fs';
import path from 'node:path';
import process from 'node:process';
import { pathToFileURL } from 'node:url';

export function configuredChannels(env = process.env) {
  const channels = [];
  if (env.DEVFLOW_ALERT_WEBHOOK) channels.push({ type: 'webhook', url: env.DEVFLOW_ALERT_WEBHOOK });
  if (env.DEVFLOW_ALERT_NTFY_TOPIC) {
    channels.push({
      type: 'ntfy',
      topic: env.DEVFLOW_ALERT_NTFY_TOPIC,
      server: String(env.DEVFLOW_NTFY_SERVER || 'https://ntfy.sh').replace(/\/+$/, ''),
    });
  }
  if (env.DEVFLOW_FEISHU_CONFIG && fs.existsSync(env.DEVFLOW_FEISHU_CONFIG)) {
    channels.push({ type: 'feishu', configPath: env.DEVFLOW_FEISHU_CONFIG });
  }
  return channels;
}

async function sendNtfy(fetchImpl, server, topic, title, message, severity) {
  const url = `${server}/${encodeURIComponent(topic)}`;
  const response = await fetchImpl(url, {
    method: 'POST',
    headers: {
      Title: `VoiceStage ${severity === 'critical' ? 'CRITICAL' : 'Alert'}`,
      Priority: severity === 'critical' ? '5' : '3',
      Tags: 'warning',
    },
    body: `${title}\n\n${message}`,
    signal: AbortSignal.timeout(10000),
  });
  if (!response.ok) throw new Error(`HTTP ${response.status}`);
  return `HTTP ${response.status}`;
}

async function sendFeishu(fetchImpl, configPath, title, message) {
  const conf = JSON.parse(fs.readFileSync(configPath, 'utf8'));
  const appId = conf.app_id || conf.appId || '';
  const appSecret = conf.app_secret || conf.appSecret || '';
  const chatId = conf.default_chat || conf.defaultChat || conf.chat_id || '';
  if (!appId || !appSecret || !chatId) throw new Error('feishu config missing app_id/app_secret/default_chat');
  const tokenResponse = await fetchImpl('https://open.feishu.cn/open-apis/auth/v3/tenant_access_token/internal', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ app_id: appId, app_secret: appSecret }),
    signal: AbortSignal.timeout(10000),
  });
  const tokenJson = await tokenResponse.json();
  if (tokenJson.code !== 0 || !tokenJson.tenant_access_token) throw new Error(`feishu token code ${tokenJson.code}`);
  const msgResponse = await fetchImpl('https://open.feishu.cn/open-apis/im/v1/messages?receive_id_type=chat_id', {
    method: 'POST',
    headers: {
      'Content-Type': 'application/json',
      Authorization: `Bearer ${tokenJson.tenant_access_token}`,
    },
    body: JSON.stringify({
      receive_id: String(chatId),
      msg_type: 'text',
      content: JSON.stringify({ text: `[VoiceStage] ${title}\n${message}` }),
    }),
    signal: AbortSignal.timeout(10000),
  });
  const msgJson = await msgResponse.json();
  if (msgJson.code !== 0) throw new Error(`feishu send code ${msgJson.code}: ${String(msgJson.msg || '').slice(0, 80)}`);
  return 'sent';
}

export async function sendAlert({ title, message, severity = 'warning' }, env = process.env, fetchImpl = fetch) {
  const channels = configuredChannels(env);
  if (!channels.length) {
    return { ok: false, results: [{ channel: 'none', ok: false, detail: '未配置告警通道（DEVFLOW_ALERT_NTFY_TOPIC / DEVFLOW_ALERT_WEBHOOK / DEVFLOW_FEISHU_CONFIG）' }] };
  }
  const results = [];
  for (const channel of channels) {
    try {
      if (channel.type === 'ntfy') {
        results.push({ channel: 'ntfy', ok: true, detail: await sendNtfy(fetchImpl, channel.server, channel.topic, title, message, severity) });
      } else if (channel.type === 'webhook') {
        const isNtfy = /(^|\.)ntfy\./i.test(new URL(channel.url).hostname);
        if (isNtfy) {
          const parsed = new URL(channel.url);
          const topic = parsed.pathname.replace(/^\/+/, '');
          const server = `${parsed.protocol}//${parsed.host}`;
          results.push({ channel: 'webhook', ok: true, detail: await sendNtfy(fetchImpl, server, topic, title, message, severity) });
        } else {
          const response = await fetchImpl(channel.url, {
            method: 'POST',
            headers: { 'Content-Type': 'application/json' },
            body: JSON.stringify({ source: 'devflow-ai', title, message, severity, at: new Date().toISOString() }),
            signal: AbortSignal.timeout(10000),
          });
          if (!response.ok) throw new Error(`HTTP ${response.status}`);
          results.push({ channel: 'webhook', ok: true, detail: `HTTP ${response.status}` });
        }
      } else if (channel.type === 'feishu') {
        results.push({ channel: 'feishu', ok: true, detail: await sendFeishu(fetchImpl, channel.configPath, title, message) });
      }
    } catch (error) {
      results.push({ channel: channel.type, ok: false, detail: String(error?.message || error).slice(0, 200) });
    }
  }
  return { ok: results.some((item) => item.ok), results };
}

function arg(name) {
  const index = process.argv.indexOf(name);
  return index >= 0 ? process.argv[index + 1] || '' : '';
}

async function main() {
  const test = process.argv.includes('--test');
  const title = arg('--title') || (test ? 'VoiceStage 告警通道测试' : 'VoiceStage 告警');
  const message = arg('--message') || (test
    ? `告警通道联调成功；时间：${new Date().toISOString()}；本消息由 scripts/ops/alert.mjs --test 触发。`
    : '运维事件通知');
  const severity = arg('--severity') || (test ? 'info' : 'warning');
  const result = await sendAlert({ title, message, severity });
  console.log(JSON.stringify({ ok: result.ok, title, results: result.results }));
  process.exit(result.ok ? 0 : 1);
}

if (process.argv[1] && pathToFileURL(path.resolve(process.argv[1])).href === import.meta.url) {
  await main();
}
