import type { LlmConfig } from '../shared/types';
import { el } from './dom';
import { validateLlm } from '../shared/llm-config';
let hasSavedKey = false;
export type ConfigView = Omit<LlmConfig, 'apiKey'> & { apiKey?: string; hasKey?: boolean };
export function fillLlm(config: ConfigView | null): void {
  hasSavedKey = !!(config?.hasKey || config?.apiKey);
  if (config) {
    el<HTMLSelectElement>('provider').value = config.provider;
    el<HTMLInputElement>('baseUrl').value = config.baseUrl;
    el<HTMLInputElement>('model').value = config.model;
    el<HTMLInputElement>('maxTokens').value = String(config.maxTokens ?? 8192);
    el<HTMLSelectElement>('reasoningEffort').value = config.reasoningEffort ?? '';
  }
  el<HTMLInputElement>('apiKey').value = '';
  el('keyState').textContent = hasSavedKey ? 'Key 已保存在本机；留空可沿用。' : '尚未配置 Key，仅保存在此浏览器。';
}
export function collectLlm(): LlmConfig {
  const config: LlmConfig = {
    provider: el<HTMLSelectElement>('provider').value as LlmConfig['provider'],
    baseUrl: el<HTMLInputElement>('baseUrl').value.trim().replace(/\/+$/, ''),
    model: el<HTMLInputElement>('model').value.trim(),
    apiKey: el<HTMLInputElement>('apiKey').value.trim(),
    maxTokens: Number(el<HTMLInputElement>('maxTokens').value),
    reasoningEffort: (el<HTMLSelectElement>('reasoningEffort').value || null) as LlmConfig['reasoningEffort'],
    timeoutMs: 120000,
  };
  const error = validateLlm(config, hasSavedKey);
  if (error) throw new Error(error);
  return config;
}
