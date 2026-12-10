import { activeDeletionTargets, mergeDeletionEvents, type SyncApplyReceipt, type SyncHistory } from '@whikol/sdk';
import type { MemoryConversationSnapshot } from '@whikol/plugin-memory-vector';
import type { WhikolKernel } from './kernel.js';
import { failConversationMutations, lockConversationsForSync } from './conversation-activity.js';

/** 与云厂商无关的主库/向量库协调能力，由 Cordis 上下文提供给同步插件。 */
export class HistorySyncCoordinator {
  // 补偿失败时保留实际向量快照，不能重建向量并覆盖人工编辑内容。
  private fault?: { error: AggregateError; memories: MemoryConversationSnapshot[]; receipt: SyncApplyReceipt };

  constructor(private readonly kernel: WhikolKernel) {}

  begin(snapshot: SyncHistory): () => void {
    if (this.fault) throw this.fault.error;
    const storage = this.kernel.ctx.storage;
    if (!storage) throw new Error('同步需要存储服务');
    const current = storage.exportSyncHistory();
    const events = mergeDeletionEvents(snapshot.deletionEvents, current.deletionEvents);
    const ids = new Set([
      ...activeDeletionTargets(snapshot.deletionEvents),
      ...activeDeletionTargets(current.deletionEvents),
    ].map(target => target.conversationId));
    const known = new Set(current.deletionEvents.map(event => event.id));
    const deletes = new Map(events.filter(event => event.type === 'delete').map(event => [event.id, event.target]));
    // 新到达的撤销也会改变历史；不能在生成中恢复一段旧历史或让本地撤销越过上传边界。
    for (const event of snapshot.deletionEvents) {
      if (event.type === 'restore' && !known.has(event.id)) ids.add(deletes.get(event.deleteId)!.conversationId);
    }
    return lockConversationsForSync(this.kernel, [...ids]);
  }

  apply(snapshot: SyncHistory, baseline: SyncHistory): void {
    if (this.fault) throw this.fault.error;
    const storage = this.kernel.ctx.storage;
    if (!storage) throw new Error('同步需要存储服务');
    const receipt = storage.applySyncHistory(snapshot, baseline);
    const memory = this.kernel.ctx.memoryVector;
    if (!memory) return;
    const removed: MemoryConversationSnapshot[] = [];
    try {
      // 此临界段不 await；同步导入和实际关联记忆清理之间不允许新消息插入。
      for (const target of receipt.deletedTargets) {
        removed.push(target.kind === 'conversation' ? memory.takeConversation(target.conversationId)
          : memory.takeMessage(target.conversationId, target.messageId));
      }
    } catch (error) {
      const failures: unknown[] = [error];
      for (const entries of removed.reverse()) {
        try { memory.restoreConversation(entries); }
        catch (rollback) { failures.push(rollback); }
      }
      try { receipt.rollback(); }
      catch (rollback) { failures.push(rollback); }
      if (failures.length > 1) {
        const failure = new AggregateError(failures, '同步删除失败且跨库补偿失败，已停止会话变更');
        this.fault = { error: failure, memories: removed, receipt };
        failConversationMutations(this.kernel, failure);
        this.kernel.logger.error({ failure: 'history-sync-rollback' }, '同步删除补偿失败');
        throw failure;
      }
      throw error;
    }
  }
}
