import { beforeEach,describe,it,expect,vi } from 'vitest';
import { pushHistory,updateRecord,deleteRecord,getHistory,clearHistory,saveSettings,defaultSettings } from '../../src/bg/storage';
import { handleMessage } from '../../src/bg/router';
import { recordState } from '../../src/shared/records';
import type { AnalysisRecord } from '../../src/shared/types';
const complete = vi.fn(async () => 'ok');
vi.mock('../../src/bg/llm/client', () => ({ createLlmClient:vi.fn(() => ({ complete })) }));
let store: Record<string,unknown>;
beforeEach(() => {
  store = {}; complete.mockClear();
  vi.stubGlobal('chrome',{ runtime:{ getURL:(path: string) => `chrome-extension://unit/${path}` },tabs:{ create:vi.fn(async () => ({})) },storage:{ local:{
    get:(keys: string[],callback: (value: Record<string,unknown>) => void) => callback(Object.fromEntries(keys.filter((key) => key in store).map((key) => [key,structuredClone(store[key])]))),
    set:(data: Record<string,unknown>,callback: () => void) => { Object.assign(store,structuredClone(data)); callback(); },
    remove:(keys: string[],callback: () => void) => { keys.forEach((key) => delete store[key]); callback(); },
  } } });
});
function record(id: string): AnalysisRecord { return { id,createdAt:new Date().toISOString(),input:{ text:id },pass1:null,pass2:null,search:{ hits:[],queries:[] } }; }
describe('history updates under concurrent tasks', () => {
  it('retains all concurrently created records',async () => { await Promise.all(['a','b','c'].map((id) => pushHistory(record(id)))); expect((await getHistory()).map((item) => item.id)).toEqual(['c','b','a']); });
  it('does not resurrect a deleted running record',async () => { const pending = record('a'); await pushHistory(pending); await deleteRecord('a'); await updateRecord({ ...pending,error:'failed' }); expect(await getHistory()).toEqual([]); });
  it('does not resurrect a task after clearing history',async () => { const pending = record('a'); await pushHistory(pending); await clearHistory(); await updateRecord(pending); expect(await getHistory()).toEqual([]); });
  it('honors configured retention limits',async () => { await saveSettings({ ...defaultSettings(),historyLimit:10 }); await Promise.all(Array.from({ length:15 },(_,index) => pushHistory(record(String(index))))); expect(await getHistory()).toHaveLength(10); });
  it('keeps chronological position while saving progress',async () => { await pushHistory(record('a')); await pushHistory(record('b')); await updateRecord({ ...record('a'),stage:'judging' }); expect((await getHistory()).map((item) => item.id)).toEqual(['b','a']); });
});
describe('configuration and manual task routes', () => {
  const configured = async () => saveSettings({ ...defaultSettings(),llm:{ ...defaultSettings().llm,apiKey:'unit-key',useMaxCompletionTokens:true } });
  it('never returns the stored secret',async () => { await configured(); const reply = await handleMessage({ type:'GET_SETTINGS' }); expect(JSON.stringify(reply)).not.toContain('unit-key'); expect((reply.data as { llm:{ apiKey:string } }).llm.apiKey).toBe('***'); });
  it('preserves a saved key and provider flags while explicitly unsetting reasoning',async () => { await configured(); expect((await handleMessage({ type:'SAVE_SETTINGS',payload:{ settings:{ llm:{ apiKey:'',reasoningEffort:null } } } })).ok).toBe(true); const saved = store['settings'] as { llm:Record<string,unknown> }; expect(saved.llm['apiKey']).toBe('unit-key'); expect(saved.llm['reasoningEffort']).toBeNull(); expect(saved.llm['useMaxCompletionTokens']).toBe(true); });
  it('tests unsaved input using the stored key without persisting',async () => { await configured(); const reply = await handleMessage({ type:'TEST_LLM',payload:{ llm:{ model:'draft-model',apiKey:'' } } }); expect(reply.ok).toBe(true); expect(complete).toHaveBeenCalled(); expect((store['settings'] as { llm:{ model:string } }).llm.model).not.toBe('draft-model'); });
  it('rejects an unsafe API URL before saving',async () => { await configured(); expect((await handleMessage({ type:'SAVE_SETTINGS',payload:{ settings:{ llm:{ baseUrl:'javascript:alert(1)' } } } })).ok).toBe(false); });
  it('rejects missing text and oversized manual input',async () => { for (const text of ['', 'x'.repeat(4001)]) expect((await handleMessage({ type:'START_ANALYSIS',payload:{ input:{ text } } })).ok).toBe(false); expect(await getHistory()).toEqual([]); });
  it('stores an actionable no-key failure and opens its report',async () => { const reply = await handleMessage({ type:'START_ANALYSIS',payload:{ input:{ text:'example' },kind:'verify' } }); expect(reply.ok).toBe(true); expect((await getHistory())[0]?.error).toContain('API Key'); expect(chrome.tabs.create).toHaveBeenCalled(); });
});
describe('legacy and interrupted task state', () => {
  it('keeps polling after the first phase completes', () => { expect(recordState({ ...record('a'),stage:'judging' })).toBe('pending'); });
  it('stops an abandoned task after ten minutes', () => { const abandoned = { ...record('a'),createdAt:new Date(Date.now()-11*60*1000).toISOString() }; expect(recordState(abandoned)).toBe('interrupted'); });
  it('recognizes completed legacy polish records', () => { expect(recordState({ ...record('a'),kind:'polish',polish:{ meaning:'m',rewritten:'r',tone:'t',emotional:[] } })).toBe('done'); });
});
