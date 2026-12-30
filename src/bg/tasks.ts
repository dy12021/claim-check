import { getSettings, pushHistory, updateRecord } from './storage';
import { createLlmClient } from './llm/client';
import { runAnalysis } from './analyze';
import { runPolish } from './polish';
import { MAX_INPUT_CHARS } from '../shared/constants';
import type { AnalysisInput, AnalysisKind, AnalysisRecord } from '../shared/types';

export async function openResult(id: string): Promise<void> {
  await chrome.tabs.create({ url: chrome.runtime.getURL(`src/result/index.html?id=${encodeURIComponent(id)}`) });
}
/** Persist before opening the report so its first read always finds the task. */
export async function startTask(input: AnalysisInput, kind: AnalysisKind): Promise<{ id: string; task: Promise<void> }> {
  if (typeof input?.text !== 'string' || !input.text.trim()) throw new Error('请先输入需要处理的文字。');
  if (input.text.trim().length > MAX_INPUT_CHARS) throw new Error(`一次最多处理 ${MAX_INPUT_CHARS} 字，请缩短后重试。`);
  const settings = await getSettings();
  const id = `cc-${crypto.randomUUID()}`;
  const base: AnalysisRecord = {
    id, kind, createdAt: new Date().toISOString(), input: { ...input, text: input.text.trim() },
    pass1: null, pass2: null, search: { hits: [], queries: [] },
    stage: kind === 'polish' ? 'polishing' : 'parsing', searchEnabled:kind !== 'polish' && settings.enableSearch,
  };
  if (!settings.llm.apiKey) {
    base.error = '还没配置 LLM：请先在设置中填入 API Key 后再试。'; base.stage = 'error';
  }
  await pushHistory(base);
  await openResult(id);
  const task = (async () => {
    if (base.error) return;
    try {
      const client = createLlmClient(settings.llm);
      if (kind === 'polish') {
        const { result, error } = await runPolish(base.input, client);
        await updateRecord({ ...base, polish: result, error, stage: error ? 'error' : 'done' });
      } else {
        const record = await runAnalysis(id, base.input, settings, client, fetch, async (progress) => {
          await updateRecord({ ...progress, kind, createdAt: base.createdAt });
        });
        await updateRecord({ ...record, kind, createdAt: base.createdAt, stage: record.error ? 'error' : 'done' });
      }
    } catch (error) {
      await updateRecord({ ...base, stage: 'error', error: error instanceof Error ? error.message : '任务失败，请重试。' });
    }
  })();
  return { id, task };
}
