import { describe,it,expect } from 'vitest';
import { validateLlm } from '../../src/shared/llm-config';
import { safeUrl } from '../../src/ui/dom';
const config = { provider:'openai' as const,baseUrl:'https://api.example.com/v1',model:'model',apiKey:'test-key',maxTokens:8192,timeoutMs:120000 };
describe('configuration validation', () => {
  it('permits loopback services for local model providers', () => expect(validateLlm({ ...config,baseUrl:'http://127.0.0.1:1234/v1' },false)).toBeNull());
  it('allows blank input when a key is already stored', () => expect(validateLlm({ ...config,apiKey:'' },true)).toBeNull());
  it('rejects missing credentials on first use', () => expect(validateLlm({ ...config,apiKey:'' },false)).toContain('API Key'));
  it('rejects URLs with query strings, credentials, unsafe protocols or fragments', () => { for (const baseUrl of ['https://user:password@127.0.0.1','https://example.com?key=value','javascript:alert(1)','https://example.com/#key']) expect(validateLlm({ ...config,baseUrl },false)).not.toBeNull(); });
  it('rejects invalid token budgets', () => { for (const maxTokens of [0,-1,1.5,NaN,Infinity,1048577]) expect(validateLlm({ ...config,maxTokens },false)).not.toBeNull(); });
});
describe('untrusted links', () => {
  it('blocks executable and extension URLs', () => { for (const url of ['javascript:alert(1)','data:text/html,test','chrome-extension://somewhere']) expect(safeUrl(url)).toBe(''); });
  it('accepts normal source links', () => expect(safeUrl('https://example.com/source')).toBe('https://example.com/source'));
});
