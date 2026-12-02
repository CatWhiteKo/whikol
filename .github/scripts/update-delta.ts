import { createHash } from 'node:crypto';
import { writeFile } from 'node:fs/promises';

const hash = (bytes: Uint8Array) => createHash('sha256').update(bytes).digest('hex');
const u32 = (n: number) => { const bytes = Buffer.alloc(4); bytes.writeUInt32LE(n); return bytes; };
const limit = 512 * 1024 * 1024;
// 内容确定分块边界，插入数据后可在后续块继续复用旧包字节。
function* chunks(bytes: Buffer): Generator<[number, Buffer]> {
  let start = 0, state = 0;
  for (let i = 0; i < bytes.length; i++) {
    state = ((state << 1) + Math.imul(bytes[i] + 1, 0x9e3779b1)) >>> 0;
    const size = i - start + 1;
    if (size >= 65536 || (size >= 4096 && (state & 16383) === 0)) {
      yield [start, bytes.subarray(start, i + 1)];
      start = i + 1;
      state = 0;
    }
  }
  if (start < bytes.length) yield [start, bytes.subarray(start)];
}
export function makeDelta(previous: Buffer, next: Buffer) {
  if (!next.length || Math.max(previous.length, next.length) > limit) return;
  const offsets = new Map<string, number>();
  for (const [offset, block] of chunks(previous)) offsets.set(hash(block), offset);
  const parts: Uint8Array[] = [Buffer.from('WHD1'), u32(next.length)];
  for (const [, block] of chunks(next)) {
    const offset = offsets.get(hash(block));
    parts.push(Buffer.from([offset === undefined ? 1 : 0]), u32(block.length),
      offset === undefined ? block : u32(offset));
  }
  return Buffer.concat(parts);
}

export interface UpdateEntry { signature: string; url: string; delta?: { from: string; base_sha256: string; size: number } }
export interface PreviousManifest { version: string; platforms: Record<string, UpdateEntry> }
export async function addDelta({ previous, platform, entry, next, file, prefix }: { previous?: PreviousManifest; platform: string; entry: UpdateEntry; next: Buffer; file: string; prefix: string }) {
  const source = previous?.platforms?.[platform]?.url;
  if (!source || !source.startsWith(prefix) || source === entry.url) return;
  const response = await fetch(source, { signal: AbortSignal.timeout(120000) });
  if (!response.ok) throw new Error('读取上一发布包失败 ' + response.status);
  const base = Buffer.from(await response.arrayBuffer());
  const patch = makeDelta(base, next);
  if (!patch || patch.length >= next.length) return;
  await writeFile(file + '.whd', patch);
  entry.delta = { from: previous!.version, base_sha256: hash(base), size: patch.length };
}
