import { z } from 'zod';

export const MessageRoleSchema = z.enum(['system', 'user', 'assistant', 'tool']);
export type MessageRole = z.infer<typeof MessageRoleSchema>;

export const ImageSourceSchema = z.discriminatedUnion('type', [
  z.object({
    type: z.literal('base64'),
    mediaType: z.string(),
    data: z.string(),
  }),
  z.object({
    type: z.literal('url'),
    url: z.string().url(),
  }),
]);
export type ImageSource = z.infer<typeof ImageSourceSchema>;

export const ContentPartSchema = z.discriminatedUnion('type', [
  z.object({
    type: z.literal('text'),
    text: z.string(),
  }),
  z.object({
    type: z.literal('image'),
    source: ImageSourceSchema,
  }),
  z.object({
    type: z.literal('tool_use'),
    id: z.string(),
    name: z.string(),
    input: z.record(z.string(), z.unknown()),
  }),
  z.object({
    type: z.literal('tool_result'),
    toolUseId: z.string(),
    content: z.string(),
    isError: z.boolean().optional(),
  }),
  z.object({
    type: z.literal('thinking'),
    text: z.string(),
  }),
]);
export type ContentPart = z.infer<typeof ContentPartSchema>;

export const TokenUsageSchema = z.object({
  inputTokens: z.number().int().nonnegative(),
  outputTokens: z.number().int().nonnegative(),
});
export type TokenUsage = z.infer<typeof TokenUsageSchema>;

export const MessageMetadataSchema = z.object({
  providerId: z.string().optional(),
  modelId: z.string().optional(),
  tokens: TokenUsageSchema.optional(),
  estimatedCostUsd: z.number().nonnegative().optional(),
  latencyMs: z.number().nonnegative().optional(),
});
export type MessageMetadata = z.infer<typeof MessageMetadataSchema>;

export const MessageSchema = z.object({
  id: z.string().optional(),
  role: MessageRoleSchema,
  content: z.array(ContentPartSchema),
  metadata: MessageMetadataSchema.optional(),
});
export type Message = z.infer<typeof MessageSchema>;
