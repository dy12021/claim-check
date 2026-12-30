import { getSettings, saveSettings, getRecord, getHistory, clearHistory, deleteRecord } from './storage';
import { createLlmClient } from './llm/client';
import { startTask } from './tasks';
import { validateLlm } from '../shared/llm-config';
import type { AnalysisInput, LlmConfig, Settings } from '../shared/types';
export interface Request { type: string; id?: string; payload?: unknown }

function object(value: unknown): Record<string, unknown> {
  return value && typeof value === 'object' && !Array.isArray(value) ? value as Record<string, unknown> : {};
}
function mergeLlm(current: LlmConfig, patch: unknown): LlmConfig {
  const config = { ...current, ...object(patch) } as LlmConfig;
  config.apiKey = config.apiKey?.trim() || current.apiKey;
  config.baseUrl = typeof config.baseUrl === 'string' ? config.baseUrl.trim().replace(/\/+$/, '') : '';
  config.model = typeof config.model === 'string' ? config.model.trim() : '';
  const error = validateLlm(config, false);
  if (error) throw new Error(error);
  if (!['openai', 'anthropic'].includes(config.provider)) throw new Error('不支持的服务商协议。');
  return config;
}
export async function handleMessage(message: Request): Promise<{ id?: string; ok: boolean; data?: unknown; error?: string }> {
  const id = message.id;
  const payload = object(message.payload);
  try {
    switch (message.type) {
      case 'GET_RECORD': return { id, ok: true, data: await getRecord(String(payload['id'] ?? '')) };
      case 'GET_HISTORY': return { id, ok: true, data: (await getHistory()).map((record) => ({
        id: record.id, createdAt: record.createdAt, kind: record.kind ?? 'verify',
        input: record.input, stage: record.stage, error: record.error,
        verdict: record.pass2?.verdict, summary: record.pass1?.summary ?? record.polish?.meaning,
        complete: !!(record.pass2 || record.polish),
      })) };
      case 'GET_SETTINGS': {
        const settings = await getSettings();
        return { id, ok: true, data: { ...settings, llm: { ...settings.llm, apiKey: settings.llm.apiKey ? '***' : '' } } };
      }
      case 'SAVE_SETTINGS': {
        const current = await getSettings();
        const patch = object(payload['settings']);
        const next: Settings = {
          ...current, llm: mergeLlm(current.llm, patch['llm']),
          enableSearch: typeof patch['enableSearch'] === 'boolean' ? patch['enableSearch'] : current.enableSearch,
          historyLimit: [10, 20, 30].includes(Number(patch['historyLimit'])) ? Number(patch['historyLimit']) : current.historyLimit,
        };
        await saveSettings(next); return { id, ok: true, data: { saved: true } };
      }
      case 'TEST_LLM': {
        const current = await getSettings();
        const llm = mergeLlm(current.llm, payload['llm']);
        const output = await createLlmClient(llm).complete('回复「ok」两个字即可。', { maxTokens: 2000 });
        return { id, ok: true, data: { output } };
      }
      case 'START_ANALYSIS': {
        const input = object(payload['input']) as unknown as AnalysisInput;
        const kind = payload['kind'] ?? 'verify';
        if (kind !== 'verify' && kind !== 'polish') throw new Error('不支持的任务类型。');
        const started = await startTask(input, kind);
        void started.task.catch(() => { /* Failure is persisted by the task itself. */ });
        return { id, ok: true, data: { id: started.id } };
      }
      case 'DELETE_RECORD':
        if (typeof payload['id'] !== 'string' || !payload['id']) throw new Error('缺少记录 id。');
        await deleteRecord(payload['id']); return { id, ok: true, data: { deleted: true } };
      case 'CLEAR_HISTORY': await clearHistory(); return { id, ok: true, data: { cleared: true } };
      default: return { id, ok: false, error: '不支持的操作，请刷新扩展后重试。' };
    }
  } catch (error) {
    return { id, ok: false, error: error instanceof Error ? error.message : '操作失败，请重试。' };
  }
}
