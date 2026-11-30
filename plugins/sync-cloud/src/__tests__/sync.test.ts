import type { Conversation } from '@whikol/core';
import { Context, type StorageService, type StoredMessage } from '@whikol/sdk';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { SyncCloudService, type SyncCloudConfig } from '../index.js';

afterEach(() => {
  vi.unstubAllGlobals();
});

function conversation(id: string, updatedAt: string, title: string): Conversation {
  return { id, title, createdAt: updatedAt, updatedAt, pinned: false, archived: false };
}

function textMessage(id: string, conversationId: string, text: string): StoredMessage {
  return { id, conversationId, createdAt: '2026-01-02T00:00:00.000Z', role: 'assistant', content: [{ type: 'text', text }] };
}

function createMockStorage(seedConversations: Conversation[] = [], seedMessages: StoredMessage[] = []): StorageService {
  const conversations = new Map(seedConversations.map((c) => [c.id, c] as const));
  const messages = new Map(seedMessages.map((m) => [m.id, m] as const));
  let counter = 0;
  const storage: StorageService = {
    importSyncHistory: async (incoming, baseline) => {
      const originals = new Map(baseline.conversations.map(item => [item.id, item]));
      for (const item of incoming.conversations) {
        if (conversations.get(item.id) === originals.get(item.id)) conversations.set(item.id, item);
      }
      for (const item of incoming.messages) if (!messages.has(item.id)) messages.set(item.id, item);
    },
    listAgents: async () => [],
    getAgent: async () => undefined,
    createAgent: async () => {
      throw new Error('测试中不使用 createAgent');
    },
    updateAgent: async () => undefined,
    deleteAgent: async () => false,
    createConversation: async (input) => {
      const now = new Date().toISOString();
      const created: Conversation = {
        id: input?.id ?? `generated-${counter++}`,
        title: input?.title ?? '',
        agentId: input?.agentId,
        modelId: input?.modelId,
        createdAt: now,
        updatedAt: now,
        pinned: false,
        archived: false,
      };
      conversations.set(created.id, created);
      return created;
    },
    getConversation: async (id) => conversations.get(id),
    listConversations: async () => Array.from(conversations.values()),
    updateConversation: async (id, patch) => {
      const existing = conversations.get(id);
      if (!existing) return undefined;
      const updated: Conversation = {
        ...existing,
        ...patch,
        agentId: patch.agentId === null ? undefined : patch.agentId ?? existing.agentId,
      };
      conversations.set(id, updated);
      return updated;
    },
    deleteConversation: async (id) => conversations.delete(id),
    addMessage: async (input) => {
      const incoming = input.message as StoredMessage;
      const stored: StoredMessage = {
        ...incoming,
        id: input.id ?? incoming.id ?? `msg-${counter++}`,
        conversationId: input.conversationId,
        parentId: input.parentId ?? incoming.parentId,
      };
      messages.set(stored.id, stored);
      return stored;
    },
    listMessages: async (conversationId) => Array.from(messages.values()).filter((m) => m.conversationId === conversationId),
  };
  return storage;
}

describe('SyncCloudService.sync', () => {
  it('拉取远端新增对话与消息并写入本地，合并后把双方数据整体推送上去', async () => {
    const local = conversation('local-1', '2026-01-01T00:00:00.000Z', 'local only');
    const localMessage: StoredMessage = {
      id: 'lm1', conversationId: 'local-1', createdAt: '2026-01-01T00:00:00.000Z', role: 'user', content: [{ type: 'text', text: 'hi' }],
    };
    const storage = createMockStorage([local], [localMessage]);

    const remote = conversation('remote-1', '2026-01-02T00:00:00.000Z', 'remote only');
    const remoteMessage = textMessage('rm1', 'remote-1', 'hello');
    let pushedBody: { conversations: Conversation[]; messages: StoredMessage[] } | undefined;
    const fetchImpl = vi.fn(async (_url: string, init?: { method?: string; body?: string }) => {
      if (!init?.method || init.method === 'GET') {
        return { ok: true, status: 200, text: async () => JSON.stringify({ conversations: [remote], messages: [remoteMessage] }) };
      }
      pushedBody = JSON.parse(init.body ?? '{}');
      return { ok: true, status: 201, statusText: 'Created' };
    });
    vi.stubGlobal('fetch', fetchImpl);

    const config: SyncCloudConfig = { type: 'webdav', url: 'https://dav.example.com/sync.json' };
    const ctx = new Context();
    ctx.provide('storage', storage);
    const fiber = await ctx.use(SyncCloudService, config).await();
    try {
      const result = await ctx.sync.sync();
      expect(result.pulled).toBe(true);
      expect(result.conflicts).toEqual([]);

      expect((await storage.listConversations()).map((c) => c.id).sort()).toEqual(['local-1', 'remote-1']);
      expect((await storage.listMessages('remote-1')).map((m) => m.id)).toEqual(['rm1']);

      expect(pushedBody?.conversations.map((c) => c.id).sort()).toEqual(['local-1', 'remote-1']);
      expect(pushedBody?.messages.map((m) => m.id).sort()).toEqual(['lm1', 'rm1']);
    } finally {
      await fiber.dispose();
    }
  });

  it('远端快照缺失时（pull 返回 undefined）仍能完成推送，pulled 为 false 且无冲突', async () => {
    const storage = createMockStorage([conversation('only', '2026-01-01T00:00:00.000Z', 't')]);
    const fetchImpl = vi.fn(async (_url: string, init?: { method?: string }) => {
      if (!init?.method || init.method === 'GET') return { ok: false, status: 404 };
      return { ok: true, status: 201, statusText: 'Created' };
    });
    vi.stubGlobal('fetch', fetchImpl);

    const config: SyncCloudConfig = { type: 'webdav', url: 'https://dav.example.com/sync.json' };
    const ctx = new Context();
    ctx.provide('storage', storage);
    const fiber = await ctx.use(SyncCloudService, config).await();
    try {
      const result = await ctx.sync.sync();
      expect(result.pulled).toBe(false);
      expect(result.conflicts).toEqual([]);
    } finally {
      await fiber.dispose();
    }
  });

  it('本地与远端同一对话更新时间不同时产生冲突，默认远端新则覆盖本地并上报', async () => {
    const localOlder = conversation('shared', '2026-01-01T00:00:00.000Z', 'local-version');
    const storage = createMockStorage([localOlder]);
    const remoteNewer = conversation('shared', '2026-01-05T00:00:00.000Z', 'remote-version');
    const fetchImpl = vi.fn(async (_url: string, init?: { method?: string }) => {
      if (!init?.method || init.method === 'GET') {
        return { ok: true, status: 200, text: async () => JSON.stringify({ conversations: [remoteNewer], messages: [] }) };
      }
      return { ok: true, status: 201, statusText: 'Created' };
    });
    vi.stubGlobal('fetch', fetchImpl);

    const config: SyncCloudConfig = { type: 'webdav', url: 'https://dav.example.com/sync.json' };
    const ctx = new Context();
    ctx.provide('storage', storage);
    const fiber = await ctx.use(SyncCloudService, config).await();
    try {
      const result = await ctx.sync.sync();
      expect(result.conflicts).toEqual([
        { kind: 'conversation', id: 'shared', localUpdatedAt: localOlder.updatedAt, remoteUpdatedAt: remoteNewer.updatedAt, resolved: 'remote' },
      ]);
      expect((await storage.getConversation('shared'))?.title).toBe('remote-version');
    } finally {
      await fiber.dispose();
    }
  });
});
