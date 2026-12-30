import type { AnalysisRecord } from './types';
export function recordState(record: AnalysisRecord, now = Date.now()): 'done' | 'error' | 'pending' | 'interrupted' {
  if (record.error) return 'error';
  if (record.kind === 'polish' ? !!record.polish : !!record.pass2) return 'done';
  const created = Date.parse(record.createdAt);
  return !Number.isFinite(created) || now - created > 10 * 60 * 1000 ? 'interrupted' : 'pending';
}
