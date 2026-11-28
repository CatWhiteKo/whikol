import { Service, type Context } from '@whikol/sdk';
import { z } from 'zod';

const maxTasks = 12;
const identifier = z.string().trim().min(1);
const taskSchema = z.object({
  id: identifier, agentId: identifier, prompt: z.string().trim().min(1),
  dependsOn: z.array(identifier).max(maxTasks),
}).strict();
const planSchema = z.object({ tasks: z.array(taskSchema).min(1).max(maxTasks) }).strict();
const inputSchema = z.object({ goal: z.string().trim().min(1), agentIds: z.array(identifier).min(1) });
type Task = z.infer<typeof taskSchema>;
export type BasicInput = z.infer<typeof inputSchema>;
export type InvokeAgent = (agentId: string, prompt: string) => Promise<string>;
export interface BasicStep extends Task { output: string }

declare module 'cordis' {
  interface Context { basicOrchestrator: BasicService }
}

function groupTasks(tasks: Task[], agents: Set<string>): Task[][] {
  const ids = new Set(tasks.map(task => task.id));
  if (ids.size !== tasks.length) throw new Error('计划包含重复的任务 ID');
  for (const task of tasks) {
    if (!agents.has(task.agentId)) throw new Error('计划分配给未选择的角色：' + task.agentId);
    if (task.dependsOn.some(id => !ids.has(id))) throw new Error('任务引用了不存在的依赖：' + task.id);
  }
  // 执行之前对整张图分层，避免部分任务已经产生结果后才发现另一分支有环。
  const layers: Task[][] = [];
  const placed = new Set<string>();
  while (placed.size < tasks.length) {
    const layer = tasks.filter(task => !placed.has(task.id) && task.dependsOn.every(id => placed.has(id)));
    if (layer.length === 0) throw new Error('任务计划包含循环依赖');
    layers.push(layer);
    for (const task of layer) placed.add(task.id);
  }
  return layers;
}

export class BasicService extends Service {
  constructor(ctx: Context) { super(ctx, 'basicOrchestrator'); }

  async run(input: BasicInput, invoke: InvokeAgent): Promise<{ output: string; steps: BasicStep[] }> {
    const { goal, agentIds } = inputSchema.parse(input);
    const coordinator = agentIds[0];
    const available = new Set(agentIds);
    const planningPrompt = [
      '将目标拆成 1 至 12 个可执行任务，尽可能让独立任务并行。每个任务指派一个列表内的角色，依赖用任务 ID 表示。',
      '仅返回 JSON，格式为 {"tasks":[{"id":"t1","agentId":"角色ID","prompt":"任务说明","dependsOn":[]}]}。',
      JSON.stringify({ goal, agentIds: [...available] }),
    ].join('\n');
    const raw = (await invoke(coordinator, planningPrompt)).trim();
    const fenced = /^\x60{3}(?:json)?\s*([\s\S]*?)\s*\x60{3}$/iu.exec(raw);
    const { tasks } = planSchema.parse(JSON.parse(fenced?.[1] ?? raw));
    const layers = groupTasks(tasks, available);
    const completed = new Map<string, BasicStep>();
    for (const layer of layers) {
      // 同层独立调用共享同一份已完成依赖快照；失败时等候已启动的同层调用退出。
      const results = await Promise.allSettled(layer.map(async task => {
        const dependencies = task.dependsOn.map(id => ({ id, output: completed.get(id)!.output }));
        const prompt = '围绕目标执行自己的任务，参考已完成的依赖结果。\n' +
          JSON.stringify({ goal, task: task.prompt, dependencies });
        return { ...task, output: await invoke(task.agentId, prompt) };
      }));
      for (const result of results) {
        if (result.status === 'rejected') throw result.reason;
        completed.set(result.value.id, result.value);
      }
    }
    // 保留计划顺序，便于 UI 和汇总模型稳定引用各任务。
    const steps = tasks.map(task => completed.get(task.id)!);
    const output = await invoke(coordinator, '根据以下任务结果汇总目标的最终答复。\n' + JSON.stringify({ goal, steps }));
    return { output, steps };
  }
}
