import { z } from 'zod';

const label = z.string().trim().min(1);
const fields = z.object({
  name: label,
  systemPrompt: label,
  providerId: label.optional(),
  modelId: label.optional(),
  // 白名单缺失不能隐含授权，导入时也必须显式提供。
  allowedTools: z.array(label).transform(names => [...new Set(names)]),
}).strict();
function checkModelPair(value: { providerId?: string; modelId?: string }, ctx: z.RefinementCtx) {
  if (Boolean(value.providerId) !== Boolean(value.modelId)) {
    ctx.addIssue({ code: 'custom', path: [value.providerId ? 'modelId' : 'providerId'], message: '默认模型和 Provider 必须成对填写' });
  }
}

export const AgentInputSchema = fields.superRefine(checkModelPair);
export type AgentInput = z.infer<typeof AgentInputSchema>;
export const AgentSchema = fields.extend({ id: label }).superRefine(checkModelPair);
export type Agent = z.infer<typeof AgentSchema>;

export const AGENT_TEMPLATES: AgentInput[] = [
  { name: '编程助手', systemPrompt: '帮助用户理解、编写和检查代码，说明关键实现和验证方法。', allowedTools: [] },
  { name: '写作助手', systemPrompt: '根据读者和写作目标组织内容，保留原意并改善表达。', allowedTools: [] },
  { name: '数据分析师', systemPrompt: '依据提供的数据分析问题，区分观察与推断，说明数据限制。', allowedTools: [] },
];

export class AgentInUseError extends Error {
  override readonly name = 'AgentInUseError';
  constructor() {
    super('角色仍绑定到对话，请先解绑');
  }
}
