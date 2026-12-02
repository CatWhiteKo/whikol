import { mkdtempSync, readdirSync, readFileSync, statSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { expect, it } from 'vitest';
import { EngineLogs } from '../engine-logs.js';

it('输出仅含允许字段并轮转自己的文件，过期后保留其他文件', () => {
  const directory = mkdtempSync(join(tmpdir(), 'whikol-log-test-'));
  const untouched = join(directory, 'note.log');
  writeFileSync(untouched, 'keep');
  const output: string[] = [];
  let clock = Date.now();
  const logs = new EngineLogs(directory, { write: line => output.push(line) }, 160, () => clock);
  try {
    for (let i = 0; i < 30; i++) {
      clock++;
      const msg = i === 0 ? 'sqlite history backup failed' : i === 1 ? 'interrupted tool calls recovered' : 'provider registered';
      logs.write(JSON.stringify({ msg, level: 30, apiKey: 'fixture-key', content: 'fixture-content', path: 'fixture-private-path', error: 'fixture-private-error' }));
    }
    const files = readdirSync(directory).filter(name => name.endsWith('.jsonl'));
    expect(files).toHaveLength(5);
    for (const file of files) expect(statSync(join(directory, file)).size).toBeLessThanOrEqual(160);
    expect(logs.export()).not.toMatch(/fixture/);
    expect(output.join('')).not.toMatch(/fixture/);
    expect(output).toHaveLength(30);
    expect(JSON.parse(output[0]).msg).toBe('sqlite history backup failed');
    expect(JSON.parse(output[1]).msg).toBe('interrupted tool calls recovered');
    clock += 7 * 86_400_000;
    expect(logs.export()).toBe('');
    expect(readFileSync(untouched, 'utf8')).toBe('keep');
  } finally { logs.close(); }
});
