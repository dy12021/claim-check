import type { AnalysisKind, AnalysisRecord, Verdict } from '../shared/types';
import { call } from './rpc';
import { el, escapeHtml, fmtTime } from './dom';
export interface HistoryItem {
  id: string; createdAt: string; kind?: AnalysisKind; input: AnalysisRecord['input'];
  error?: string; stage?: AnalysisRecord['stage']; complete?: boolean; verdict?: Verdict; summary?: string;
}
const labels = { likely_true: '大概率成立', likely_false: '可能有误', uncertain: '证据不足' };
export function bindHistory(options: { list: string; query: string; kind: string; meta: string; onCount?: (count: number) => void }): { reload: () => Promise<void> } {
  let records: HistoryItem[] = [];
  let loaded = false;
  const render = () => {
    const query = el<HTMLInputElement>(options.query).value.trim().toLocaleLowerCase();
    const kind = el<HTMLSelectElement>(options.kind).value;
    const filtered = records.filter((record) => (kind === 'all' || (record.kind ?? 'verify') === kind) && `${record.input.text} ${record.summary ?? ''}`.toLocaleLowerCase().includes(query));
    el(options.meta).textContent = loaded ? `共 ${records.length} 条记录${query || kind !== 'all' ? ` · 找到 ${filtered.length} 条` : ''}` : '';
    const container = el(options.list);
    if (!filtered.length) {
      container.innerHTML = `<li class="empty"><div class="empty-symbol" aria-hidden="true">⌕</div>${records.length ? '没有找到匹配记录，试试其他关键词。' : '这里会留住你的思考。<br>提交一段文字，开始第一次分析。'}</li>`;
      return;
    }
    container.innerHTML = filtered.map((record) => {
      const state = record.error ? '处理失败' : record.verdict ? labels[record.verdict] : record.complete ? '已完成' : Date.now() - Date.parse(record.createdAt) > 600000 ? '可能已中断' : '处理中';
      const url = chrome.runtime.getURL(`src/result/index.html?id=${encodeURIComponent(record.id)}`);
      return `<li class="history-item"><a href="${escapeHtml(url)}" target="_blank" rel="noopener"><div class="history-top"><span class="badge badge-accent">${record.kind === 'polish' ? '美化' : '分析'}</span><span class="history-state ${record.error ? 'error' : ''}">${state}</span><time>${fmtTime(record.createdAt)}</time></div><p class="history-title">${escapeHtml(record.input.text)}</p>${record.summary ? `<p class="history-summary">${escapeHtml(record.summary)}</p>` : ''}</a><button class="history-delete" data-delete="${escapeHtml(record.id)}" aria-label="删除这条记录" title="删除这条记录">×</button></li>`;
    }).join('');
    container.querySelectorAll<HTMLButtonElement>('[data-delete]').forEach((button) => {
      let armed = false;
      button.addEventListener('blur', () => { armed = false; button.textContent = '×'; button.classList.remove('armed'); });
      button.addEventListener('click', () => {
        if (!armed) { armed = true; button.textContent = '确认'; button.classList.add('armed'); return; }
        button.disabled = true;
        void call('DELETE_RECORD', { id: button.dataset['delete'] }).then((reply) => {
          if (reply.ok) { records = records.filter((item) => item.id !== button.dataset['delete']); options.onCount?.(records.length); render(); }
          else { button.disabled = false; button.textContent = '重试'; button.title = reply.error ?? '删除失败'; }
        });
      });
    });
  };
  el(options.query).addEventListener('input', render);
  el(options.kind).addEventListener('change', render);
  return { reload: async () => {
    el(options.list).innerHTML = '<li class="empty">正在读取本机记录…</li>';
    const reply = await call<HistoryItem[]>('GET_HISTORY');
    if (!reply.ok) { el(options.list).textContent = reply.error ?? '历史读取失败'; return; }
    records = reply.data ?? []; loaded = true; options.onCount?.(records.length); render();
  } };
}
