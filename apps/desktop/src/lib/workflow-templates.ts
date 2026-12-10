import { parseFlow, type Flow } from './workflows.js';
export const storageKey = 'whikol.workflow.templates';
export function readSaved(): [string, Flow][] {
  const raw: unknown = JSON.parse(localStorage.getItem(storageKey) || '[]');
  if (!Array.isArray(raw)) return [];
  return raw.filter((row): row is [string, Flow] => Array.isArray(row) && typeof row[0] === 'string' && Boolean(parseFlow(row[1])));
}

