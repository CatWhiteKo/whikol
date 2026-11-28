import { Context } from '@whikol/sdk';
import { describe, expect, it, vi } from 'vitest';
import { ToolRegistryService } from '../index.js';

const definition = { name: 'read_file', description: '读取文件', inputSchema: { type: 'object' } };
const call = { id: 'call-1', name: 'read_file', input: { path: 'notes.txt' } };

describe('工具权限与插件生命周期', () => {
  it('仅向模型暴露获准的工具，并阻止直接调用绕过白名单', async () => {
    const ctx = new Context();
    await ctx.use(ToolRegistryService).await();
    const tools = ctx.toolRegistry;
    const handler = vi.fn(async () => ({ content: '文件内容' }));
    tools.register(definition, handler);
    expect(tools.list([])).toEqual([]);
    expect(tools.list(['read_file'])).toEqual([definition]);
    expect(await tools.execute(call, [])).toMatchObject({ toolUseId: call.id, isError: true });
    expect(handler).not.toHaveBeenCalled();
    expect(await tools.execute(call, ['read_file'])).toEqual({ toolUseId: call.id, content: '文件内容' });
    expect(handler).toHaveBeenCalledWith(call.input);
  });

  it('阻止同名覆盖并保留重新注册的工具及其错误关联', async () => {
    const ctx = new Context();
    await ctx.use(ToolRegistryService).await();
    const tools = ctx.toolRegistry;
    const failure = async () => { throw new Error('文件不存在'); };
    const unregister = tools.register(definition, failure);
    expect(() => tools.register(definition, failure)).toThrow('已注册');
    unregister();
    tools.register(definition, failure);
    unregister();
    expect(await tools.execute(call, ['read_file'])).toEqual({
      toolUseId: call.id, isError: true, content: '文件不存在',
    });
  });
});
