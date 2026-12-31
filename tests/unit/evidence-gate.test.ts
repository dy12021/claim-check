// @vitest-environment jsdom
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { readFileSync } from 'node:fs';
import { runAnalysis } from '../../src/bg/analyze';
import { buildPlainText } from '../../src/result/plaintext';
import { renderRecord } from '../../src/result/render';
import type { Settings } from '../../src/shared/types';

const claim = '青杉展馆在4月2日重新开放';
const empty = '<rss><channel><title>Results</title></channel></rss>';
const found = '<rss><channel><item><title>正式开放公告</title><link>https://example.com/notice</link><description>青杉展馆于4月2日重新开放</description></item></channel></rss>';
const settings: Settings = {enableSearch:true,maxSearchResults:8,historyLimit:30,llm:{provider:'openai',baseUrl:'https://example.com/v1',apiKey:'test',model:'fixture',timeoutMs:1000}};
const first = {kind:'claim',summary:claim,claims:[{text:claim,confidence:'高'}],logicIssues:[{quote:claim,type:'缺少证据',explanation:'没有提供正式公告'}],missingEvidence:['正式开放公告'],queries:['青杉展馆 开放']};
const overconfident = {verdict:'likely_true',confidence:0.99,verdictText:'展馆已开放',analysis:'虚构公报证实开放',supported:[{point:'已开放',evidence:'虚构公报'}],challenged:[{point:'另一个主张',evidence:'虚构公报'}],notCovered:[],followUps:['虚构的跟进']};
const read = (id: string) => document.getElementById(id)!;
async function check(opts: {enabled?: boolean; text?: string; body?:string; status?:number; first?:object; second?:object}={}) {
  const responses=[JSON.stringify(opts.first??first),JSON.stringify(opts.second??overconfident)];
  const complete=vi.fn(async()=>responses.shift()??'');
  const fetch=vi.fn(async()=>new Response(opts.body??empty,{status:opts.status??200}));
  const record=await runAnalysis('fixture',{text:opts.text??claim},{...settings,enableSearch:opts.enabled??true},{complete},fetch);
  return {record,complete,fetch};
}
beforeEach(()=>{document.body.innerHTML=readFileSync('src/result/index.html','utf8')});
describe('no-source evidence gate',()=>{
  it.each([{enabled:false,expected:'disabled'},{status:503,expected:'failed'},{body:empty,expected:'empty'}])('gates a well-formed hallucinated verdict: $expected',async({expected,...opts})=>{
    const {record}=await check(opts);
    expect(record.search.outcome?.status).toBe(expected);
    expect(record.pass2).toMatchObject({verdict:'uncertain',confidence:0,evidenceLimited:true,supported:[],challenged:[]});
    expect(record.pass2?.analysis).not.toContain('虚构公报');
    renderRecord(record);
    const output=buildPlainText(record);
    expect(read('verdictBox').dataset.verdict).toBe('uncertain');
    expect(read('verdictConf').textContent).not.toMatch(/\d+%/);
    expect(read('verdictMeter').parentElement?.hidden).toBe(true);
    expect(read('claims').textContent).toContain(claim);expect(read('claims').textContent).not.toContain('把握：');
    expect(read('supportedBox').hidden).toBe(true);expect(read('challengedBox').hidden).toBe(true);
    expect(output).toContain('未获取外部资料');expect(output).toContain('没有提供正式公告');
    expect(output).not.toContain('虚构公报');expect(output).not.toContain('99%');
    expect(output).toContain(read('sourcesMeta').textContent!);
    expect(output).toContain(read('verdictText').textContent!);
  });
  it('keeps original-text analysis for a nonfactual opinion without inventing sources',async()=>{
    const opinion={kind:'opinion',summary:'表达对展馆的个人喜好',claims:[],logicIssues:[],queries:[]};
    const {record}=await check({first:opinion,text:'我喜欢青杉展馆的建筑风格'});
    renderRecord(record);expect(record.pass1?.summary).toBe(opinion.summary);
    expect(read('summary').textContent).toContain(opinion.summary);expect(buildPlainText(record)).toContain(opinion.summary);
    expect(record.pass2?.evidenceLimited).toBe(true);
  });
  it('keeps normal grounded verdict, confidence and sources if a search result exists',async()=>{
    const second={...overconfident,confidence:0.8,verdictText:'公告支持开放说法',analysis:'摘要提供支持',supported:[{point:'已开放',evidence:'正式开放公告'}],challenged:[]};
    const {record}=await check({body:found,second});
    expect(record.pass2?.verdict).toBe('likely_true');expect(record.pass2?.confidence).toBe(0.8);expect(record.pass2?.evidenceLimited).toBeUndefined();
    renderRecord(record);expect(read('verdictMeter').parentElement?.hidden).toBe(false);expect(buildPlainText(record)).toContain('80%');expect(buildPlainText(record)).toContain('https://example.com/notice');
  });
  it('does not retroactively overwrite a record that predates the gate',async()=>{
    const {record}=await check({body:found});record.search.hits=[];
    renderRecord(record);expect(read('verdictBox').dataset.verdict).toBe('likely_true');expect(buildPlainText(record)).toContain('99%');
  });
});
