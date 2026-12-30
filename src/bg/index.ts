import { startTask } from './tasks';
import { handleMessage, type Request } from './router';
import { MAX_INPUT_CHARS } from '../shared/constants';

function installMenus(): void {
  chrome.contextMenus.removeAll(() => {
    chrome.contextMenus.create({ id: 'claim-check-analyze', title: '分析正误：%s', contexts: ['selection'] });
    chrome.contextMenus.create({ id: 'claim-check-polish', title: '美化表达', contexts: ['selection'] });
  });
}
chrome.runtime.onInstalled.addListener(installMenus);
chrome.runtime.onStartup?.addListener(installMenus);
installMenus();
chrome.contextMenus.onClicked.addListener((info) => {
  if (!['claim-check-analyze', 'claim-check-polish'].includes(String(info.menuItemId))) return;
  const text = info.selectionText?.trim().slice(0, MAX_INPUT_CHARS);
  if (!text) return;
  void startTask({ text, pageUrl: info.pageUrl }, info.menuItemId === 'claim-check-polish' ? 'polish' : 'verify')
    .then(({ task }) => task).catch((error: unknown) => console.warn('[claim-check] 任务失败', error instanceof Error ? error.message : '未知错误'));
});
chrome.runtime.onMessage.addListener((message: unknown, _sender, sendResponse) => {
  if (!message || typeof message !== 'object' || typeof (message as Request).type !== 'string') {
    sendResponse({ ok: false, error: '消息格式无效' }); return false;
  }
  void handleMessage(message as Request).then(sendResponse);
  return true;
});
