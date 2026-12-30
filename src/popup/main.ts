import type { Settings } from '../shared/types';
import { call } from '../ui/rpc';
import { el, status, busy, bindConfirm } from '../ui/dom';
import { bindTabs } from '../ui/navigation';
import { collectLlm, fillLlm } from '../ui/llm-form';
import { bindHistory } from '../ui/history';

const history = bindHistory({ list: 'historyList', query: 'historyQuery', kind: 'historyKind', meta: 'historyMeta', onCount: (count) => { el('historyCount').textContent = String(count); } });
const selectTab = bindTabs((tab) => { if (tab === 'history') void history.reload(); });
let settings: Settings | null = null;

async function loadSettings(): Promise<void> {
  const reply = await call<Settings>('GET_SETTINGS');
  if (!reply.ok || !reply.data) { status('workStatus', reply.error ?? '设置读取失败', 'err'); status('status', reply.error ?? '设置读取失败', 'err'); return; }
  settings = reply.data; fillLlm(settings.llm);
  el<HTMLInputElement>('enableSearch').checked = settings.enableSearch;
  el<HTMLSelectElement>('historyLimit').value = String(settings.historyLimit);
  el('setupNote').hidden = !!settings.llm.apiKey;
  el('configBadge').textContent = settings.llm.apiKey ? '已配置' : '待连接';
}
function updateCount(): void { el('charCount').textContent = `${el<HTMLTextAreaElement>('inputText').value.length} / 4000`; }
el('inputText').addEventListener('input', updateCount);
el('exampleBtn').addEventListener('click', () => { el<HTMLTextAreaElement>('inputText').value = '一项研究发现，每天喝咖啡的人工作效率更高，所以只要多喝咖啡就能提高工作效率。'; updateCount(); el('inputText').focus(); });
for (const [id, kind] of [['analyzeBtn', 'verify'], ['polishBtn', 'polish']] as const) {
  el(id).addEventListener('click', () => { void busy(el<HTMLButtonElement>(id), async () => {
    const text = el<HTMLTextAreaElement>('inputText').value.trim();
    if (!text) { status('workStatus', '请先粘贴一段文字。', 'err'); el('inputText').focus(); return; }
    if (text.length > 4000) { status('workStatus', '一次最多处理 4000 字。', 'err'); return; }
    if (settings && !settings.llm.apiKey) { selectTab('settings'); status('status', '先保存 API Key，再开始分析。', 'info'); el('apiKey').focus(); return; }
    status('workStatus', '正在创建任务…');
    const reply = await call('START_ANALYSIS', { input: { text }, kind });
    status('workStatus', reply.ok ? '结果已在新标签页打开，可随时从历史记录继续查看。' : reply.error ?? '任务创建失败', reply.ok ? 'ok' : 'err');
    if (reply.ok) await history.reload();
  }); });
}
el('configForm').addEventListener('input', () => status('status', '有未保存的更改'));
el('configForm').addEventListener('submit', (event) => {
  event.preventDefault(); void busy(el<HTMLButtonElement>('saveBtn'), async () => {
    try {
      const llm = collectLlm(); status('status', '正在保存…');
      const reply = await call('SAVE_SETTINGS', { settings: { llm, enableSearch: el<HTMLInputElement>('enableSearch').checked, historyLimit: Number(el<HTMLSelectElement>('historyLimit').value) } });
      if (!reply.ok) throw new Error(reply.error ?? '保存失败');
      await loadSettings(); status('status', '配置已保存', 'ok');
    } catch (error) { status('status', error instanceof Error ? error.message : '保存失败', 'err'); }
  });
});
el('testBtn').addEventListener('click', () => { void busy(el<HTMLButtonElement>('testBtn'), async () => {
  try {
    const llm = collectLlm(); status('status', '正在测试当前表单，可能需要几十秒…');
    const reply = await call('TEST_LLM', { llm });
    if (!reply.ok) throw new Error(reply.error ?? '测试失败');
    status('status', '连通正常。当前表单尚未保存时，请再点击保存配置。', 'ok');
  } catch (error) { status('status', error instanceof Error ? error.message : '测试失败', 'err'); }
}); });
['enableSearch', 'historyLimit'].forEach((id) => el(id).addEventListener('change', () => status('status', '有未保存的更改')));
el('refreshHistory').addEventListener('click', () => { void history.reload(); });
bindConfirm('clearHistoryBtn', async () => {
  const reply = await call('CLEAR_HISTORY');
  status('historyStatus', reply.ok ? '历史记录已清空' : reply.error ?? '清空失败', reply.ok ? 'ok' : 'err');
  if (reply.ok) await history.reload();
});
void Promise.all([loadSettings(), history.reload()]);
