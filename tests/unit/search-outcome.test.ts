// @vitest-environment jsdom
import { describe, it, expect, vi, beforeEach } from 'vitest';
import { readFileSync } from 'node:fs';
import { runAnalysis } from '../../src/bg/analyze';
import { searchAll } from '../../src/bg/search';
import { buildPlainText } from '../../src/result/plaintext';
import { renderRecord } from '../../src/result/render';
import type { AnalysisRecord, Settings } from '../../src/shared/types';

const EMPTY = '<?xml version="1.0"?><rss version="2.0"><channel><title>Results</title></channel></rss>';
const FOUND = '<rss><channel><item><title>Fixture evidence</title><link>https://example.com/evidence</link><description>summary</description></item></channel></rss>';
const PASS2 = JSON.stringify({verdict:'uncertain', confidence:0.5, verdictText:'证据不足', analysis:'Fixture conclusion'});
const settings: Settings = {enableSearch:true, maxSearchResults:8, historyLimit:30, llm:{provider:'openai',baseUrl:'https://example.com/v1',apiKey:'test', model:'fixture',timeoutMs:1000}};
const request = (statuses: (string | number | Error)[]) => vi.fn(async () => {
  const value = statuses.shift();
  if (value instanceof Error) throw value;
  return new Response(typeof value === 'string' ? value : '', {status:typeof value === 'number' ? value : 200});
});
async function analyze(results: (string | number | Error)[], enabled = true, queries = ['a','b']) {
  const fetch = request(results);
  const responses = [JSON.stringify({kind:'claim',queries}), PASS2];
  const record = await runAnalysis('fixture',{text:'Example claim'}, {...settings,enableSearch:enabled},
    {complete:async () => responses.shift() ?? ''}, fetch);
  return {record,fetch};
}
function visibleSummary(record: AnalysisRecord):string {
  renderRecord(record);
  return document.getElementById('sourcesMeta')!.textContent!;
}
beforeEach(() => { document.body.innerHTML = readFileSync('src/result/index.html','utf8'); });
describe('retrieval outcome follows HTTP success rather than hit count', () => {
  it('valid empty RSS is not an HTTP/network failure', async () => {
    const result = await searchAll(['first','second'], request([EMPTY,EMPTY]));
    expect(result.error).toBeUndefined();
    expect(result.outcome).toEqual({status:'empty',planned:2,attempted:2,succeeded:2,failed:0});
  });
  it('comments outside the RSS root do not turn a valid empty feed into failure', async () => {
    const result=await searchAll(['a'],request(['<?xml version="1.0"?><!-- header --><rss><channel></channel></rss><!-- footer -->']));
    expect(result.outcome.status).toBe('empty');
  });
  it('HTTP failure, transport failure and successful but non-RSS response fail', async () => {
    const result = await searchAll(['a','b','c'],request([503,new Error('offline'),'<html>Oops</html>']));
    expect(result.error).toBeTruthy();
    expect(result.outcome).toEqual({status:'failed',planned:3,attempted:3,succeeded:0,failed:3});
  });
  it('partial success retains hits and counts successful/failed requests separately', async () => {
    const result = await searchAll(['a','b','c'],request([FOUND,FOUND,500]));
    expect(result.error).toBeUndefined();
    expect(result.hits).toHaveLength(1);
    expect(result.outcome).toEqual({status:'partial',planned:3,attempted:3,succeeded:2,failed:1});
  });
  it('partial success with zero hits still records the failed query', async () => {
    const result = await searchAll(['a','b'],request([EMPTY,500]));
    expect(result.error).toBeUndefined();
    expect(result.outcome).toEqual({status:'partial',planned:2,attempted:2,succeeded:1,failed:1});
    expect(result.hits).toHaveLength(0);
  });
  it('hit cap does not claim unattempted queries succeeded', async () => {
    const full='<rss><channel>'+Array.from({length:8}, (_,i)=>'<item><title>'+i+'</title><link>https://example.com/'+i+'</link></item>').join('')+'</channel></rss>';
    const fetch=request([full]);
    const result=await searchAll(['a','b'],fetch);
    expect(fetch).toHaveBeenCalledTimes(1);
    expect(result.outcome).toEqual({status:'success',planned:2,attempted:1,succeeded:1,failed:0});
  });
});
describe('report and copied text preserve the same retrieval status', () => {
  it('distinguishes disabled, no query, empty, partial, failed and success', async () => {
    const cases = [
      {run:await analyze([],false), expected:'已关闭'},
      {run:await analyze([],true,[]), expected:'未生成有效检索词'},
      {run:await analyze([EMPTY,EMPTY]), expected:'成功，但未获取到可用资料'},
      {run:await analyze([FOUND,500]), expected:'部分成功'},
      {run:await analyze([500,new Error('offline')]), expected:'检索失败'},
      {run:await analyze([FOUND,FOUND]), expected:'检索成功'},
    ];
    const summaries = cases.map(({run,expected}) => {
      const summary=visibleSummary(run.record);
      expect(summary).toContain(expected);
      expect(buildPlainText(run.record)).toContain(summary);
      expect(run.record.pass2?.verdict).toBe('uncertain');
      return summary;
    });
    expect(new Set(summaries).size).toBe(cases.length);
    expect(cases[0]!.run.fetch).not.toHaveBeenCalled();
    expect(cases[1]!.run.fetch).not.toHaveBeenCalled();
  });
  it('search is not run when structure parsing fails', async () => {
    const fetch=request([]);
    const record=await runAnalysis('failed',{text:'Fixture'},settings,{complete:async ()=>'invalid'},fetch);
    expect(record.error).toBeTruthy();
    expect(fetch).not.toHaveBeenCalled();
    const summary=visibleSummary(record);
    expect(summary).toContain('未开始检索');
    expect(buildPlainText(record)).toContain(summary);
  });
  it('the second pass gets actual retrieval counts and keeps its own verdict', async () => {
    const complete=vi.fn(async (_prompt: string): Promise<string> => complete.mock.calls.length===1 ? JSON.stringify({kind:'claim',queries:['a','b']}) : PASS2);
    const record=await runAnalysis('fixture',{text:'Fixture'},settings,{complete},request([FOUND,500]));
    expect(complete).toHaveBeenCalledTimes(2);
    const prompt=String(complete.mock.calls[1]?.[0]);
    expect(prompt).toContain('程序记录的检索状态');
    expect(prompt).toContain('检索部分成功');
    expect(prompt).toContain('成功 1，失败 1');
    expect(record.pass2?.verdict).toBe('uncertain');
  });
  it('legacy records without retrieval metadata remain unknown', async () => {
    const {record}=await analyze([FOUND,FOUND]);
    delete record.search.outcome;
    delete record.searchEnabled;
    const summary=visibleSummary(record);
    expect(summary).toContain('旧记录未保存检索状态');
    expect(summary).toContain('1 条资料');
    expect(buildPlainText(record)).toContain(summary);
  });
});
