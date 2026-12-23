import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { createInput } from '../src/defaults';
import { handExample } from '../src/examples';
import { calculateScore } from '../src/scoring';
import { isStoredInput, readDraft, readHistory, saveDraft, saveHistory } from '../src/storage';

beforeEach(() => {
  const map = new Map<string, string>();
  vi.stubGlobal('localStorage', { getItem: (key: string) => map.get(key) ?? null, setItem: (key: string, value: string) => map.set(key, value) });
});
afterEach(() => vi.unstubAllGlobals());
describe('versioned draft and history recovery', () => {
  it('round-trips an incomplete draft', () => { const input = createInput(); input.hand = [{ suit: 'm', value: 3 }]; expect(saveDraft(input)).toBe(true); expect(readDraft()).toEqual(input); });
  it('ignores malformed saved data', () => { localStorage.setItem('mahjong-point:draft:v2', '{bad-json'); expect(readDraft()).toEqual(createInput()); expect(isStoredInput({})).toBe(false); });
  it('rejects malformed condition values and unknown rule types', () => {
    const input = createInput(); expect(isStoredInput({ ...input, conditions: { ...input.conditions, ippatsu: 'yes' } })).toBe(false);
    expect(isStoredInput({ ...input, rules: { ...input.rules, doubleWindPairFu: 3 } })).toBe(false);
  });
  it('recalculates historical results from valid input rather than trusting tampered totals', () => {
    const input = handExample('123456m23488p123s', '1m'), result = calculateScore(input);
    expect(saveHistory([{ id: 'one', timestamp: 1, input, result: { ...result, totalIncome: 999999 } }])).toBe(true);
    expect(readHistory()[0].result.totalIncome).toBe(1000);
  });
  it('drops invalid history entries without losing valid rows', () => {
    const input = handExample('123456m23488p123s', '1m');
    localStorage.setItem('mahjong-point:history:v2', JSON.stringify([{ id: 'broken' }, { id: 'valid', timestamp: 1, input }]));
    expect(readHistory().map(entry => entry.id)).toEqual(['valid']);
  });
  it('handles browsers where local storage is unavailable', () => { vi.stubGlobal('localStorage', { getItem: () => { throw new Error('denied'); }, setItem: () => { throw new Error('quota'); } }); expect(readDraft()).toEqual(createInput()); expect(saveDraft(createInput())).toBe(false); expect(readHistory()).toEqual([]); });
});
