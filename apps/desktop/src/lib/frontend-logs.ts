export type FrontendEventKind = 'runtime-error' | 'unhandled-rejection';

export function installFrontendLogs({ target, send, now = () => performance.now() }: {
  target: EventTarget;
  send: (kind: FrontendEventKind, signal: AbortSignal) => Promise<void>;
  now?: () => number;
}) {
  const nextAllowed = new Map<FrontendEventKind, number>();
  let pending: { controller: AbortController; timer: ReturnType<typeof setTimeout> } | undefined;
  let disposed = false;
  const report = (kind: FrontendEventKind) => {
    const time = now();
    if (disposed || pending || time < (nextAllowed.get(kind) ?? -Infinity)) return;
    nextAllowed.set(kind, time + 10_000);
    const controller = new AbortController();
    let timer!: ReturnType<typeof setTimeout>;
    const timeout = new Promise<never>((_resolve, reject) => {
      timer = setTimeout(() => { controller.abort(); reject(new Error('Frontend event delivery timed out')); }, 5000);
    });
    const active = { controller, timer };
    pending = active;
    // 不排队或自动重放异常，也不读取事件正文；每类十秒一次、全局单请求限制错误风暴。
    void Promise.race([Promise.resolve().then(() => send(kind, controller.signal)), timeout])
      .catch(() => { /* 日志传输失败不能再制造未处理拒绝，冷却结束后允许下一事件重试。 */ })
      .finally(() => { clearTimeout(timer); if (pending === active) pending = undefined; });
  };
  const runtimeError = () => report('runtime-error');
  const unhandledRejection = () => report('unhandled-rejection');
  // 不 preventDefault，保留浏览器原生 console；显式安装避免模块导入就操作全局 DOM。
  target.addEventListener('error', runtimeError);
  target.addEventListener('unhandledrejection', unhandledRejection);
  return () => {
    disposed = true;
    target.removeEventListener('error', runtimeError);
    target.removeEventListener('unhandledrejection', unhandledRejection);
    if (pending) { clearTimeout(pending.timer); pending.controller.abort(); }
  };
}
