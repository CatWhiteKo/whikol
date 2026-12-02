import { MessageSchema, PreferenceVersionsSchema } from '@whikol/core';
import { assertValidDeletionEvents, hasBalancedToolMessages } from '@whikol/sdk';
import { z } from 'zod';
import type { SyncSnapshot } from './types.js';
const idSchema = z.string().min(1);
const timestampSchema = z.string().refine((value) => Number.isFinite(Date.parse(value)));
const snapshotSchema = z.object({
  protocolVersion: z.literal(2),
  deletionEvents: z.array(z.unknown()),
  preferences: PreferenceVersionsSchema.optional(),
  conversations: z.array(z.object({
    id: idSchema, title: z.string(), agentId: idSchema.optional(), modelId: idSchema.optional(),
    createdAt: timestampSchema, updatedAt: timestampSchema, archived: z.boolean(), pinned: z.boolean(),
  })),
  messages: z.array(MessageSchema.extend({
    id: idSchema, conversationId: idSchema, createdAt: timestampSchema, parentId: idSchema.optional(),
  })),
}).strict();

export function assertValidSnapshot(value: unknown): asserts value is SyncSnapshot {
  if (!value || typeof value !== 'object' || !('protocolVersion' in value) || value.protocolVersion !== 2)
    throw new Error('不支持的同步协议版本，仅接受 protocolVersion 2');
  const result = snapshotSchema.safeParse(value);
  if (!result.success) throw new Error('同步快照字段无效');
  assertValidDeletionEvents(result.data.deletionEvents);
  const { conversations, messages } = result.data;
  const conversationIds = new Set(conversations.map((item) => item.id));
  const byId = new Map(messages.map((item) => [item.id, item]));
  if (conversationIds.size !== conversations.length || byId.size !== messages.length) {
    throw new Error('同步快照包含重复 ID');
  }
  const checked = new Set<string>();
  const byConversation = new Map<string, typeof messages>();
  for (const message of messages) {
    if (!conversationIds.has(message.conversationId)) throw new Error('消息缺少所属会话');
    const group = byConversation.get(message.conversationId) ?? [];
    group.push(message);
    byConversation.set(message.conversationId, group);
    // 分支允许父消息排在子消息之后；沿索引检查整条链，并复用已经确认无环的链。
    const chain = new Set<string>();
    let current = message;
    while (!checked.has(current.id)) {
      if (chain.has(current.id)) throw new Error('消息父链存在环');
      chain.add(current.id);
      if (!current.parentId) break;
      const parent = byId.get(current.parentId);
      // 重新生成的回复引用原会话中的消息，原会话也可能已被用户删除。
      if (!parent) break;
      current = parent;
    }
    for (const id of chain) checked.add(id);
  }
  for (const group of byConversation.values()) {
    if (!hasBalancedToolMessages(group))
      throw new Error('同步快照工具调用与结果配对冲突');
  }
}


