import { afterEach, expect, it, vi } from 'vitest';
import { engineClient } from './engine-client.js';
import { installFrontendLogs } from './frontend-logs.js';

afterEach(() => { vi.unstubAllGlobals(); vi.useRealTimers(); });

it('异常正文从不读取或发送，保留默认console语义并限制并发及重复事件', async () => {
  vi.useFakeTimers();
  const target = new EventTarget();
  const requests: { url: string; body: unknown }[] = [];
  let finish!: (response: Response) => void;
  const fetcher = vi.fn((url: string, options: RequestInit) => {
    requests.push({ url, body: JSON.parse(String(options.body)) });
    return new Promise<Response>(resolve => { finish = resolve; });
  });
  vi.stubGlobal('fetch', fetcher);
  let clock = 0;
  const stop = installFrontendLogs({ target, now: () => clock, send: (kind, signal) => engineClient.frontendEvent(kind, signal) });
  const event = new Event('error', { cancelable: true });
  for (const name of ['message', 'error', 'filename', 'reason']) Object.defineProperty(event, name, {
    get() { throw new Error('secret must never be inspected'); },
  });
  try {
    expect(target.dispatchEvent(event)).toBe(true);
    expect(event.defaultPrevented).toBe(false);
    for (let index = 0; index < 100; index++) {
      target.dispatchEvent(new Event('error'));
      target.dispatchEvent(new Event('unhandledrejection'));
    }
    await vi.advanceTimersByTimeAsync(0);
    expect(requests).toEqual([{ url: 'http://127.0.0.1:19831/diagnostics/frontend-events', body: { kind: 'runtime-error' } }]);
    finish(new Response(null, { status: 202 })); await vi.advanceTimersByTimeAsync(0);
    target.dispatchEvent(event); await vi.advanceTimersByTimeAsync(0);
    expect(fetcher).toHaveBeenCalledTimes(1);
    const rejection = new Event('unhandledrejection', { cancelable: true });
    Object.defineProperty(rejection, 'reason', { get() { throw new Error('private rejection'); } });
    expect(target.dispatchEvent(rejection)).toBe(true);
    expect(rejection.defaultPrevented).toBe(false);
    await vi.advanceTimersByTimeAsync(0);
    expect(requests[1].body).toEqual({ kind: 'unhandled-rejection' });
    finish(new Response(null, { status: 202 })); await vi.advanceTimersByTimeAsync(0);
    clock = 10_000; target.dispatchEvent(event); await vi.advanceTimersByTimeAsync(0);
    expect(fetcher).toHaveBeenCalledTimes(3);
    finish(new Response(null, { status: 202 })); await vi.advanceTimersByTimeAsync(0);
    stop(); clock += 10_000; target.dispatchEvent(event); await vi.advanceTimersByTimeAsync(0);
    expect(fetcher).toHaveBeenCalledTimes(3);
  } finally { stop(); }
});

it('后端离线、拒绝或超时都不制造未处理拒绝，冷却后仍可发送', async () => {
  vi.useFakeTimers();
  const target = new EventTarget();
  let clock = 0;
  const fetcher = vi.fn()
    .mockRejectedValueOnce(new Error('offline secret'))
    .mockResolvedValueOnce(new Response('private backend error', { status: 500 }))
    .mockImplementationOnce(() => new Promise(() => {}))
    .mockResolvedValue(new Response(null, { status: 202 }));
  vi.stubGlobal('fetch', fetcher);
  const stop = installFrontendLogs({ target, now: () => clock, send: (kind, signal) => engineClient.frontendEvent(kind, signal) });
  try {
    for (let index = 0; index < 3; index++) {
      clock = index * 10_000;
      target.dispatchEvent(new Event('error'));
      await vi.advanceTimersByTimeAsync(0);
      expect(fetcher).toHaveBeenCalledTimes(index + 1);
    }
    const signal = fetcher.mock.calls[2][1].signal as AbortSignal;
    expect(signal.aborted).toBe(false);
    await vi.advanceTimersByTimeAsync(5000);
    expect(signal.aborted).toBe(true);
    clock = 30_000; target.dispatchEvent(new Event('error')); await vi.advanceTimersByTimeAsync(0);
    expect(fetcher).toHaveBeenCalledTimes(4);
    // Vitest 会将未处理拒绝判为失败；该断言同时确认安装器没有遗留计时器或永久在飞锁。
    expect(vi.getTimerCount()).toBe(0);
  } finally { stop(); }
});
