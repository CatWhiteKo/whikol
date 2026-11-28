import { Service, type Context } from '@whikol/sdk';
import { WorkflowSchema, orderNodes, type Workflow } from './schema.js';
export { WorkflowSchema, type Workflow } from './schema.js';

interface WorkflowStep {
  id: string;
  label: string;
  status: 'skipped' | 'done';
  output: string;
  agentId?: string;
  branch?: 'true' | 'false';
}

declare module 'cordis' {
  interface Context {
    workflowOrchestrator: WorkflowService;
  }
}

export class WorkflowService extends Service {
  constructor(ctx: Context) {
    super(ctx, 'workflowOrchestrator');
  }

  async run(input: { goal: string; workflow: Workflow }, invoke: (agentId: string, prompt: string) => Promise<string>,
    callTool: (agentId: string, name: string, args: Record<string, unknown>) => Promise<string>) {
    // 在任何角色或工具执行前校验整张图，避免错误的下游节点导致部分副作用。
    const graph = WorkflowSchema.parse(input.workflow);
    if (!input.goal.trim()) throw new Error('工作流目标不能为空');
    const steps = new Map<string, WorkflowStep>();
    const nodes = new Map(graph.nodes.map(node => [node.id, node]));
    const incoming = new Map<string, Workflow['edges']>();
    for (const edge of graph.edges) {
      const edges = incoming.get(edge.to) ?? [];
      edges.push(edge);
      incoming.set(edge.to, edges);
    }
    const outputs: string[] = [];
    for (const id of orderNodes(graph)) {
      const node = nodes.get(id)!;
      const parents = (incoming.get(id) ?? []).filter(edge => {
        const step = steps.get(edge.from)!;
        return step.status === 'done' && (!edge.when || step.branch === edge.when);
      });
      const step: WorkflowStep = { id, label: id, agentId: node.agentId, status: 'done', output: '' };
      steps.set(id, step);
      // 汇聚节点只拼接实际激活的输入，否则跳过的条件分支会阻止正常路径继续。
      if (node.type !== 'input' && !parents.length) { step.status = 'skipped'; continue; }
      const upstream = parents.map(edge => steps.get(edge.from)!.output).join('\n\n');
      switch (node.type) {
        case 'input': step.output = input.goal; break;
        case 'agent':
          step.output = await invoke(node.agentId!, [node.prompt, upstream].filter(Boolean).join('\n\n'));
          break;
        case 'tool':
          step.output = await callTool(node.agentId!, node.toolName!, node.arguments ?? {});
          break;
        case 'condition':
          step.output = upstream;
          step.branch = upstream.includes(node.contains!) ? 'true' : 'false';
          break;
        case 'merge': step.output = upstream; break;
        case 'output': step.output = upstream; outputs.push(upstream); break;
      }
    }
    return { output: outputs.join('\n\n'), steps: [...steps.values()] };
  }
}
