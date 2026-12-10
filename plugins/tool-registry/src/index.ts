import { ToolDefinitionSchema, type ToolCall, type ToolDefinition, type ToolResult } from '@whikol/core';
import { Service, type Context, type ToolHandler, type ToolRegistry } from '@whikol/sdk';

export class ToolRegistryService extends Service implements ToolRegistry {
  private readonly entries = new Map<string, { definition: ToolDefinition; handler: ToolHandler }>();

  constructor(ctx: Context, private readonly policy: { allows?: (name: string) => boolean } = {}) {
    super(ctx, 'toolRegistry');
  }

  register(definition: ToolDefinition, handler: ToolHandler): () => void {
    const snapshot = structuredClone(ToolDefinitionSchema.parse(definition));
    const { name } = snapshot;
    // 同名注册必须显式失败，否则新服务可能继承已获授权的旧工具名。
    if (this.entries.has(name)) throw new Error(`工具名称已注册：${name}`);
    const entry = { definition: snapshot, handler };
    this.entries.set(name, entry);
    return () => {
      // 旧插件重复清理时，不能撤销后来重新注册的同名工具。
      if (this.entries.get(name) === entry) this.entries.delete(name);
    };
  }

  list(allowlist: readonly string[]): ToolDefinition[] {
    const definitions: ToolDefinition[] = [];
    for (const name of new Set(allowlist)) {
      const entry = this.entries.get(name);
      if (entry && this.policy.allows?.(name) !== false) definitions.push(structuredClone(entry.definition));
    }
    return definitions;
  }

  async execute(call: ToolCall, allowlist: readonly string[]): Promise<ToolResult> {
    // 模型仍可生成从未公开过的工具名，因此执行时也必须重新鉴权。
    const entry = allowlist.includes(call.name) && this.policy.allows?.(call.name) !== false ? this.entries.get(call.name) : undefined;
    if (!entry) return { toolUseId: call.id, isError: true, content: `工具不可用：${call.name}` };
    try {
      const result = await entry.handler(call.input);
      return { ...result, toolUseId: call.id };
    } catch (error) {
      // 插件异常需要关联原始调用，以便模型和桌面卡片都能识别失败的步骤。
      return { toolUseId: call.id, isError: true, content: error instanceof Error ? error.message : String(error) };
    }
  }
}
