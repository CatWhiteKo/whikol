import { PreferenceVersionsSchema, type Conversation } from '@whikol/core';
import { activeDeletionTargets, mergeDeletionEvents, type StoredMessage } from '@whikol/sdk';
import type { MergeResult, SyncConflict, SyncSnapshot } from './types.js';
import { assertValidSnapshot } from './validate.js';

function laterConversation(local: Conversation, remote: Conversation): { winner: Conversation; resolved: 'local' | 'remote' } {
  // 带时区偏移的时间戳须比较实际时刻，字符串顺序不能判断哪次编辑更晚。
  if (Date.parse(remote.updatedAt) > Date.parse(local.updatedAt)) return { winner: remote, resolved: 'remote' };
  return { winner: local, resolved: 'local' };
}

export function mergeSnapshots(local: SyncSnapshot, remote: SyncSnapshot | undefined): MergeResult {
  assertValidSnapshot(local);
  if (remote !== undefined) assertValidSnapshot(remote);
  const deletionEvents = mergeDeletionEvents(local.deletionEvents, remote?.deletionEvents ?? []);
  const targets = activeDeletionTargets(deletionEvents);
  const deletedConversations = new Set(targets.filter(target => target.kind === 'conversation').map(target => target.conversationId));
  const deletedMessages = new Set(targets.filter(target => target.kind === 'message').map(target => JSON.stringify([target.conversationId, target.messageId])));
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

  const merged = {};
  for (const key of ['theme', 'language'] as const) {
    const left = local.preferences?.[key], right = remote?.preferences?.[key];
    if (!left && !right) continue;
    const delta = left && right ? Date.parse(right.updatedAt) - Date.parse(left.updatedAt) : 0;
    // 同时编辑时按值排序打破平局，使两台设备以任一同步顺序都能收敛。
    const takeRemote = !left || Boolean(right && (delta > 0 || (delta === 0 && right.value > left.value)));
    Object.assign(merged, { [key]: takeRemote ? right : left });
    if (left && right && left.value !== right.value) conflicts.push({
      kind: 'preference', id: key, localUpdatedAt: left.updatedAt, remoteUpdatedAt: right.updatedAt, resolved: takeRemote ? 'remote' : 'local',
    });
  }
  // 删除事件跨轮保留；旧设备再上传原记录也不能让仍被删除的会话或消息复活。
  const snapshot: SyncSnapshot = {
      protocolVersion: 2,
      deletionEvents,
      ...(Object.keys(merged).length ? { preferences: PreferenceVersionsSchema.parse(merged) } : {}),
      conversations: Array.from(conversations.values()).filter(item => !deletedConversations.has(item.id)),
      messages: Array.from(messages.values()).filter(item => !deletedConversations.has(item.conversationId) &&
        !deletedMessages.has(JSON.stringify([item.conversationId, item.id]))),
  };
  // 只过滤明确删除的目标；若会破坏工具配对，应整体拒绝，不能替用户多删另一条消息。
  assertValidSnapshot(snapshot);
  return {
    snapshot,
    conflicts,
  };
}
