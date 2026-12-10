export type DeletionTarget =
  | { kind: 'conversation'; conversationId: string }
  | { kind: 'message'; conversationId: string; messageId: string };
export type DeletionEvent =
  | { id: string; type: 'delete'; target: DeletionTarget }
  | { id: string; type: 'restore'; deleteId: string };

function canonical(event: DeletionEvent): string {
  return event.type === 'restore' ? JSON.stringify([event.id, event.type, event.deleteId])
    : JSON.stringify([event.id, event.type, event.target.kind, event.target.conversationId,
      event.target.kind === 'message' ? event.target.messageId : null]);
}
function nonempty(value: unknown): value is string { return typeof value === 'string' && value.length > 0; }
export function assertValidDeletionEvents(value: unknown): asserts value is readonly DeletionEvent[] {
  if (!Array.isArray(value)) throw new Error('同步删除事件无效');
  const ids = new Map<string, DeletionEvent>();
  for (const item of value) {
    if (!item || typeof item !== 'object' || !nonempty(item.id)) throw new Error('同步删除事件无效');
    if (item.type === 'delete') {
      const target = item.target;
      if (!target || !nonempty(target.conversationId) ||
        (target.kind !== 'conversation' && target.kind !== 'message') ||
        (target.kind === 'message' && !nonempty(target.messageId)) ||
        Object.keys(item).sort().join(',') !== 'id,target,type' ||
        Object.keys(target).sort().join(',') !== (target.kind === 'message' ? 'conversationId,kind,messageId' : 'conversationId,kind'))
        throw new Error('同步删除目标无效');
    } else if (item.type !== 'restore' || !nonempty(item.deleteId) || Object.keys(item).sort().join(',') !== 'deleteId,id,type') {
      throw new Error('同步撤销事件无效');
    }
    if (ids.has(item.id)) throw new Error('同步删除事件 ID 重复');
    ids.set(item.id, item as DeletionEvent);
  }
  for (const event of ids.values()) {
    if (event.type === 'restore' && ids.get(event.deleteId)?.type !== 'delete') throw new Error('撤销缺少原始删除事件');
  }
}
export function mergeDeletionEvents(...sets: readonly (readonly DeletionEvent[])[]): DeletionEvent[] {
  const result = new Map<string, DeletionEvent>();
  for (const events of sets) {
    assertValidDeletionEvents(events);
    for (const event of events) {
      const existing = result.get(event.id);
      if (existing && canonical(existing) !== canonical(event)) throw new Error('同步删除事件 ID 冲突');
      result.set(event.id, structuredClone(event));
    }
  }
  return [...result.values()].sort((a, b) => a.id < b.id ? -1 : a.id > b.id ? 1 : 0);
}
export function activeDeletionEvents(events: readonly DeletionEvent[]): Extract<DeletionEvent, { type: 'delete' }>[] {
  assertValidDeletionEvents(events);
  const restored = new Set(events.filter(event => event.type === 'restore').map(event => event.deleteId));
  // 撤销只取消精确事件；另一设备独立删除同一实体仍然生效。
  return events.filter((event): event is Extract<DeletionEvent, { type: 'delete' }> => event.type === 'delete' && !restored.has(event.id));
}
export function activeDeletionTargets(events: readonly DeletionEvent[]): DeletionTarget[] {
  const unique = new Map<string, DeletionTarget>();
  for (const event of activeDeletionEvents(events)) {
    const target = event.target;
    unique.set(JSON.stringify([target.kind, target.conversationId, target.kind === 'message' ? target.messageId : null]), target);
  }
  return [...unique.values()];
}
