import { basename, extname, resolve } from 'node:path';
import { access } from 'node:fs/promises';
import type { ChatChunk, ChatRequest } from '@whikol/core';
import type { ProviderHandler } from '@whikol/sdk';

type HistoryItem = { type: 'user' | 'system'; text: string } | { type: 'model'; response: string[] };
interface NativeContext { getSequence(): unknown; dispose(): Promise<void> }
interface NativeModel { createContext(options: { contextSize: number }): Promise<NativeContext>; dispose(): Promise<void> }
interface Session {
  setChatHistory(history: HistoryItem[]): void;
  prompt(text: string, options: { signal: AbortSignal; maxTokens?: number; temperature?: number; onTextChunk(text: string): void }): Promise<string>;
  dispose(): void;
}
export interface LlamaRuntime {
  getLlama(options: { gpu: false | 'metal'; build: 'never'; skipDownload: true }): Promise<{ loadModel(options: { modelPath: string }): Promise<NativeModel> }>;
  LlamaChatSession: new (options: { contextSequence: unknown }) => Session;
}

async function optionalRuntime(): Promise<LlamaRuntime> {
  // 仅启用 GGUF 并首次请求时解析可选模块，普通启动无需安装平台原生库。
  const packageName = 'node-llama-cpp';
  return import(packageName);
}

export class LlamaCppProvider implements ProviderHandler {
  readonly id = 'llama-cpp';
  readonly name = 'Local GGUF / llama.cpp';
  readonly models: string[];
  readonly capabilities: ProviderHandler['capabilities'] = {
    maxContextTokens: 2048, supportsStreaming: true, supportsToolUse: false, supportsVision: false,
    supportedModalities: ['text'], pricing: { inputPerMillion: 0, outputPerMillion: 0 },
  };
  private readonly modelPath: string;

  constructor(path: string, private readonly loadRuntime = optionalRuntime) {
    this.modelPath = resolve(path);
    if (extname(path).toLowerCase() !== '.gguf') throw new Error('本地模型必须为 GGUF 文件');
    this.models = [basename(path, extname(path))];
  }

  async healthCheck(): ReturnType<ProviderHandler['healthCheck']> {
    try {
      await access(this.modelPath);
      await this.loadRuntime();
      return { status: 'healthy' };
    } catch (error) {
      return { status: 'unhealthy', error: error instanceof Error ? error.message : String(error) };
    }
  }

  async *chat(request: ChatRequest, signal?: AbortSignal): AsyncGenerator<ChatChunk> {
    if (request.model && request.model !== this.models[0]) throw new Error('未配置指定的 GGUF 模型');
    const history: HistoryItem[] = [];
    if (request.systemPrompt) history.push({ type: 'system', text: request.systemPrompt });
    for (const message of request.messages) {
      const text = message.content.map(part => {
        if (part.type !== 'text') throw new Error('GGUF 对话仅支持文本');
        return part.text;
      }).join('\n');
      if (message.role === 'assistant') history.push({ type: 'model', response: [text] });
      else if (message.role === 'tool') throw new Error('GGUF 对话不支持工具角色');
      else history.push({ type: message.role, text });
    }
    const last = history.pop();
    if (last?.type !== 'user') throw new Error('GGUF 对话需要以用户消息结尾');
    signal?.throwIfAborted();
    const runtime = await this.loadRuntime();
    // 发行闭包必须可复核；缺少可用原生库时直接失败，不能临时下载源码或编译。
    // Apple Silicon 的官方预编译包使用 Metal，其余平台的发行基线使用 CPU。
    const gpu = process.platform === 'darwin' && process.arch === 'arm64' ? 'metal' : false;
    const llama = await runtime.getLlama({ gpu, build: 'never', skipDownload: true });
    const model = await llama.loadModel({ modelPath: this.modelPath });
    let context: NativeContext | undefined;
    let session: Session | undefined;
    const stop = new AbortController();
    const cancellation = signal ? AbortSignal.any([stop.signal, signal]) : stop.signal;
    let generating: Promise<void> | undefined;
    try {
      cancellation.throwIfAborted();
      context = await model.createContext({ contextSize: this.capabilities.maxContextTokens });
      session = new runtime.LlamaChatSession({ contextSequence: context.getSequence() });
      if (history.length) session.setChatHistory(history);
      // 原生推理通过回调推送文本，用流传递异常和结束事件，客户端提前断开时仍等待推理退出。
      const { readable, writable } = new TransformStream<string, string>();
      const writer = writable.getWriter();
      generating = session.prompt(last.text, {
        signal: cancellation, maxTokens: request.maxTokens, temperature: request.temperature,
        onTextChunk(text) { void writer.write(text).catch(() => {}); },
      }).then(() => writer.close(), reason => writer.abort(reason)).catch(() => {});
      for await (const text of readable) yield { type: 'text_delta', text };
      yield { type: 'done', stopReason: 'end_turn' };
    } finally {
      stop.abort();
      await generating;
      session?.dispose();
      await context?.dispose();
      await model.dispose();
    }
  }
}
