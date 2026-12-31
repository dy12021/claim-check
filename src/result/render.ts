import type { AnalysisRecord, Verdict } from '../shared/types';
import { recordState } from '../shared/records';
import { SEARCH_LABELS, searchStatus, searchSummary } from '../shared/search-status';
import { el, escapeHtml, fmtTime, safeUrl } from '../ui/dom';
const VERDICT_LABEL: Record<Verdict, string> = { likely_true: '大概率成立', likely_false: '可能有误', uncertain: '证据不足，无法判定' };
const CLASSES = { likely_true: 'true', likely_false: 'false', uncertain: 'uncertain' };
const boxes = ['verdictBox','summaryBox','analysisBox','claimsBox','issuesBox','assumptionsBox','missingBox','supportedBox','challengedBox','notCoveredBox','followUpsBox','sourcesBox','polishMeaningBox','polishRewriteBox','polishToneBox','polishEmotionalBox','polishLeftover'];
function show(id: string, on: boolean): void { el(id).hidden = !on; }
function list(id: string, values: string[]): void {
  show(`${id}Box`, values.length > 0);
  el(id).innerHTML = values.map((value) => `<li>${escapeHtml(value)}</li>`).join('');
}
function points(id: string, values: { point: string; evidence: string }[]): void {
  show(`${id}Box`, values.length > 0);
  el(id).innerHTML = values.map((value) => `<li>${escapeHtml(value.point)}${value.evidence ? `<div class="ev">依据：${escapeHtml(value.evidence)}</div>` : ''}</li>`).join('');
}
export function renderRecord(record: AnalysisRecord): void {
  boxes.forEach((id) => show(id, false));
  const polish = record.kind === 'polish';
  const state = recordState(record);
  el('reportLayout').hidden = false;
  el('subtitle').textContent = polish ? '美化表达' : '分析报告';
  el('reportKind').textContent = polish ? 'EXPRESSION / REWRITTEN' : 'ANALYSIS / EVIDENCE';
  el('reportTitle').textContent = polish ? '留下立场，把话说清楚。' : '把观点，放回证据里。';
  el('reportMeta').textContent = `${fmtTime(record.createdAt)} · ${record.input.text.length} 字 · ${polish ? '美化表达' : '正误分析'}`;
  document.title = `${polish ? '美化表达' : '分析报告'} · ${record.input.text.slice(0, 24)}`;
  el('quote').textContent = record.input.text;
  const source = safeUrl(record.input.pageUrl);
  const sourceLink = el<HTMLAnchorElement>('quoteSrc'); sourceLink.hidden = !source;
  sourceLink.href = source; sourceLink.textContent = source ? `原文出处 ↗ ${new URL(source).hostname}` : '';
  const retrieval = searchStatus(record);
  const searchSkipped = !polish && ['disabled','skipped','failed','not_run','unknown'].includes(retrieval);
  const stages = polish ? ['美化表达'] : ['解析论证结构',SEARCH_LABELS[retrieval],'综合判断'];
  let active = polish ? 0 : record.stage === 'judging' ? 2 : record.stage === 'searching' ? 1 : 0;
  if (!record.stage && record.pass1) active = 2;
  el('progress').innerHTML = stages.map((label,index) => {
    const skipped = index === 1 && searchSkipped;
    const done = !skipped && (state === 'done' || index < active);
    return `<li class="${skipped ? 'skipped' : done ? 'complete' : index === active ? 'active' : ''}"${index === active && state === 'pending' ? ' aria-current="step"' : ''}><span class="progress-dot">${skipped ? '—' : done ? '✓' : index + 1}</span>${label}</li>`;
  }).join('');
  el('progressNote').textContent = state === 'done' ? '处理完成，结果已保存在本机。' : state === 'pending' ? '可以关闭此页，稍后从历史继续查看。' : '可在修正配置后重新分析。';
  const status = el('status');
  status.hidden = state === 'done'; status.className = `status-box ${state === 'pending' ? 'busy' : 'err'}`;
  status.textContent = state === 'error' ? record.error ?? '处理失败' : state === 'interrupted' ? '这项任务长时间没有完成，可能被浏览器中断。请重新分析。' : polish ? '美化中…正在保留原意，调整情绪化表达。' : `${stages[active]}中…结果将自动更新。`;
  el<HTMLButtonElement>('copyBtn').disabled = state !== 'done';
  el<HTMLButtonElement>('exportBtn').disabled = state === 'pending';
  el('copyBtn').textContent = polish ? '复制改写后文本' : '复制结论';
  el('retryBtn').hidden = state === 'pending';
  if (polish) {
    const result = record.polish;
    if (!result) return;
    for (const [id,value] of [['polishMeaning',result.meaning],['polishRewritten',result.rewritten],['polishTone',result.tone]]) {
      el(id!).textContent = value!; show(id === 'polishRewritten' ? 'polishRewriteBox' : `${id}Box`, !!value);
    }
    if (result.leftover?.length) { el('polishLeftover').textContent = `还有 ${result.leftover.length} 处表达未能替换：${result.leftover.join('、')}。使用前请手动检查。`; show('polishLeftover',true); }
    if (result.emotional.length) { el('polishEmotional').innerHTML = result.emotional.map((item) => `<li><span class="type">${escapeHtml(item.word)}</span>${escapeHtml(item.why)}</li>`).join(''); show('polishEmotionalBox',true); }
    return;
  }
  if (record.pass1?.summary) { el('summary').textContent = record.pass1.summary; show('summaryBox',true); }
  if (record.pass2) {
    const result = record.pass2; const verdict = result.verdict;
    const confidence = Number.isFinite(result.confidence) ? Math.max(0,Math.min(1,result.confidence)) : 0;
    el('verdictBox').dataset['verdict'] = verdict;
    el('verdictLabel').textContent = VERDICT_LABEL[verdict]; el('verdictLabel').className = `verdict-label ${CLASSES[verdict]}`;
    el('verdictConf').textContent = result.evidenceLimited ? '未获取外部资料' : `模型把握程度 ${Math.round(confidence * 100)}%`;
    el('verdictText').textContent = result.verdictText;
    el('verdictMeter').parentElement!.hidden = !!result.evidenceLimited;
    el('verdictMeter').style.width = `${confidence * 100}%`; el('verdictMeter').className = CLASSES[verdict]; show('verdictBox',true);
    if (result.analysis) { el('analysis').textContent = result.analysis; show('analysisBox',true); }
  }
  const claims = record.pass1?.claims ?? [];
  if (claims.length) { el('claims').innerHTML = claims.map((claim) => `<li>${escapeHtml(claim.text)}${record.pass2?.evidenceLimited ? '' : ` <span class="ev">把握：${escapeHtml(claim.confidence)}</span>`}</li>`).join(''); show('claimsBox',true); }
  const issues = record.pass1?.logicIssues ?? [];
  if (issues.length) { el('issues').innerHTML = issues.map((issue) => `<li><span class="type">${escapeHtml(issue.type)}</span>${issue.quote ? `<span class="q">${escapeHtml(issue.quote)}</span>` : ''}${escapeHtml(issue.explanation)}</li>`).join(''); show('issuesBox',true); }
  list('assumptions',record.pass1?.assumptions ?? []); list('missing',record.pass1?.missingEvidence ?? []);
  points('supported',record.pass2?.supported ?? []); points('challenged',record.pass2?.challenged ?? []);
  list('notCovered',record.pass2?.notCovered ?? []); list('followUps',record.pass2?.followUps ?? []);
  const hits = record.search.hits;
  el('sources').innerHTML = hits.map((hit) => {
    const url = safeUrl(hit.url);
    return `<li>${url ? `<a href="${escapeHtml(url)}" target="_blank" rel="noopener noreferrer">${escapeHtml(hit.title)} ↗</a>` : `<span>${escapeHtml(hit.title)}（链接无效）</span>`}<div class="snip">${escapeHtml(hit.snippet)}</div><div class="q-from">检索词：${escapeHtml(hit.query)}</div></li>`;
  }).join('');
  el('sourcesMeta').textContent = searchSummary(record);
  show('sourcesBox', state !== 'pending' || hits.length > 0 || (retrieval !== 'waiting' && retrieval !== 'unknown'));
}
