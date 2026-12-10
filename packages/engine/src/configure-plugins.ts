import { readFile, realpath, stat } from 'node:fs/promises';
import { dirname, extname, isAbsolute, relative, resolve, sep } from 'node:path';
import { pathToFileURL } from 'node:url';
import type { Component } from '@whikol/sdk';
import { z } from 'zod';
import type { WhikolKernel } from './kernel.js';

export const pluginsConfigSchema = z.object({
  directory: z.string().trim().min(1),
  plugins: z.array(z.object({
    name: z.string().regex(/^[a-zA-Z0-9][a-zA-Z0-9._-]{0,127}$/),
    entry: z.string().min(1),
    config: z.record(z.string(), z.unknown()).optional(),
  }).strict()).max(128),
}).strict().superRefine((value, ctx) => {
  if (new Set(value.plugins.map(plugin => plugin.name)).size !== value.plugins.length) {
    ctx.addIssue({ code: 'custom', message: '插件名称必须唯一', path: ['plugins'] });
  }
});

export async function configurePlugins(kernel: WhikolKernel, configPath?: string): Promise<string[]> {
  if (!configPath) return [];
  const config = pluginsConfigSchema.parse(JSON.parse(await readFile(configPath, 'utf8')));
  const directory = await realpath(resolve(dirname(resolve(configPath)), config.directory));
  if (!(await stat(directory)).isDirectory()) throw new Error('插件根路径必须是目录');
  // 先验证整份清单的真实路径，再执行任何模块；拒绝绝对路径、目录穿越和符号链接逃逸。
  const entries = await Promise.all(config.plugins.map(async plugin => {
    if (isAbsolute(plugin.entry)) throw new Error('插件入口必须是目录内的相对路径');
    const entry = await realpath(resolve(directory, plugin.entry));
    const inside = relative(directory, entry);
    if (!inside || inside === '..' || inside.startsWith('..' + sep) || isAbsolute(inside)
      || !['.js', '.mjs'].includes(extname(entry)) || !(await stat(entry)).isFile()) {
      throw new Error('插件入口必须是根目录内的 JavaScript 文件');
    }
    return { ...plugin, entry };
  }));
  const loaded: string[] = [];
  try {
    for (const { name, entry, config: options } of entries) {
      // 只执行用户显式信任的本机入口，不扫描目录、不联网安装；生命周期仍完全交给 Cordis。
      const module: { default?: unknown } = await import(pathToFileURL(entry).href);
      const plugin = module.default;
      if (typeof plugin !== 'function' && !(typeof plugin === 'object' && plugin !== null
        && 'apply' in plugin && typeof plugin.apply === 'function')) {
        throw new Error('插件必须默认导出 Cordis 组件');
      }
      const fiber = kernel.loadPlugin(name, plugin as Component<Record<string, unknown>>, options);
      loaded.push(name);
      await fiber.await();
    }
    return loaded;
  } catch (error) {
    // 失败只撤销本批已加载的作用域，保留先前核心服务；依赖错误继续向启动方传播。
    for (const name of loaded.reverse()) await kernel.unloadPlugin(name);
    throw error;
  }
}
