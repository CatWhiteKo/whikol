import { Service, type Context } from '@whikol/sdk';
import { z } from 'zod';

const id = z.string().trim().min(1);
const DebateSchema = z.object({
  goal: z.string().trim().min(1),
  agentIds: z.array(id).min(2).refine(ids => new Set(ids).size === ids.length, '辩手不能重复'),
  judgeId: id,
  rounds: z.number().int().positive(),
});

export type DebateInput = z.infer<typeof DebateSchema>;
interface DebateStep {
  id: string;
  label: string;
  agentId: string;
  round?: number;
  output: string;
  status: 'done';
}

declare module 'cordis' {
  interface Context {
    debateOrchestrator: DebateService;
  }
}

export class DebateService extends Service {
  constructor(ctx: Context) {
    super(ctx, 'debateOrchestrator');
  }

  async run(input: DebateInput, invoke: (agentId: string, prompt: string) => Promise<string>) {
    const { goal, agentIds, judgeId, rounds } = DebateSchema.parse(input);
    const steps: DebateStep[] = [];
    const transcript: string[] = [];
    for (let round = 1; round <= rounds; round++) {
      for (const agentId of agentIds) {
        // 发言按轮次串行，后发言的角色能看到前一位的论据并回应。
        const label = `第 ${round} 轮 · ${agentId}`;
        const prompt = [`议题：${goal}`, label, '请提出观点并回应此前的论据。', ...transcript].join('\n\n');
        const output = await invoke(agentId, prompt);
        transcript.push(`${label}\n${output}`);
        steps.push({ id: `turn-${steps.length + 1}`, agentId, round, label, output, status: 'done' });
      }
    }
    const output = await invoke(judgeId, [`议题：${goal}`, '请作为裁判梳理分歧、比较论据并给出结论。', ...transcript].join('\n\n'));
    steps.push({ id: 'judge', agentId: judgeId, label: '裁判总结', output, status: 'done' });
    return { output, steps };
  }
}
