import type { Conversation } from '@whikol/core';
import type { StoredMessage } from '@whikol/sdk';
import { describe, expect, it } from 'vitest';
import { mergeSnapshots } from '../merge.js';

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
  it('合并本地独有、远端独有以及双方都有但未变化的对话，消息按 id 去重', () => {
    const local = {
      conversations: [conversation('a', '2026-01-01T00:00:00.000Z'), conversation('b', '2026-01-02T00:00:00.000Z')],
      messages: [message('m1', 'a')],
    };
    const remote = {
      conversations: [conversation('b', '2026-01-02T00:00:00.000Z'), conversation('c', '2026-01-03T00:00:00.000Z')],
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
    const result = mergeSnapshots({ conversations: [older], messages: [] }, { conversations: [newer], messages: [] });
    expect(result.conflicts).toEqual([
      { kind: 'conversation', id: 'x', localUpdatedAt: older.updatedAt, remoteUpdatedAt: newer.updatedAt, resolved: 'remote' },
    ]);
    expect(result.snapshot.conversations[0].title).toBe('remote-newer');

    const staleRemote = conversation('x', '2025-12-01T00:00:00.000Z', { title: 'remote-stale' });
    const result2 = mergeSnapshots({ conversations: [newer], messages: [] }, { conversations: [staleRemote], messages: [] });
    expect(result2.conflicts[0]?.resolved).toBe('local');
    expect(result2.snapshot.conversations[0].title).toBe('remote-newer');
  });

  it('remote 为 undefined 时直接返回本地快照原样，无冲突', () => {
    const local = { conversations: [conversation('a', '2026-01-01T00:00:00.000Z')], messages: [message('m1', 'a')] };
    const result = mergeSnapshots(local, undefined);
    expect(result.conflicts).toEqual([]);
    expect(result.snapshot.conversations).toEqual(local.conversations);
    expect(result.snapshot.messages).toEqual(local.messages);
  });
});
