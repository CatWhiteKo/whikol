import type { Conversation } from '@whikol/core';
import type { StoredMessage } from '@whikol/sdk';
import type { MergeResult, SyncConflict, SyncSnapshot } from './types.js';

function laterConversation(local: Conversation, remote: Conversation): { winner: Conversation; resolved: 'local' | 'remote' } {
  // 带时区偏移的时间戳须比较实际时刻，字符串顺序不能判断哪次编辑更晚。
  if (Date.parse(remote.updatedAt) > Date.parse(local.updatedAt)) return { winner: remote, resolved: 'remote' };
  return { winner: local, resolved: 'local' };
}

export function mergeSnapshots(local: SyncSnapshot, remote: SyncSnapshot | undefined): MergeResult {
  const conflicts: SyncConflict[] = [];
  const conversations = new Map<string, Conversation>();
  for (const conversation of local.conversations) conversations.set(conversation.id, conversation);
  for (const remoteConversation of remote?.conversations ?? []) {
    const localConversation = conversations.get(remoteConversation.id);
    if (!localConversation) {
      conversations.set(remoteConversation.id, remoteConversation);
      continue;
    }
    if (localConversation.updatedAt === remoteConversation.updatedAt) continue;
    const { winner, resolved } = laterConversation(localConversation, remoteConversation);
    conversations.set(remoteConversation.id, winner);
    conflicts.push({
      kind: 'conversation',
      id: remoteConversation.id,
      localUpdatedAt: localConversation.updatedAt,
      remoteUpdatedAt: remoteConversation.updatedAt,
      resolved,
    });
  }

  // 消息只追加不修改，按 id 去重即可，不存在冲突。
  const messages = new Map<string, StoredMessage>();
  for (const message of local.messages) messages.set(message.id, message);
  for (const message of remote?.messages ?? []) {
    if (!messages.has(message.id)) messages.set(message.id, message);
  }

  return {
    snapshot: {
      conversations: Array.from(conversations.values()),
      messages: Array.from(messages.values()),
    },
    conflicts,
  };
}
