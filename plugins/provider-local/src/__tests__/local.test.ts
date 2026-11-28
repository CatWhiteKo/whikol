import { describe, expect, it } from 'vitest';
import { LocalProvider } from '../index.js';

describe('LocalProvider', () => {
  it('discovers installed Ollama models via /api/tags', async () => {
    const provider = new LocalProvider({ baseURL: 'http://127.0.0.1:11434/v1' });
    const mockFetch = async () =>
      ({
        ok: true,
        json: async () => ({
          models: [{ name: 'qwen2.5:14b' }, { name: 'deepseek-r1:8b' }],
        }),
      }) as Response;

    const models = await provider.discoverOllamaModels(mockFetch as typeof fetch);
    expect(models).toEqual(['qwen2.5:14b', 'deepseek-r1:8b']);
  });
});
