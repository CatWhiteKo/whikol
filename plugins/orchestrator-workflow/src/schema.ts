import { z } from 'zod';

const id = z.string().trim().min(1);
const NodeSchema = z.object({
  id, type: z.enum(['input', 'agent', 'tool', 'condition', 'merge', 'output']),
  x: z.number().finite(), y: z.number().finite(), agentId: id.optional(), prompt: z.string().optional(),
  toolName: id.optional(), arguments: z.record(z.string(), z.unknown()).optional(), contains: z.string().min(1).optional(),
});
const EdgeSchema = z.object({ from: id, to: id, when: z.enum(['true', 'false']).optional() });
const GraphSchema = z.object({ name: z.string().optional(), nodes: z.array(NodeSchema).min(1), edges: z.array(EdgeSchema) });
export type Workflow = z.infer<typeof GraphSchema>;
export type WorkflowNode = Workflow['nodes'][number];

// 采用拓扑顺序，即使画布上的节点被重新排列，前置节点也总在后继节点之前执行。
export function orderNodes(graph: Workflow) {
  const counts = new Map(graph.nodes.map(node => [node.id, 0]));
  const outgoing = new Map<string, string[]>();
  for (const edge of graph.edges) {
    counts.set(edge.to, (counts.get(edge.to) ?? 0) + 1);
    const targets = outgoing.get(edge.from) ?? [];
    targets.push(edge.to);
    outgoing.set(edge.from, targets);
  }
  const ready = graph.nodes.map(node => node.id).filter(id => counts.get(id) === 0);
  for (let index = 0; index < ready.length; index++) {
    for (const next of outgoing.get(ready[index]) ?? []) {
      const count = counts.get(next)! - 1;
      counts.set(next, count);
      if (count === 0) ready.push(next);
    }
  }
  return ready;
}

export const WorkflowSchema = GraphSchema.superRefine((graph, ctx) => {
  const issue = (message: string) => ctx.addIssue({ code: 'custom', message });
  const nodes = new Map(graph.nodes.map(node => [node.id, node]));
  if (nodes.size !== graph.nodes.length) issue('节点 ID 不能重复');
  if (!graph.nodes.some(node => node.type === 'input')) issue('工作流需要输入节点');
  if (!graph.nodes.some(node => node.type === 'output')) issue('工作流需要输出节点');
  const incoming = new Set<string>(), outgoing = new Set<string>(), pairs = new Set<string>();
  for (const edge of graph.edges) {
    const from = nodes.get(edge.from);
    if (!from || !nodes.has(edge.to)) { issue('连线包含未知节点'); continue; }
    if (Boolean(edge.when) !== (from.type === 'condition')) issue('条件节点的出线须标记 true 或 false，其他出线不能标记');
    const pair = JSON.stringify([edge.from, edge.to, edge.when]);
    if (pairs.has(pair)) issue('同一连线不能重复');
    pairs.add(pair);
    incoming.add(edge.to);
    outgoing.add(edge.from);
  }
  for (const node of graph.nodes) {
    if (incoming.has(node.id) === (node.type === 'input')) issue(`节点 ${node.id} 的输入连线无效`);
    if (outgoing.has(node.id) === (node.type === 'output')) issue(`节点 ${node.id} 的输出连线无效`);
    if ((node.type === 'agent' || node.type === 'tool') && !node.agentId) issue(`节点 ${node.id} 缺少角色`);
    if (node.type === 'tool' && !node.toolName) issue(`节点 ${node.id} 缺少工具名`);
    if (node.type === 'condition' && !node.contains) issue(`节点 ${node.id} 缺少匹配内容`);
  }
  if (orderNodes(graph).length !== graph.nodes.length) issue('工作流不允许循环');
});
