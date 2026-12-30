import type { LlmConfig } from './types';
export function validateLlm(config: LlmConfig, hasSavedKey: boolean): string | null {
  try {
    const url = new URL(config.baseUrl);
    if (!['http:', 'https:'].includes(url.protocol) || url.username || url.password || url.search || url.hash) throw new Error();
  } catch { return '请填写完整的 http(s) API 地址，不要包含密码、参数或 #。'; }
  if (!config.model.trim()) return '请填写模型名称。';
  if (!config.apiKey.trim() && !hasSavedKey) return '请填写 API Key。';
  if (!Number.isInteger(config.maxTokens) || config.maxTokens! < 256 || config.maxTokens! > 1048576) return '输出 token 请输入 256–1048576 之间的整数。';
  return null;
}
