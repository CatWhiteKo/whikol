import { z } from 'zod';
import { MessageSchema, TokenUsageSchema } from './message.js';
import { ToolCallSchema, ToolDefinitionSchema, ToolResultSchema } from './tool.js';

export const ModalitySchema = z.enum(['text', 'image', 'audio', 'video']);
export type Modality = z.infer<typeof ModalitySchema>;

export const ProviderCapabilitiesSchema = z.object({
  maxContextTokens: z.number().int().positive(),
  supportsStreaming: z.boolean(),
  supportsToolUse: z.boolean(),
  supportsVision: z.boolean(),
  supportedModalities: z.array(ModalitySchema),
  pricing: z
    .object({
      inputPerMillion: z.number().nonnegative(),
      outputPerMillion: z.number().nonnegative(),
    })
    .optional(),
});
export type ProviderCapabilities = z.infer<typeof ProviderCapabilitiesSchema>;

export const ChatRequestSchema = z.object({
  model: z.string().optional(),
  messages: z.array(MessageSchema).min(1),
  tools: z.array(ToolDefinitionSchema).optional(),
  maxTokens: z.number().int().positive().optional(),
  temperature: z.number().min(0).max(2).optional(),
  systemPrompt: z.string().optional(),
});
export type ChatRequest = z.infer<typeof ChatRequestSchema>;

// Provider 也可来自本机插件；类型与运行时协议共用定义，避免静态断言绕过工具和用量校验。
export const ChatChunkSchema = z.discriminatedUnion('type', [
  z.object({ type: z.literal('text_delta'), text: z.string() }),
  z.object({ type: z.literal('thinking_delta'), text: z.string() }),
  ToolCallSchema.extend({ type: z.literal('tool_use') }),
  ToolResultSchema.extend({ type: z.literal('tool_result') }),
  z.object({ type: z.literal('usage'), usage: TokenUsageSchema }),
  z.object({ type: z.literal('done'), stopReason: z.string().optional() }),
]);
export type ChatChunk = z.infer<typeof ChatChunkSchema>;

export interface HealthStatus {
  status: 'healthy' | 'unhealthy';
  error?: string;
}

export interface ProviderInfo {
  id: string;
  name: string;
  models: string[];
  capabilities: ProviderCapabilities;
}
