import { z } from 'zod';

const theme = z.enum(['dark', 'light', 'system']);
const language = z.enum(['zh', 'en', 'system']);
const updatedAt = z.string().datetime({ offset: true });

export const PreferencesSchema = z.object({ theme: theme.optional(), language: language.optional() }).strict();
export const PreferenceVersionsSchema = z.object({
  theme: z.object({ value: theme, updatedAt }).strict().optional(),
  language: z.object({ value: language, updatedAt }).strict().optional(),
}).strict();
export type Preferences = z.infer<typeof PreferencesSchema>;
export type PreferenceVersions = z.infer<typeof PreferenceVersionsSchema>;
