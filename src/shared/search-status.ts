import type { AnalysisRecord, SearchOutcome } from './types';
import { recordState } from './records';

type Status = SearchOutcome['status'] | 'waiting' | 'not_run' | 'unknown';

export function searchStatus(record: AnalysisRecord): Status {
  if (record.search.outcome) return record.search.outcome.status;
  // The prior UI persisted opt-out explicitly, so that one legacy case is known.
  if (record.searchEnabled === false) return 'disabled';
  if (recordState(record) === 'pending') return 'waiting';
  if (record.searchEnabled === true && record.error && !record.pass1) return 'not_run';
  return 'unknown';
}

export const SEARCH_LABELS: Record<Status, string> = {
  disabled: '深度搜索已关闭',
  skipped: '未生成有效检索词',
  empty: '检索成功，但未获取到可用资料',
  partial: '检索部分成功',
  failed: '检索失败',
  success: '检索成功',
  waiting: '检索相关资料',
  not_run: '处理提前结束，未开始检索',
  unknown: '旧记录未保存检索状态',
};

/** Shared UI/clipboard wording. Do not infer historical success from hit count. */
export function searchSummary(record: AnalysisRecord): string {
  const status = searchStatus(record);
  const outcome = record.search.outcome;
  const hitCount = record.search.hits.length;
  if (status === 'waiting') return '等待检索结果。';
  if (status === 'disabled' || status === 'skipped' || status === 'not_run') return SEARCH_LABELS[status] + '，本次未检索外部资料。';
  if (status === 'unknown') {
    return SEARCH_LABELS[status] + `；已保存 ${hitCount} 条资料，无法确认请求执行情况。`
      + (record.search.error ? ` 旧版记录提示：${record.search.error}。` : '');
  }
  const counts = outcome ? `；已尝试 ${outcome.attempted}/${outcome.planned} 条检索词，成功 ${outcome.succeeded}，失败 ${outcome.failed}` : '';
  const remain = outcome && outcome.planned > outcome.attempted ? `，未尝试 ${outcome.planned - outcome.attempted}` : '';
  return SEARCH_LABELS[status] + counts + remain + `；已获取 ${hitCount} 条资料。`
    + (record.search.error ? ` ${record.search.error}。` : '')
    + (!hitCount ? ' 本次无外部资料可供判断。' : '')
    + (record.search.queries.length ? ` 检索词：${record.search.queries.join(' / ')}。` : '');
}
