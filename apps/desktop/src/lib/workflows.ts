export const nodeTypes = ['input', 'agent', 'tool', 'condition', 'merge', 'output'] as const;
export type NodeType = typeof nodeTypes[number];
export interface FlowNode {
  id: string; type: NodeType; x: number; y: number; agentId?: string; prompt?: string;
  toolName?: string; arguments?: Record<string, unknown>; contains?: string;
}
export interface Edge { from: string; to: string; when?: 'true' | 'false' }
export interface Flow { nodes: FlowNode[]; edges: Edge[] }
export type Orchestration = { mode: 'basic'; goal: string; agentIds: string[] } |
  { mode: 'debate'; goal: string; agentIds: string[]; judgeId: string; rounds: number } |
  { mode: 'workflow'; goal: string; workflow: Flow };
export interface RunResult { output: string; steps: unknown[] }

export function preset(kind: 'echo' | 'map' | 'review'): Flow {
  const node = (id: string, type: NodeType, x: number, y: number): FlowNode => ({ id, type, x, y });
  const edge = (from: string, to: string): Edge => ({ from, to });
  // 首次运行只经过输入和输出节点，无需预先配置模型、角色或工具。
  if (kind === 'echo') return {
    nodes: [node('input', 'input', 20, 60), node('output', 'output', 240, 60)],
    edges: [edge('input', 'output')],
  };
  if (kind === 'review') return {
    nodes: [node('input', 'input', 20, 70), node('draft', 'agent', 195, 70), node('review', 'agent', 370, 70), node('output', 'output', 545, 70)],
    edges: [edge('input', 'draft'), edge('draft', 'review'), edge('review', 'output')],
  };
  return {
    nodes: [node('input', 'input', 20, 95), node('map-a', 'agent', 185, 30), node('map-b', 'agent', 185, 160), node('merge', 'merge', 350, 95), node('reduce', 'agent', 515, 95), node('output', 'output', 680, 95)],
    edges: [edge('input', 'map-a'), edge('input', 'map-b'), edge('map-a', 'merge'), edge('map-b', 'merge'), edge('merge', 'reduce'), edge('reduce', 'output')],
  };
}

export function parseFlow(value: unknown): Flow | null {
  if (!value || typeof value !== 'object' || !('nodes' in value) || !('edges' in value) ||
      !Array.isArray(value.nodes) || !Array.isArray(value.edges)) return null;
  const ids = new Set<string>();
  for (const node of value.nodes) {
    if (!node || typeof node.id !== 'string' || !node.id || ids.has(node.id) || !nodeTypes.includes(node.type) ||
        !Number.isFinite(node.x) || !Number.isFinite(node.y) || node.x < 0 || node.y < 0 ||
        ['agentId', 'prompt', 'toolName', 'contains'].some((key) => node[key] !== undefined && typeof node[key] !== 'string') ||
        (node.arguments !== undefined && (node.arguments === null || typeof node.arguments !== 'object' || Array.isArray(node.arguments)))) return null;
    ids.add(node.id);
  }
  for (const edge of value.edges) {
    if (!edge || !ids.has(edge.from) || !ids.has(edge.to) || edge.from === edge.to ||
        (edge.when !== undefined && edge.when !== 'true' && edge.when !== 'false')) return null;
  }
  return { nodes: value.nodes, edges: value.edges };
}
