import { createInput } from './defaults';
import { calculateScore, validateInput } from './scoring';
import type { HandInput, HistoryEntry } from './types';

const DRAFT_KEY = 'mahjong-point:draft:v2';
const HISTORY_KEY = 'mahjong-point:history:v2';

export function createHistoryId(): string {
  // getRandomValues is available on HTTP pages as well as secure contexts.
  const bytes = crypto.getRandomValues(new Uint8Array(16));
  bytes[6] = (bytes[6] & 0x0f) | 0x40;
  bytes[8] = (bytes[8] & 0x3f) | 0x80;
  const hex = Array.from(bytes, byte => byte.toString(16).padStart(2, '0')).join('');
  return [hex.slice(0, 8), hex.slice(8, 12), hex.slice(12, 16), hex.slice(16, 20), hex.slice(20)].join('-');
}

export function isStoredInput(value: unknown): value is HandInput {
  try {
    const input = value as HandInput;
    const template = createInput();
    if (!input || Object.keys(template).some(key => !(key in input))) return false;
    if (![input.hand, input.melds, input.doraIndicators, input.uraDoraIndicators].every(Array.isArray)) return false;
    if (Object.keys(template.conditions).some(key => !(key in input.conditions))) return false;
    if (Object.keys(template.rules).some(key => !(key in input.rules))) return false;
    if (Object.entries(input.conditions).some(([key, val]) => !['riichi', 'heavenly'].includes(key) && typeof val !== 'boolean')) return false;
    return validateInput(input, false).length === 0;
  } catch { return false; }
}
export function readDraft(): HandInput {
  try { const input: unknown = JSON.parse(localStorage.getItem(DRAFT_KEY) ?? 'null'); return isStoredInput(input) ? input : createInput(); }
  catch { return createInput(); }
}
export function readHistory(): HistoryEntry[] {
  try {
    const rows: unknown = JSON.parse(localStorage.getItem(HISTORY_KEY) ?? '[]');
    if (!Array.isArray(rows)) return [];
    return rows.slice(0, 40).flatMap(row => {
      try {
        if (!row || typeof row !== 'object') return [];
        const entry = row as HistoryEntry;
        if (typeof entry.id !== 'string' || !Number.isFinite(entry.timestamp) || !isStoredInput(entry.input)) return [];
        return [{ id: entry.id, timestamp: entry.timestamp, input: entry.input, result: calculateScore(entry.input) }];
      } catch { return []; }
    });
  } catch { return []; }
}
export function saveDraft(input: HandInput): boolean {
  try { localStorage.setItem(DRAFT_KEY, JSON.stringify(input)); return true; } catch { return false; }
}
export function saveHistory(history: HistoryEntry[]): boolean {
  try { localStorage.setItem(HISTORY_KEY, JSON.stringify(history.slice(0, 40))); return true; } catch { return false; }
}
