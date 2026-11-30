import type { ChatChunk, Message } from '@whikol/core';
import { WebSocket } from 'ws';

export class EngineClient {
  private readonly origin: string;

  constructor(address: string) {
    const url = new URL(address);
    if (!['http:', 'https:'].includes(url.protocol) || !['localhost', '127.0.0.1', '[::1]'].includes(url.hostname)
      || url.username || url.password || url.pathname !== '/' || url.search || url.hash) {
      throw new Error('请提供本机引擎的 HTTP 地址，例如 http://127.0.0.1:19831');
    }
    this.origin = url.origin;
  }

  async request<T>(path: string, method = 'GET', body?: unknown, headers?: Record<string, string>): Promise<T> {
    const response = await fetch(this.origin + path, {
      method, headers: { 'content-type': 'application/json', ...headers }, redirect: 'error',
      body: body === undefined ? undefined : JSON.stringify(body),
    });
    const content = await response.text();
    if (!response.ok) throw new Error(`引擎返回 HTTP ${response.status}：${content}`);
    return content ? JSON.parse(content) as T : undefined as T;
  }

  async chat(text: string, options: { providerId: string; model?: string; conversationId?: string },
    onChunk: (chunk: ChatChunk) => void): Promise<string> {
    const existing = options.conversationId;
    const conversationId = existing ?? (await this.request<{ conversation: { id: string } }>(
      '/conversations', 'POST', { title: Array.from(text).slice(0, 36).join('') },
    )).conversation.id;
    const messages: Message[] = [];
    if (existing) {
      // HTTP 和 WS 共用引擎内的 SQLite。重开 CLI 时也必须带回完整工具往返和桌面的最新回复。
      const conversations = await this.request<{ conversations: { id: string }[] }>('/conversations?includeArchived=true');
      if (!conversations.conversations.some(item => item.id === existing)) throw new Error(`找不到会话 ${existing}`);
      const history = await this.request<{ messages: Message[] }>(`/conversations/${encodeURIComponent(existing)}/messages`);
      messages.push(...history.messages.map(({ role, content }) => ({ role, content })));
    }
    messages.push({ role: 'user', content: [{ type: 'text', text }] });
    const ws = new WebSocket(this.origin.replace(/^http/, 'ws') + '/ws');
    return new Promise((resolve, reject) => {
      ws.once('open', () => ws.send(JSON.stringify({ type: 'chat', conversationId,
        providerId: options.providerId, request: { model: options.model, messages } })));
      ws.once('error', reject);
      ws.once('close', () => reject(new Error('引擎在回复完成前断开连接')));
      ws.on('message', raw => {
        try {
          const event = JSON.parse(raw.toString());
          if (event.type === 'chunk') onChunk(event.chunk as ChatChunk);
          if (event.type === 'error') throw new Error(typeof event.error === 'string' ? event.error : JSON.stringify(event.error));
          if (event.type === 'complete') { resolve(conversationId); ws.close(); }
        } catch (error) {
          reject(error);
          ws.close();
        }
      });
    });
  }
}
