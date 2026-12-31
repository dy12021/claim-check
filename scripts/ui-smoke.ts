/** Isolated real-extension smoke test. All model requests use a local fixture service. */
import { createServer } from 'node:http';
import { spawn } from 'node:child_process';
import { existsSync,readFileSync,mkdtempSync,mkdirSync,writeFileSync,readdirSync,rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { dirname,join,resolve,sep } from 'node:path';
import { fileURLToPath } from 'node:url';
const root = resolve(dirname(fileURLToPath(import.meta.url)),'..');
const name = (JSON.parse(readFileSync(join(root,'package.json'),'utf8')) as { name:string }).name;
const claim = name === 'claim-check';
const profile = mkdtempSync(join(tmpdir(),`${name}-ui-smoke-`));
const screenshots = join(root,'docs'); mkdirSync(screenshots,{ recursive:true });
const downloads = join(profile,'downloads'); mkdirSync(downloads);
let count = 0;
const calls: { model:string; effort?:string }[] = [];
const analysis = { verdict:'likely_true',confidence:0.99,verdictText:'相关性不能直接证明因果关系',analysis:'观察到同时发生的现象，不能据此证明咖啡是效率提高的原因。\n还需排除睡眠、工作类型与个体差异等因素。',supported:[{ point:'研究报告了相关性',evidence:'虚构公报' }],challenged:[{ point:'因果推论缺少对照实验',evidence:'原文未提供实验设计' }],notCovered:['研究样本和方法尚不清楚'],followUps:['是否有控制睡眠与工作类型的对照研究？'] };
const pass1 = { kind:'argument',summary:'由咖啡与效率的相关性，推导多喝咖啡会提高效率。',claims:[{ text:'多喝咖啡就能提高工作效率',confidence:'低' }],logicIssues:[{ quote:'只要多喝咖啡就能提高工作效率',type:'相关不等于因果',explanation:'观察性研究不能直接排除其他解释。' }],assumptions:['咖啡是效率差异的原因'],missingEvidence:['控制变量的实验结果'],queries:['咖啡 工作效率'] };
const polish = { tone:'强烈不满',meaning:'作者没有考虑实际情况。',rewritten:'这个方案没有充分考虑实际情况，建议补充具体场景的验证。',emotional:[] };
const server = createServer(async (req,res) => {
  res.setHeader('Access-Control-Allow-Origin','*'); res.setHeader('Access-Control-Allow-Headers','*'); res.setHeader('Access-Control-Allow-Methods','POST, OPTIONS');
  if (req.method === 'OPTIONS') { res.writeHead(204); res.end(); return; }
  const text = await new Promise<string>((resolve,reject) => { let value = ''; req.on('data',(chunk: Buffer) => { value += chunk.toString(); }); req.on('end',() => resolve(value)); req.on('error',reject); });
  try {
    const body = JSON.parse(text) as { model:string;reasoning_effort?:string;system?:string;messages?:{ role:string;content:string }[] };
    calls.push({ model:body.model,effort:body.reasoning_effort });
    if (body.model === 'offline-fixture') { res.writeHead(503); res.end('fixture unavailable'); return; }
    const system = body.system ?? body.messages?.find((message) => message.role === 'system')?.content ?? '';
    const content = system.includes('"rewritten"') ? JSON.stringify(polish) : system.includes('"logicIssues"') ? JSON.stringify(pass1) : system.includes('"verdict"') ? JSON.stringify(analysis) : 'ok';
    await delay(180);
    res.setHeader('Content-Type','application/json'); res.end(JSON.stringify(req.url?.endsWith('/messages') ? { content:[{ type:'text',text:content }] } : { choices:[{ message:{ content } }] }));
  } catch { res.writeHead(400); res.end('invalid fixture request'); }
});
await new Promise<void>((done) => server.listen(0,'127.0.0.1',done));
const address = server.address(); if (!address || typeof address === 'string') throw new Error('No fixture port');
const baseUrl = `http://127.0.0.1:${address.port}/v1`;
function delay(ms: number) { return new Promise<void>((done) => setTimeout(done,ms)); }
async function wait<T>(read: () => Promise<T>,label: string,timeout = 12000): Promise<NonNullable<T>> {
  const started = Date.now();
  while (Date.now()-started < timeout) { const value = await read(); if (value) return value as NonNullable<T>; await delay(100); }
  throw new Error(`Timed out: ${label}`);
}
class Cdp {
  private sequence = 0;
  private pending = new Map<number,{ resolve:(value:any) => void;reject:(error:unknown) => void;timer:ReturnType<typeof setTimeout> }>();
  readonly errors: string[] = [];
  private constructor(private ws: WebSocket) {
    ws.addEventListener('message',(event) => {
      const message = JSON.parse(String(event.data));
      if (message.id) { const pending = this.pending.get(message.id); if (!pending) return; clearTimeout(pending.timer); this.pending.delete(message.id); if (message.error) pending.reject(new Error(JSON.stringify(message.error))); else pending.resolve(message.result); }
      if (message.method === 'Runtime.exceptionThrown') this.errors.push(JSON.stringify(message.params.exceptionDetails));
    });
    ws.addEventListener('close',() => { for (const pending of this.pending.values()) { clearTimeout(pending.timer); pending.reject(new Error('CDP closed')); } this.pending.clear(); });
  }
  static async connect(url: string) {
    const ws = new WebSocket(url);
    await new Promise<void>((done,reject) => { const timer = setTimeout(() => reject(new Error('CDP connection timeout')),10000); ws.addEventListener('open',() => { clearTimeout(timer); done(); },{ once:true }); ws.addEventListener('error',() => { clearTimeout(timer); reject(new Error('CDP connection error')); },{ once:true }); });
    return new Cdp(ws);
  }
  send(method: string,params: Record<string,unknown> = {}): Promise<any> {
    const id = ++this.sequence;
    return new Promise((resolve,reject) => { const timer = setTimeout(() => { this.pending.delete(id); reject(new Error(`CDP timeout: ${method}`)); },12000); this.pending.set(id,{ resolve,reject,timer }); this.ws.send(JSON.stringify({ id,method,params })); });
  }
  async eval(expression: string): Promise<any> {
    const result = await this.send('Runtime.evaluate',{ expression,awaitPromise:true,returnByValue:true,userGesture:true });
    if (result.exceptionDetails) throw new Error(JSON.stringify(result.exceptionDetails)); return result.result?.value;
  }
  close() { this.ws.close(); }
}
function check(value: unknown,label: string): asserts value { if (!value) throw new Error(label); count++; console.log(`OK ${label}`); }
let browser: Cdp | undefined;
const pages: Cdp[] = [];
const candidates = [process.env.UI_SMOKE_BROWSER,join(process.env.ProgramFiles ?? 'C:/Program Files','Google/Chrome/Application/chrome.exe'),join(process.env['ProgramFiles(x86)'] ?? 'C:/Program Files (x86)','Microsoft/Edge/Application/msedge.exe')];
const executable = candidates.find((candidate) => candidate && existsSync(candidate));
if (!executable) throw new Error('Set UI_SMOKE_BROWSER to a Chromium executable');
const child = spawn(executable,[`--user-data-dir=${profile}`,'--remote-debugging-port=0','--enable-unsafe-extension-debugging','--headless=new','--no-first-run','--no-default-browser-check','--disable-gpu','--window-size=1200,900','about:blank'],{ windowsHide:true,stdio:'ignore' });
try {
  await wait(async () => existsSync(join(profile,'DevToolsActivePort')),'browser startup');
  const [port,path] = readFileSync(join(profile,'DevToolsActivePort'),'utf8').trim().split(/\r?\n/);
  browser = await Cdp.connect(`ws://127.0.0.1:${port}${path}`);
  const { id:extensionId } = await browser.send('Extensions.loadUnpacked',{ path:join(root,'dist') });
  check(!!extensionId,'built extension loaded in isolated Chromium');
  await browser.send('Browser.setDownloadBehavior',{ behavior:'allow',downloadPath:downloads });
  const open = async (path: string,width = 420,height = claim ? 590 : 600) => {
    const { targetId } = await browser!.send('Target.createTarget',{ url:'about:blank' });
    const target = await wait(async () => { const targets = await (await fetch(`http://127.0.0.1:${port}/json/list`)).json() as { id:string;webSocketDebuggerUrl:string }[]; return targets.find((target) => target.id === targetId); },'new page');
    const page = await Cdp.connect(target.webSocketDebuggerUrl); pages.push(page);
    await page.send('Runtime.enable'); await page.send('Page.enable');
    await page.send('Emulation.setDeviceMetricsOverride',{ width,height,deviceScaleFactor:1,mobile:false });
    await page.send('Page.navigate',{ url:`chrome-extension://${extensionId}/${path}` });
    await wait(() => page.eval('document.readyState === "complete"'),'page load'); return page;
  };
  const click = async (page: Cdp,selector: string) => {
    await page.send('Page.bringToFront');
    const point = await page.eval(`(() => { const element = document.querySelector(${JSON.stringify(selector)}); if (!element) throw new Error('Missing clickable control'); element.scrollIntoView({block:'center'}); const rect = element.getBoundingClientRect(); if (!rect.width || !rect.height) throw new Error('Control is hidden: '+${JSON.stringify(selector)}); return {x:rect.x+rect.width/2,y:rect.y+rect.height/2}; })()`);
    await page.send('Input.dispatchMouseEvent',{ type:'mousePressed',button:'left',clickCount:1,...point }); await page.send('Input.dispatchMouseEvent',{ type:'mouseReleased',button:'left',clickCount:1,...point });
  };
  const fill = (page: Cdp,id: string,value: string) => page.eval(`(() => { const node = document.getElementById(${JSON.stringify(id)}); node.value = ${JSON.stringify(value)}; node.dispatchEvent(new Event('input',{bubbles:true})); node.dispatchEvent(new Event('change',{bubbles:true})); })()`);
  const text = (page: Cdp,id: string) => page.eval(`document.getElementById(${JSON.stringify(id)}).textContent`);
  const shot = async (page: Cdp,file: string) => { await page.send('Page.bringToFront'); await page.eval('document.fonts.ready.then(() => true)'); const result = await page.send('Page.captureScreenshot',{ format:'png',captureBeyondViewport:false }); writeFileSync(join(screenshots,file),Buffer.from(result.data,'base64')); };
  const storage = (page: Cdp,keys: string[]) => page.eval(`chrome.storage.local.get(${JSON.stringify(keys)})`);
  const rpc = (page: Cdp,type: string,payload?: unknown) => page.eval(`new Promise(resolve => chrome.runtime.sendMessage({type:${JSON.stringify(type)},id:'smoke',payload:${JSON.stringify(payload ?? null)}},resolve))`);
  const popup = await open('src/popup/index.html');
  await wait(() => text(popup,'keyState'),'initial settings');
  check(await popup.eval('document.body.scrollWidth <= innerWidth'),'popup has no horizontal overflow');
  await shot(popup,'ui-overview.png');
  await click(popup,'[data-tab="settings"]');
  await click(popup,claim ? '#testBtn' : '#testLlm');
  check(String(await text(popup,claim ? 'status' : 'llmStatus')).includes('API Key'),'first-run test explains missing key');
  await fill(popup,'baseUrl',baseUrl); await fill(popup,'model','fixture-model'); await fill(popup,'apiKey','ui-fixture-key');
  await click(popup,claim ? '#saveBtn' : '#saveLlm');
  await wait(async () => String(await text(popup,claim ? 'status' : 'llmStatus')).includes('已保存'),'save model config');
  check(await popup.eval('document.getElementById("apiKey").value === ""'),'saved API key is never echoed');
  await fill(popup,'model','draft-fixture');
  await click(popup,claim ? '#testBtn' : '#testLlm');
  await wait(async () => String(await text(popup,claim ? 'status' : 'llmStatus')).includes('连通正常'),'test unsaved form');
  check(calls.at(-1)?.model === 'draft-fixture','connectivity test uses the unsaved draft model');
  const before = await storage(popup,[claim ? 'settings' : 'llmConfig']);
  check((claim ? before.settings.llm.model : before.llmConfig.model) === 'fixture-model','connectivity test does not save the draft');
  await fill(popup,'model','fixture-model');
  if (!await popup.eval('document.querySelector(".details").open')) await click(popup,'.details summary');
  await fill(popup,'reasoningEffort','');
  await click(popup,claim ? '#saveBtn' : '#saveLlm');
  await wait(async () => String(await text(popup,claim ? 'status' : 'llmStatus')).includes('已保存'),'unset reasoning');
  const updated = await storage(popup,[claim ? 'settings' : 'llmConfig']);
  check((claim ? updated.settings.llm.reasoningEffort : updated.llmConfig.reasoningEffort) === null,'provider-default reasoning persists');
  await popup.eval('document.querySelector(".content").scrollTop=0');
  await shot(popup,'ui-settings.png');
    await popup.eval('document.getElementById("enableSearch").checked=false'); await click(popup,'#saveBtn');
    await wait(async () => (await storage(popup,['settings'])).settings.enableSearch === false,'disable search for local fixture');
    await click(popup,'[data-tab="work"]'); await click(popup,'#exampleBtn'); await click(popup,'#analyzeBtn');
    await wait(async () => (await storage(popup,['history'])).history?.[0]?.pass2,'manual analysis finishes');
    const record = (await storage(popup,['history'])).history[0];
    check(record.stage === 'done' && record.pass1.summary,'task stores real progress and final analysis');
    check(record.pass2.evidenceLimited === true && record.pass2.verdict === 'uncertain' && record.pass2.supported.length === 0,'no-source fixture cannot store the model invented verdict or citation');
    const report = await open(`src/result/index.html?id=${record.id}`,1180,950);
    await wait(async () => !(await report.eval('document.getElementById("verdictBox").hidden')),'report verdict');
    check(String(await text(report,'summary')).includes('相关性'),'report shows the original argument summary');
    check(String(await text(report,'sourcesMeta')).includes('未检索'),'report honestly labels absence of external sources');
    check(await report.eval('document.getElementById("verdictBox").dataset.verdict === "uncertain" && document.getElementById("verdictMeter").parentElement.hidden'),'no-source verdict is uncertain and confidence meter hidden');
    check(String(await text(report,'verdictConf')).includes('未获取外部资料'),'report labels evidence limitation instead of percentage');
    check(!String(await text(report,'claims')).includes('把握：'),'unverified claim list omits factual confidence labels');
    await shot(report,'ui-report.png');
    await report.eval('Object.defineProperty(navigator.clipboard, "writeText", {value: async value => {window.__qaCopied = value;}, configurable: true})');
    await click(report,'#copyBtn'); await wait(async () => String(await text(report,'actionStatus')).includes('已复制'),'copy report');
    await click(report,'#exportBtn'); await wait(async () => readdirSync(downloads).some((file) => file.endsWith('.txt')),'export file');
    check(readdirSync(downloads).some((file) => file.endsWith('.txt')),'report exports a downloadable text artifact');
    const exported = readFileSync(join(downloads,readdirSync(downloads).find((file) => file.endsWith('.txt'))!),'utf8');
    check(exported === await report.eval('window.__qaCopied'),'actual copy button and export output are identical');
    check(exported.includes('未获取外部资料') && !exported.includes('99%') && !exported.includes('虚构公报'),'export excludes fabricated support and confidence');
    await report.send('Emulation.setDeviceMetricsOverride',{ width:390,height:844,deviceScaleFactor:1,mobile:false });
    check(await report.eval('document.body.scrollWidth <= innerWidth'),'report fits a narrow mobile viewport'); await shot(report,'ui-report-mobile.png');
    await click(popup,'#polishBtn'); await wait(async () => (await storage(popup,['history'])).history?.[0]?.polish,'polish result');
    const polished = (await storage(popup,['history'])).history[0];
    const polishReport = await open(`src/result/index.html?id=${polished.id}`,1180,900); await wait(async () => !(await polishReport.eval('document.getElementById("polishRewriteBox").hidden')),'polish report');
    check(await polishReport.eval('document.getElementById("verdictBox").hidden'),'polish report does not display unrelated verdicts'); await shot(polishReport,'ui-polish.png');
    await click(popup,'[data-tab="history"]'); await wait(async () => await popup.eval('document.querySelectorAll(".history-item").length === 2'),'history count');
    await fill(popup,'historyKind','polish'); check(await popup.eval('document.querySelectorAll(".history-item").length === 1'),'history filters by task kind');
    await fill(popup,'historyQuery','no matching words'); check(String(await text(popup,'historyList')).includes('没有找到'),'history has an explicit no-match state');
    await fill(popup,'historyQuery',''); await fill(popup,'historyKind','all'); await shot(popup,'ui-history.png');
    await click(popup,'.history-delete'); await click(popup,'.history-delete'); await wait(async () => (await storage(popup,['history'])).history.length === 1,'delete one record');
    await click(popup,'#clearHistoryBtn'); check((await storage(popup,['history'])).history.length === 1,'clearing history requires a second click'); await click(popup,'#clearHistoryBtn');
    await wait(async () => (await storage(popup,['history'])).history.length === 0,'clear history');
    check(!!(await storage(popup,['settings'])).settings.llm.apiKey,'clearing history preserves model credentials');
    await click(popup,'[data-tab="settings"]'); await fill(popup,'model','offline-fixture'); await click(popup,'#testBtn');
    await wait(async () => String(await text(popup,'status')).includes('失败') || String(await text(popup,'status')).includes('503'),'failure status');
    check(!await popup.eval('document.getElementById("testBtn").disabled'),'test button recovers after request failure');
  for (const page of pages) check(page.errors.length === 0,'page has no uncaught runtime exceptions');
  console.log(`${name}: ${count} checks passed; screenshots saved to docs/ui-*.png`);
} finally {
  for (const page of pages) page.close();
  await browser?.send('Browser.close').catch(() => {}); browser?.close();
  child.kill(); await new Promise<void>((done) => server.close(() => done()));
  await delay(500);
  const target = resolve(profile); const prefix = resolve(tmpdir()) + sep;
  if (target.startsWith(prefix) && target.includes(`${name}-ui-smoke-`)) { try { rmSync(target,{ recursive:true,force:true }); } catch { /* Chromium may still be releasing its profile files. */ } }
}
