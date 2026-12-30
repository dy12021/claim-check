import { STORAGE_KEYS, MAX_HISTORY } from '../shared/constants';
import type { AnalysisRecord, LlmConfig, Settings } from '../shared/types';

/**
 * chrome.storage.local 的 Promise 包装。
 *
 * 只用 local 不用 sync：sync 会把数据同步到 Google 账号，
 * 与「Key 和历史只存在本机」的承诺冲突。
 */

function promisify<T>(fn: (cb: (v: T) => void) => void): Promise<T> {
  return new Promise((resolve, reject) => fn((value) => {
    const error = chrome.runtime?.lastError;
    if (error) reject(new Error('本机存储读写失败，请检查浏览器存储空间。'));
    else resolve(value);
  }));
}

/** 读一个键。读不到（undefined）或存的是 null 时返回 fallback。 */
export async function getJson<T>(key: string, fallback: T): Promise<T> {
  const res = await promisify<Record<string, unknown>>((cb) =>
    chrome.storage.local.get([key], cb),
  );
  const v = res[key];
  return v === undefined || v === null ? fallback : (v as T);
}

/** 写一个键。 */
export async function setJson(key: string, value: unknown): Promise<void> {
  await promisify<boolean>((cb) =>
    chrome.storage.local.set({ [key]: value }, () => cb(true)),
  );
}

/** 删一个键。 */
export async function removeKey(key: string): Promise<void> {
  await promisify<boolean>((cb) =>
    chrome.storage.local.remove([key], () => cb(true)),
  );
}

/** 默认设置。Key 是空的——用户必须自己填。 */
export function defaultSettings(): Settings {
  return {
    llm: {
      provider: 'openai',
      baseUrl: 'https://api.minimax.cn/v1',
      apiKey: '',
      model: 'MiniMax-M3.1-Flash',
      timeoutMs: 120000,
      maxTokens: 8192,
      reasoningEffort: 'low',
    },
    enableSearch: true,
    maxSearchResults: 8,
    historyLimit: MAX_HISTORY,
  };
}

/** 读设置。存量可能只有部分字段，所以和默认值合并。 */
export async function getSettings(): Promise<Settings> {
  const saved = await getJson<Partial<Settings>>(STORAGE_KEYS.settings, {});
  const base = defaultSettings();
  return {
    ...base,
    ...saved,
    llm: { ...base.llm, ...(saved.llm ?? {}) },
  };
}

/** 存设置（整体覆盖）。 */
export async function saveSettings(settings: Settings): Promise<void> {
  await setJson(STORAGE_KEYS.settings, settings);
}

/** 只拿 LLM 配置（内部用，不给 popup —— popup 拿到明文 Key 也没必要）。 */
export async function getLlmConfig(): Promise<LlmConfig | null> {
  const s = await getSettings();
  return s.llm.apiKey ? s.llm : null;
}

/** 分析历史（新的在前）。 */
export async function getHistory(): Promise<AnalysisRecord[]> {
  return getJson<AnalysisRecord[]>(STORAGE_KEYS.history, []);
}

/** Serialize read/modify/write operations so concurrent tasks cannot overwrite each other. */
let historyQueue: Promise<void> = Promise.resolve();
function mutateHistory(change: (records: AnalysisRecord[]) => AnalysisRecord[]): Promise<void> {
  const operation = historyQueue.then(async () => {
    const records = await getHistory();
    const settings = await getSettings();
    const limit = Math.min(MAX_HISTORY, Math.max(1, settings.historyLimit || MAX_HISTORY));
    await setJson(STORAGE_KEYS.history, change(records).slice(0, limit));
  });
  historyQueue = operation.catch(() => {});
  return operation;
}
export async function pushHistory(record: AnalysisRecord): Promise<void> {
  await mutateHistory((records) => [record, ...records.filter((item) => item.id !== record.id)]);
}
/** Updates do not resurrect records the user deleted while a task was running. */
export async function updateRecord(record: AnalysisRecord): Promise<void> {
  await mutateHistory((records) => records.map((item) => item.id === record.id ? record : item));
}
export async function deleteRecord(id: string): Promise<void> {
  await mutateHistory((records) => records.filter((item) => item.id !== id));
}

/** 按 id 取一条分析。 */
export async function getRecord(id: string): Promise<AnalysisRecord | null> {
  const history = await getHistory();
  return history.find((r) => r.id === id) ?? null;
}

/** 清空历史（不动设置与 Key）。 */
export async function clearHistory(): Promise<void> {
  await mutateHistory(() => []);
}
