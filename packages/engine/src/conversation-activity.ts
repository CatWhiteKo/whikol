import type { WhikolKernel } from './kernel.js';

const active = new WeakMap<WhikolKernel, Map<string, number>>();
const syncing = new WeakMap<WhikolKernel, Set<string>>();
const faults = new WeakMap<WhikolKernel, AggregateError>();
export class ConversationBusy extends Error {
  constructor(message = '会话正在生成回复，请等待完成后再操作') { super(message); }
}
function assertWritable(kernel: WhikolKernel, id: string): void {
  const fault = faults.get(kernel);
  if (fault) throw fault;
  if (syncing.get(kernel)?.has(id)) throw new ConversationBusy('会话正在同步删除或恢复，请稍后重试');
}
export function assertConversationIdle(kernel: WhikolKernel, id: string): void {
  assertWritable(kernel, id);
  if (active.get(kernel)?.get(id)) throw new ConversationBusy();
}
export function lockConversationsForSync(kernel: WhikolKernel, ids: readonly string[]): () => void {
  // 全部检查通过后再上锁，不能因其中一个正在生成而留下部分锁。
  for (const id of ids) assertConversationIdle(kernel, id);
  const held = syncing.get(kernel) ?? new Set<string>();
  syncing.set(kernel, held);
  for (const id of ids) held.add(id);
  let released = false;
  return () => {
    if (released) return;
    released = true;
    for (const id of ids) held.delete(id);
  };
}
export function failConversationMutations(kernel: WhikolKernel, error: AggregateError): void {
  // 跨库补偿失败后停止后续聊天和删除，保留原故障供恢复，避免继续放大不一致。
  faults.set(kernel, error);
}
export function beginConversationActivity(kernel: WhikolKernel, id: string): () => void {
  // 同一历史只允许一条生成链；否则并行流会把工具调用和结果交错持久化。
  assertConversationIdle(kernel, id);
  const counts = active.get(kernel) ?? new Map<string, number>();
  active.set(kernel, counts);
  counts.set(id, (counts.get(id) ?? 0) + 1);
  // 统一放在 runChat 的 finally 中释放，HTTP、WS 与编排调用共享同一删除边界。
  return () => {
    const count = (counts.get(id) ?? 1) - 1;
    if (count) counts.set(id, count);
    else counts.delete(id);
  };
}
