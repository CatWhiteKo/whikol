import { randomUUID } from 'node:crypto';
import type { ConversationSnapshot, DeletedMessageSnapshot, StorageService } from '@whikol/sdk';
import type { WhikolKernel } from './kernel.js';
import { assertConversationIdle } from './conversation-activity.js';
import type { MemoryConversationSnapshot, MemoryVectorService } from '@whikol/plugin-memory-vector';

interface UndoSlot {
  token: string;
  history: ConversationSnapshot;
  memories: MemoryConversationSnapshot;
}

export class ConversationUndoUnavailable extends Error {}

export class ConversationUndo {
  private latest?: UndoSlot;
  private tail: Promise<unknown> = Promise.resolve();
  // 补偿也失败时保留故障快照并停止继续变更，不能返回成功或悄悄丢弃待恢复内容。
  private fault?: { error: AggregateError; history: ConversationSnapshot | DeletedMessageSnapshot; memories?: MemoryConversationSnapshot };

  private serial<T>(operation: () => T): Promise<T> {
    const pending = this.tail.then(() => {
      if (this.fault) throw this.fault.error;
      return operation();
    });
    this.tail = pending.catch(() => undefined);
    return pending;
  }

  remove(storage: StorageService, memory: MemoryVectorService | undefined, id: string, kernel?: WhikolKernel): Promise<string | undefined> {
    return this.serial(() => {
      if (kernel) assertConversationIdle(kernel, id);
      const history = storage.takeConversation(id);
      if (!history) return;
      let memories: MemoryConversationSnapshot = [];
      try {
        memories = memory?.takeConversation(id) ?? [];
      } catch (error) {
        // 两个数据库间不 await，普通失败立即精确补偿；后续新建、同步和消息不能插入补偿间隙。
        try { storage.restoreConversation(history, false); }
        catch (rollback) {
          const failure = new AggregateError([error, rollback], '删除对话失败且补偿失败');
          this.fault = { error: failure, history };
          throw failure;
        }
        throw error;
      }
      const token = randomUUID();
      this.latest = { token, history, memories };
      return token;
    });
  }

  removeMessage(storage: StorageService, memory: MemoryVectorService | undefined, id: string, messageId: string, kernel: WhikolKernel) {
    return this.serial(() => {
      assertConversationIdle(kernel, id);
      const history = storage.takeMessage(id, messageId);
      if (!history) return;
      try { memory?.takeMessage(id, messageId); }
      catch (error) {
        // 第二库普通失败时精确恢复行号与版本，不消费整会话撤销槽。
        try { storage.restoreMessage(history); }
        catch (rollback) {
          const failure = new AggregateError([error, rollback], '删除消息失败且补偿失败');
          this.fault = { error: failure, history };
          throw failure;
        }
        throw error;
      }
      return history.remaining;
    });
  }

  restore(storage: StorageService, memory: MemoryVectorService | undefined, token: string, kernel?: WhikolKernel) {
    return this.serial(() => {
      const slot = this.latest;
      if (!slot || slot.token !== token) throw new ConversationUndoUnavailable('撤销已失效');
      if (kernel) assertConversationIdle(kernel, slot.history.conversation.id);
      const restored = storage.restoreDeletedConversation(slot.history);
      const conversation = restored.conversation;
      try {
        if (slot.memories.length && !memory) throw new Error('记忆服务不可用');
        memory?.restoreConversation(slot.memories);
      } catch (error) {
        try {
          // 失败撤销必须连同 restore 事件一起撤回；不能产生新的 delete 阻断原令牌重试。
          restored.rollback();
        } catch (rollback) {
          const failure = new AggregateError([error, rollback], '恢复对话失败且补偿失败');
          this.fault = { error: failure, history: slot.history, memories: slot.memories };
          throw failure;
        }
        throw error;
      }
      // 所有步骤成功才消费一次性令牌；冲突和可补偿错误都允许用户重试同一槽。
      this.latest = undefined;
      return conversation;
    });
  }
}
