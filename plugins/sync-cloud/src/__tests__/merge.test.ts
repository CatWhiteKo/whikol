import type { Conversation } from '@whikol/core';
import type { DeletionEvent, StoredMessage } from '@whikol/sdk';
import { describe, expect, it } from 'vitest';
import { mergeSnapshots } from '../merge.js';
import type { SyncSnapshot } from '../types.js';

function conversation(id: string, updatedAt: string, overrides: Partial<Conversation> = {}): Conversation {
  return {
    id,
    title: overrides.title ?? `title-${id}`,
    agentId: overrides.agentId,
    modelId: overrides.modelId,
    createdAt: overrides.createdAt ?? updatedAt,
    updatedAt,
    pinned: overrides.pinned ?? false,
    archived: overrides.archived ?? false,
  };
}

function message(id: string, conversationId: string): StoredMessage {
  return {
    id,
    conversationId,
    createdAt: '2026-01-01T00:00:00.000Z',
    role: 'user',
    content: [{ type: 'text', text: 'hi' }],
  };
}

describe('mergeSnapshots', () => {
  const snapshot = (overrides: Partial<SyncSnapshot> = {}): SyncSnapshot => ({ protocolVersion: 2, deletionEvents: [], conversations: [], messages: [], ...overrides });
  const deleted = (id: string, messageId?: string): DeletionEvent => ({ id, type: 'delete', target: messageId
    ? { kind: 'message', conversationId: 'a', messageId } : { kind: 'conversation', conversationId: 'a' } });

  it('删除会话跨多轮传播，旧设备的会话及消息不能复活，独立会话不受影响', () => {
    const stale = snapshot({ conversations: [conversation('a', '2026-01-01'), conversation('b', '2026-01-02')], messages: [message('m1', 'a'), message('m2', 'b')] });
    const local = snapshot({ deletionEvents: [deleted('delete-a')] });
    const first = mergeSnapshots(local, stale).snapshot;
    const second = mergeSnapshots(stale, first).snapshot;
    for (const result of [first, second]) {
      expect(result.conversations.map(item => item.id)).toEqual(['b']);
      expect(result.messages.map(item => item.id)).toEqual(['m2']);
      expect(result.deletionEvents).toEqual([deleted('delete-a')]);
    }
    expect(stale.messages).toHaveLength(2);
  });

  it('单条消息删除跨轮保留，只过滤精确会话与消息目标', () => {
    const stale = snapshot({ conversations: [conversation('a', '2026-01-01')], messages: [message('m1', 'a'), message('m2', 'a')] });
    const first = mergeSnapshots(stale, snapshot({ deletionEvents: [deleted('delete-m1', 'm1')] })).snapshot;
    const second = mergeSnapshots(first, stale).snapshot;
    expect(second.conversations).toEqual(stale.conversations);
    expect(second.messages.map(item => item.id)).toEqual(['m2']);
    expect(second.deletionEvents).toEqual([deleted('delete-m1', 'm1')]);
  });

  it('restore仅撤销引用的delete，同一目标的独立删除仍生效，全部恢复后才允许旧记录回流', () => {
    const deleteA = deleted('delete-a'), deleteB = deleted('delete-b');
    const restoredA: DeletionEvent = { id: 'restore-a', type: 'restore', deleteId: 'delete-a' };
    const restoredB: DeletionEvent = { id: 'restore-b', type: 'restore', deleteId: 'delete-b' };
    const records = { conversations: [conversation('a', '2026-01-01')], messages: [message('m1', 'a')] };
    const first = mergeSnapshots(snapshot({ ...records, deletionEvents: [deleteA, restoredA] }), snapshot({ deletionEvents: [deleteB] })).snapshot;
    expect(first.conversations).toEqual([]);
    const second = mergeSnapshots(first, snapshot({ ...records, deletionEvents: [deleteB, restoredB] })).snapshot;
    expect(second.conversations).toEqual(records.conversations);
    expect(second.messages).toEqual(records.messages);
    expect(second.deletionEvents.map(item => item.id)).toEqual(['delete-a', 'delete-b', 'restore-a', 'restore-b']);
    expect(mergeSnapshots(snapshot({ ...records, deletionEvents: [deleteB, restoredB] }), first).snapshot).toEqual(second);
  });

  it('同一事件ID内容冲突或restore缺少真实delete时拒绝整轮合并', () => {
    expect(() => mergeSnapshots(snapshot({ deletionEvents: [deleted('same')] }), snapshot({ deletionEvents: [deleted('same', 'm1')] }))).toThrow();
    expect(() => mergeSnapshots(snapshot({ deletionEvents: [{ id: 'restore', type: 'restore', deleteId: 'unknown' }] }), undefined)).toThrow();
  });

  it('删除一半工具链拒绝同步，不静默删除另一半；明确删除配对两条或整个会话才允许', () => {
    const use: StoredMessage = { ...message('use', 'a'), role: 'assistant', content: [{ type: 'tool_use', id: 'call', name: 'lookup', input: {} }] };
    const result: StoredMessage = { ...message('result', 'a'), role: 'tool', content: [{ type: 'tool_result', toolUseId: 'call', content: 'ok' }] };
    const stale = snapshot({ conversations: [conversation('a', '2026-01-01')], messages: [use, result] });
    expect(() => mergeSnapshots(stale, snapshot({ deletionEvents: [deleted('delete-use', 'use')] }))).toThrow('配对冲突');
    expect(stale.messages).toEqual([use, result]);
    expect(mergeSnapshots(stale, snapshot({ deletionEvents: [deleted('delete-use', 'use'), deleted('delete-result', 'result')] })).snapshot.messages).toEqual([]);
    expect(mergeSnapshots(stale, snapshot({ deletionEvents: [deleted('delete-conversation')] })).snapshot.conversations).toEqual([]);
  });
  it('合并本地独有、远端独有以及双方都有但未变化的对话，消息按 id 去重', () => {
    const local = {
      protocolVersion: 2 as const, deletionEvents: [],
      conversations: [conversation('a', '2026-01-01T00:00:00.000Z'), conversation('b', '2026-01-02T00:00:00.000Z')],
      messages: [message('m1', 'a')],
    };
    const remote = {
      protocolVersion: 2 as const, deletionEvents: [],
      conversations: [conversation('a', '2026-01-01T00:00:00.000Z'), conversation('b', '2026-01-02T00:00:00.000Z'), conversation('c', '2026-01-03T00:00:00.000Z')],
      messages: [message('m1', 'a'), message('m2', 'c')],
    };
    const { snapshot, conflicts } = mergeSnapshots(local, remote);
    expect(conflicts).toEqual([]);
    expect(snapshot.conversations.map((c) => c.id).sort()).toEqual(['a', 'b', 'c']);
    expect(snapshot.messages.map((m) => m.id).sort()).toEqual(['m1', 'm2']);
  });

  it('远端更新时产生冲突并以远端为准（last-write-wins），远端更旧时保留本地且不记冲突', () => {
    const newer = conversation('x', '2026-01-05T00:00:00.000Z', { title: 'remote-newer' });
    const older = conversation('x', '2026-01-01T00:00:00.000Z', { title: 'local' });
    const result = mergeSnapshots({ protocolVersion: 2, deletionEvents: [], conversations: [older], messages: [] }, { protocolVersion: 2, deletionEvents: [], conversations: [newer], messages: [] });
    expect(result.conflicts).toEqual([
      { kind: 'conversation', id: 'x', localUpdatedAt: older.updatedAt, remoteUpdatedAt: newer.updatedAt, resolved: 'remote' },
    ]);
    expect(result.snapshot.conversations[0].title).toBe('remote-newer');

    const staleRemote = conversation('x', '2025-12-01T00:00:00.000Z', { title: 'remote-stale' });
    const result2 = mergeSnapshots({ protocolVersion: 2, deletionEvents: [], conversations: [newer], messages: [] }, { protocolVersion: 2, deletionEvents: [], conversations: [staleRemote], messages: [] });
    expect(result2.conflicts[0]?.resolved).toBe('local');
    expect(result2.snapshot.conversations[0].title).toBe('remote-newer');
  });

  it('remote 为 undefined 时直接返回本地快照原样，无冲突', () => {
    const local = { protocolVersion: 2 as const, deletionEvents: [], conversations: [conversation('a', '2026-01-01T00:00:00.000Z')], messages: [message('m1', 'a')] };
    const result = mergeSnapshots(local, undefined);
    expect(result.conflicts).toEqual([]);
    expect(result.snapshot.conversations).toEqual(local.conversations);
    expect(result.snapshot.messages).toEqual(local.messages);
  });
});
