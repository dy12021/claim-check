import type { AnalysisRecord } from '../shared/types';
import { recordState } from '../shared/records';
import { buildPlainText } from './plaintext';
import { renderRecord } from './render';
import { call } from '../ui/rpc';
import { el, busy, status, downloadText } from '../ui/dom';
import { bindHistory } from '../ui/history';
export { buildPlainText };
let current: AnalysisRecord | null = null;
let timer: ReturnType<typeof setTimeout> | undefined;
const recordId = new URLSearchParams(location.search).get('id');
const history = bindHistory({ list:'history', query:'historyQuery', kind:'historyKind', meta:'historyMeta' });
async function toggleHistory(open: boolean): Promise<void> {
  el('historyBox').hidden = !open; el('historyBtn').setAttribute('aria-expanded',String(open));
  if (open) { await history.reload(); el('historyQuery').focus(); }
}
el('historyBtn').addEventListener('click', () => { void toggleHistory(el('historyBox').hidden); });
el('closeHistory').addEventListener('click', () => { void toggleHistory(false); });
async function copy(text: string): Promise<void> {
  if (!text) return;
  try { await navigator.clipboard.writeText(text); status('actionStatus','已复制到剪贴板','ok'); }
  catch { status('actionStatus','复制失败，请选择页面中的文本手动复制。','err'); }
}
el('copyBtn').addEventListener('click', () => { if (current) void copy(current.kind === 'polish' ? current.polish?.rewritten ?? '' : buildPlainText(current)); });
el('copyRewritten').addEventListener('click', () => { if (current) void copy(current.polish?.rewritten ?? ''); });
el('exportBtn').addEventListener('click', () => { if (current) { downloadText(buildPlainText(current), `claim-check-${current.kind ?? 'verify'}-${current.createdAt.slice(0,10)}.txt`); status('actionStatus','报告已导出','ok'); } });
el('retryBtn').addEventListener('click', () => { void busy(el<HTMLButtonElement>('retryBtn'),async () => {
  if (!current) return;
  status('actionStatus','正在创建新任务…');
  const reply = await call('START_ANALYSIS',{ input:current.input, kind:current.kind ?? 'verify' });
  status('actionStatus',reply.ok ? '新任务已在新标签页打开。' : reply.error ?? '重新分析失败',reply.ok ? 'ok' : 'err');
}); });
async function tick(): Promise<void> {
  if (!recordId) return;
  const reply = await call<AnalysisRecord | null>('GET_RECORD',{ id:recordId });
  if (!reply.ok || !reply.data) {
    el('status').hidden = false; el('status').className = 'status-box err';
    el('status').textContent = reply.ok ? '这条记录已被清理，可从历史记录中查看其他分析。' : reply.error ?? '读取失败，请刷新页面重试。';
    el<HTMLButtonElement>('copyBtn').disabled = true; el<HTMLButtonElement>('exportBtn').disabled = true;
    if (reply.ok) { current = null; el('reportLayout').hidden = true; el('retryBtn').hidden = true; }
    else timer = setTimeout(() => { void tick(); },5000);
    return;
  }
  current = reply.data; renderRecord(current);
  if (recordState(current) === 'pending') timer = setTimeout(() => { void tick(); },1500);
}
if (recordId) void tick();
else {
  el('reportTitle').textContent = '留住每一次认真判断。';
  el('reportMeta').textContent = '浏览本机保存的分析，继续核对观点与证据。';
  el('reportKind').textContent = 'YOUR READING NOTES';
  void toggleHistory(true);
}
window.addEventListener('pagehide', () => clearTimeout(timer));
