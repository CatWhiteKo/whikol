import { constants, realpathSync, statSync } from 'node:fs';
import { lstat, open, realpath } from 'node:fs/promises';
import { dirname, isAbsolute, join } from 'node:path';
import type { ToolDefinition } from '@whikol/core';
import type { Context, ToolHandler } from '@whikol/sdk';

export interface FilesystemConfig {
  root: string;
  allowedTools: readonly ('read_file' | 'write_file')[];
}

const maxBytes = 1024 * 1024;
const pathProperty = { type: 'string', description: '工作区内的相对文件路径' };
const definitions = {
  read_file: {
    name: 'read_file',
    description: '读取工作区内的 UTF-8 文本文件（最多 1 MiB）',
    inputSchema: { type: 'object', properties: { path: pathProperty }, required: ['path'], additionalProperties: false },
  },
  write_file: {
    name: 'write_file',
    description: '在工作区已有目录中新建 UTF-8 文本文件（最多 1 MiB）',
    inputSchema: {
      type: 'object',
      properties: { path: pathProperty, content: { type: 'string' } },
      required: ['path', 'content'],
      additionalProperties: false,
    },
  },
} satisfies Record<string, ToolDefinition>;

async function resolveTarget(root: string, input: unknown): Promise<string> {
  if (typeof input !== 'string') throw new Error('需要相对文件路径');
  const parts = input.split(/[\\/]/u);
  // 两种平台采用相同的路径语法，避免盘符、设备名、备用数据流与尾部空格产生别名。
  if (parts.some((part) => !part || part === '.' || part === '..' || /[. ]$/u.test(part)
    || /[<>:"|?*]/u.test(part) || [...part].some((char) => char.charCodeAt(0) < 32)
    || /^(?:con|prn|aux|nul|conin\$|conout\$|(?:com|lpt)[1-9¹²³])(?:\.|$)/iu.test(part))) {
    throw new Error('需要安全的工作区相对路径');
  }
  const target = join(root, ...parts);
  // 已有父目录必须解析到自身，防止符号链接或 Windows 联接把操作重定向。
  if (await realpath(dirname(target)) !== dirname(target)) throw new Error('目录包含链接或路径别名');
  return target;
}

function fileHandlers(root: string): Record<keyof typeof definitions, ToolHandler> {
  return {
    async read_file({ path }) {
      const target = await resolveTarget(root, path);
      const before = await lstat(target);
      if (!before.isFile() || before.nlink !== 1) throw new Error('只能读取无链接的普通文件');
      const file = await open(target, constants.O_RDONLY | (constants.O_NOFOLLOW ?? 0) | (constants.O_NONBLOCK ?? 0));
      try {
        // 文件描述符上的身份校验可识别检查后、打开前发生的替换。
        const actual = await file.stat();
        if (actual.dev !== before.dev || actual.ino !== before.ino || !actual.isFile()
          || actual.nlink !== 1 || await realpath(target) !== target) {
          throw new Error('文件已变更或包含链接');
        }
        if (actual.size > maxBytes) throw new Error('文件超过 1 MiB');
        // 多读一个字节以识别并发追加，避免无界读取占满内存。
        const buffer = Buffer.alloc(maxBytes + 1);
        let size = 0;
        while (size < buffer.length) {
          const { bytesRead } = await file.read(buffer, size, buffer.length - size, size);
          if (bytesRead === 0) break;
          size += bytesRead;
        }
        if (size > maxBytes) throw new Error('文件超过 1 MiB');
        return { content: new TextDecoder('utf-8', { fatal: true }).decode(buffer.subarray(0, size)) };
      } finally {
        await file.close();
      }
    },
    async write_file({ path, content }) {
      if (typeof content !== 'string' || Buffer.byteLength(content, 'utf8') > maxBytes) {
        throw new Error('需要不超过 1 MiB 的文本');
      }
      const target = await resolveTarget(root, path);
      // 排他创建在系统调用内拒绝覆盖，避免并发写入或已有链接抢占文件名。
      const file = await open(target, 'wx', 0o600);
      try {
        if (await realpath(target) !== target) throw new Error('目标目录已变更');
        await file.writeFile(content, 'utf8');
        return { content: '文件已创建' };
      } finally {
        await file.close();
      }
    },
  };
}

export const filesystemPlugin = {
  name: 'tool-filesystem',
  inject: ['toolRegistry'] as const,
  apply(ctx: Context, config: FilesystemConfig) {
    if (!isAbsolute(config.root)) throw new Error('文件工具需要绝对工作区路径');
    const root = realpathSync(config.root);
    if (!statSync(root).isDirectory()) throw new Error('文件工具的工作区必须是目录');
    if (!Array.isArray(config.allowedTools)) throw new Error('文件工具需要显式白名单');
    const handlers = fileHandlers(root);
    const names = new Set<keyof typeof definitions>(config.allowedTools);
    for (const name of names) {
      if (!Object.hasOwn(definitions, name)) throw new Error('未知的文件工具名称');
    }
    for (const name of names) {
      // 插件卸载后立即撤销相应能力，避免旧工作区继续被访问。
      const unregister = ctx.toolRegistry.register(definitions[name], handlers[name]);
      ctx.effect(() => unregister);
    }
  },
};

export default filesystemPlugin;
