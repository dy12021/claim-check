export interface Reply<T> { ok: boolean; data?: T; error?: string }
let sequence = 0;
export function call<T = unknown>(type: string, payload?: unknown): Promise<Reply<T>> {
  return new Promise((resolve) => {
    let settled = false;
    const finish = (reply: Reply<T>) => { if (settled) return; settled = true; clearTimeout(timer); resolve(reply); };
    const timer = setTimeout(() => finish({ ok: false, error: '后台响应超时，请重开面板后重试。' }), /TEST_LLM|REFRESH_PROFILE/.test(type) ? 150000 : 15000);
    try {
      chrome.runtime.sendMessage({ type, id: `ui-${Date.now()}-${++sequence}`, payload }, (response: unknown) => {
        const error = chrome.runtime.lastError;
        if (error) { finish({ ok: false, error: '无法连接扩展后台，请刷新扩展后重试。' }); return; }
        const reply = response as Reply<T> | undefined;
        finish(reply && typeof reply.ok === 'boolean' ? reply : { ok: false, error: '后台没有返回有效响应，请重试。' });
      });
    } catch { finish({ ok: false, error: '扩展连接已断开，请重新打开面板。' }); }
  });
}
