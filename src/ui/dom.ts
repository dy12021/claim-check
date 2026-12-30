export function el<T extends HTMLElement = HTMLElement>(id: string): T {
  const node = document.getElementById(id);
  if (!node) throw new Error(`缺少界面元素 #${id}`);
  return node as T;
}
export function escapeHtml(value: string): string {
  return value.replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' })[c]!);
}
export function safeUrl(value?: string): string {
  try { const url = new URL(value ?? ''); return ['https:', 'http:'].includes(url.protocol) ? url.href : ''; }
  catch { return ''; }
}
export function fmtTime(value: string): string {
  const date = new Date(value);
  return Number.isNaN(date.getTime()) ? '' : new Intl.DateTimeFormat('zh-CN', { month: '2-digit', day: '2-digit', hour: '2-digit', minute: '2-digit', hour12: false }).format(date);
}
export function status(id: string, message: string, kind: 'info' | 'ok' | 'err' = 'info'): void {
  const node = el(id);
  node.textContent = message;
  node.classList.remove('status-info', 'status-ok', 'status-err');
  node.classList.add('status', `status-${kind}`);
}
export async function busy(button: HTMLButtonElement, action: () => Promise<void>): Promise<void> {
  if (button.disabled) return;
  button.disabled = true;
  button.setAttribute('aria-busy', 'true');
  try { await action(); } finally { button.disabled = false; button.removeAttribute('aria-busy'); }
}
/** Inline confirmation stays inside the popup and expires when focus leaves. */
export function bindConfirm(id: string, action: () => Promise<void>, label = '再次点击确认清空'): void {
  const button = el<HTMLButtonElement>(id);
  const original = button.textContent ?? '';
  let armed = false;
  let timer: ReturnType<typeof setTimeout>;
  const reset = () => { armed = false; button.textContent = original; button.classList.remove('armed'); };
  button.addEventListener('blur', reset);
  button.addEventListener('click', () => {
    if (!armed) {
      armed = true; button.textContent = label; button.classList.add('armed');
      clearTimeout(timer); timer = setTimeout(reset, 5000); return;
    }
    clearTimeout(timer); reset(); void busy(button, action);
  });
}
export function downloadText(text: string, name: string): void {
  const url = URL.createObjectURL(new Blob([text], { type: 'text/plain;charset=utf-8' }));
  const link = document.createElement('a'); link.href = url; link.download = name; link.click();
  setTimeout(() => URL.revokeObjectURL(url), 1000);
}
