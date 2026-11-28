import { z } from 'zod';
import { MessageSchema, type TokenUsage } from './message.js';
import { ToolDefinitionSchema } from './tool.js';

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

export type ChatChunk =
  | { type: 'text_delta'; text: string }
  | { type: 'thinking_delta'; text: string }
  | { type: 'tool_use'; id: string; name: string; input: Record<string, unknown> }
  | { type: 'tool_result'; toolUseId: string; content: string; isError?: boolean }
  | { type: 'usage'; usage: TokenUsage }
  | { type: 'done'; stopReason?: string };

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
