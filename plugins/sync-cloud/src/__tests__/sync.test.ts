import type { Conversation } from '@whikol/core';
import { Context, type StorageService, type StoredMessage } from '@whikol/sdk';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { SyncCloudService, type SyncCloudConfig } from '../index.js';
import type { SyncSnapshot } from '../types.js';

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
    recoverInterruptedToolCalls: () => { throw new Error('云同步夹具不执行启动恢复'); },
    exportSyncHistory: () => ({ protocolVersion: 2, deletionEvents: [], conversations: Array.from(conversations.values()), messages: Array.from(messages.values()) }),
    applySyncHistory: () => { throw new Error('无协调器的同步夹具通过 importSyncHistory 应用'); },
    restoreDeletedConversation: () => { throw new Error('同步夹具不执行对话撤销'); },
    takeConversation: () => { throw new Error('同步夹具不执行对话撤销'); },
    restoreConversation: () => { throw new Error('同步夹具不执行对话撤销'); },
    snapshotConversation: () => { throw new Error('同步夹具不执行历史消息分支'); },
    takeMessage: () => { throw new Error('同步夹具不执行消息删除'); },
    restoreMessage: () => { throw new Error('同步夹具不执行消息删除补偿'); },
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

const empty = (): SyncSnapshot => ({ protocolVersion: 2, deletionEvents: [], conversations: [], messages: [] });
function deferred() {
  let resolve!: () => void;
  const promise = new Promise<void>(done => { resolve = done; });
  return { promise, resolve };
}

async function mount(storage: StorageService, coordinator?: Context['historySyncCoordinator']) {
  const ctx = new Context();
  ctx.provide('storage', storage);
  if (coordinator) ctx.provide('historySyncCoordinator', coordinator);
  const fiber = await ctx.use(SyncCloudService, { type: 'webdav', url: 'https://dav.example.com/sync.json' }).await();
  return { service: ctx.sync, dispose: () => fiber.dispose() };
}

describe('SyncCloudService.sync', () => {
  it('整轮串行，上一轮拉取和本地应用完成之前下一轮不能收集或拉取', async () => {
    const storage = createMockStorage();
    const exports = vi.spyOn(storage, 'exportSyncHistory');
    const list = vi.spyOn(storage, 'listConversations');
    const { service, dispose } = await mount(storage);
    const pullStarted = deferred(), pullRelease = deferred(), applyStarted = deferred(), applyRelease = deferred();
    const pull = vi.spyOn(service.backend, 'pull').mockImplementationOnce(async () => { pullStarted.resolve(); await pullRelease.promise; return undefined; }).mockResolvedValue(undefined);
    const push = vi.spyOn(service.backend, 'push').mockResolvedValue();
    const apply = vi.spyOn(storage, 'importSyncHistory').mockImplementationOnce(async () => { applyStarted.resolve(); await applyRelease.promise; }).mockResolvedValue();
    try {
      const first = service.sync();
      await pullStarted.promise;
      const second = service.sync();
      await Promise.resolve();
      expect(exports).toHaveBeenCalledTimes(1);
      expect(pull).toHaveBeenCalledTimes(1);
      pullRelease.resolve();
      await applyStarted.promise;
      expect(exports).toHaveBeenCalledTimes(2);
      expect(pull).toHaveBeenCalledTimes(1);
      applyRelease.resolve();
      await Promise.all([first, second]);
      expect(exports).toHaveBeenCalledTimes(4);
      expect(push).toHaveBeenCalledTimes(2);
      expect(apply).toHaveBeenCalledTimes(2);
      expect(list).not.toHaveBeenCalled();
    } finally { await dispose(); }
  });

  it('拉取后重新导出，把网络等待期间的本地删除纳入本轮上传及应用基线', async () => {
    const record = conversation('a', '2026-01-01T00:00:00Z', 'old');
    const before = { ...empty(), conversations: [record], messages: [textMessage('m1', 'a', 'old body')] };
    const after: SyncSnapshot = { ...empty(), deletionEvents: [{ id: 'delete-a', type: 'delete', target: { kind: 'conversation', conversationId: 'a' } }] };
    const storage = createMockStorage();
    vi.spyOn(storage, 'exportSyncHistory').mockReturnValueOnce(before).mockReturnValueOnce(after);
    const apply = vi.spyOn(storage, 'importSyncHistory');
    const { service, dispose } = await mount(storage);
    vi.spyOn(service.backend, 'pull').mockResolvedValue(before);
    const push = vi.spyOn(service.backend, 'push').mockResolvedValue();
    try {
      await service.sync();
      expect(push).toHaveBeenCalledWith(after, before);
      expect(apply).toHaveBeenCalledWith(after, after);
    } finally { await dispose(); }
  });

  it.each(['push', 'apply'] as const)('%s失败仍释放协调器，后续同步可重试且不走无协调器导入路径', async phase => {
    const storage = createMockStorage();
    const order: string[] = [];
    const release = vi.fn(() => { order.push('release'); });
    const coordinator = { begin: vi.fn(() => { order.push('begin'); return release; }), apply: vi.fn(() => { order.push('apply'); }) };
    if (phase === 'apply') coordinator.apply.mockImplementationOnce(() => { order.push('apply'); throw new Error('apply failed'); });
    const fallback = vi.spyOn(storage, 'importSyncHistory');
    const { service, dispose } = await mount(storage, coordinator);
    vi.spyOn(service.backend, 'pull').mockResolvedValue(undefined);
    const push = vi.spyOn(service.backend, 'push').mockImplementation(async () => { order.push('push'); });
    if (phase === 'push') push.mockImplementationOnce(async () => { order.push('push'); throw new Error('push failed'); });
    try {
      await expect(service.sync()).rejects.toThrow(phase + ' failed');
      expect(release).toHaveBeenCalledTimes(1);
      expect(order).toEqual(phase === 'push' ? ['begin', 'push', 'release'] : ['begin', 'push', 'apply', 'release']);
      await expect(service.sync()).resolves.toEqual({ conflicts: [], pulled: false });
      expect(release).toHaveBeenCalledTimes(2);
      expect(fallback).not.toHaveBeenCalled();
      expect(order.slice(-4)).toEqual(['begin', 'push', 'apply', 'release']);
    } finally { await dispose(); }
  });

  it('本地协议无效在联网前拒绝，协调器begin拒绝时不推送或应用', async () => {
    const storage = createMockStorage();
    const exports = vi.spyOn(storage, 'exportSyncHistory').mockReturnValueOnce({ ...empty(), protocolVersion: 1 } as unknown as SyncSnapshot);
    const coordinator = { begin: vi.fn(() => { throw new Error('busy'); }), apply: vi.fn() };
    const { service, dispose } = await mount(storage, coordinator);
    const pull = vi.spyOn(service.backend, 'pull').mockResolvedValue(undefined);
    const push = vi.spyOn(service.backend, 'push').mockResolvedValue();
    try {
      await expect(service.sync()).rejects.toThrow('协议版本');
      expect(pull).not.toHaveBeenCalled();
      exports.mockReturnValue(empty());
      await expect(service.sync()).rejects.toThrow('busy');
      expect(push).not.toHaveBeenCalled();
      expect(coordinator.apply).not.toHaveBeenCalled();
    } finally { await dispose(); }
  });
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
        return { ok: true, status: 200, headers: new Headers({ etag: '"1"' }), text: async () => JSON.stringify({ protocolVersion: 2, deletionEvents: [], conversations: [remote], messages: [remoteMessage] }) };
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
        return { ok: true, status: 200, headers: new Headers({ etag: '"1"' }), text: async () => JSON.stringify({ protocolVersion: 2, deletionEvents: [], conversations: [remoteNewer], messages: [] }) };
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
