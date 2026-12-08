import { getSettings } from './settings.ts';

export interface LlmStatus {
  enabled: boolean;
  configured: boolean;
  model: string;
  baseUrl: string;
  reachable?: boolean;
  message?: string;
}

function endpoint(baseUrl: string): string {
  const trimmed = baseUrl.replace(/\/+$/, '');
  return trimmed.endsWith('/chat/completions') ? trimmed : `${trimmed}/chat/completions`;
}

export function llmStatus(): LlmStatus {
  const { llm } = getSettings();
  return {
    enabled: llm.enabled,
    configured: Boolean(llm.enabled && llm.apiKey && llm.baseUrl && llm.model),
    model: llm.model,
    baseUrl: llm.baseUrl,
  };
}

export async function chatJson<T>(system: string, user: string, timeoutMs = 45000): Promise<T> {
  const { llm } = getSettings();
  if (!llm.enabled || !llm.apiKey) throw new Error('LLM 未配置');
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), timeoutMs);
  try {
    const response = await fetch(endpoint(llm.baseUrl), {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        Authorization: `Bearer ${llm.apiKey}`,
      },
      body: JSON.stringify({
        model: llm.model,
        temperature: llm.temperature,
        response_format: { type: 'json_object' },
        messages: [
          { role: 'system', content: system },
          { role: 'user', content: user },
        ],
      }),
      signal: controller.signal,
    });
    if (!response.ok) {
      const text = await response.text().catch(() => '');
      throw new Error(`LLM 请求失败 ${response.status}: ${text.slice(0, 200)}`);
    }
    const payload = (await response.json()) as any;
    const content = payload?.choices?.[0]?.message?.content;
    if (typeof content !== 'string') throw new Error('LLM 返回格式异常');
    return parseJsonLoose<T>(content);
  } finally {
    clearTimeout(timer);
  }
}

export function parseJsonLoose<T>(text: string): T {
  const trimmed = text.trim();
  const fenced = trimmed.match(/```(?:json)?\s*([\s\S]*?)```/);
  const candidate = fenced ? fenced[1] : trimmed;
  try {
    return JSON.parse(candidate) as T;
  } catch {
    const start = candidate.indexOf('{');
    const end = candidate.lastIndexOf('}');
    if (start >= 0 && end > start) {
      return JSON.parse(candidate.slice(start, end + 1)) as T;
    }
    throw new Error('无法解析 LLM 返回的 JSON');
  }
}

export async function testConnection(): Promise<LlmStatus> {
  const status = llmStatus();
  if (!status.configured) {
    return { ...status, reachable: false, message: '请先启用并填写 API Key' };
  }
  try {
    const reply = await chatJson<{ ok: boolean }>(
      '你是连通性测试助手，只返回 JSON。',
      '返回 {"ok": true}，不要任何其他内容。',
      20000,
    );
    return { ...status, reachable: true, message: reply?.ok ? '连接成功' : '已连接（返回格式异常）' };
  } catch (error) {
    return { ...status, reachable: false, message: (error as Error).message };
  }
}
