import { afterEach, expect, test, vi } from 'vitest';
import { analyzeDiscards } from '../src/discardAnalysis';
import {
  drawQuestion, evaluateChoice, fetchDiscardBank, filterQuestions, getDiscardBank, loadHand, loadSaved,
  openQuestion, parseRemoteBank, saveHand, saveQuestions, type DiscardQuestion,
} from '../src/discardTraining';
import { imageKey, parseNotation, sortTiles } from '../src/tiles';

const bank = getDiscardBank();
const sample: DiscardQuestion = {
  id: 'practice-1', fieldWind: 1, seatWind: 3, hand: '123456m123p789s1z', draw: '2z',
  dora: '9m', rivers: ['4z3m', '', '', ''], original: '1z', shanten: 0,
};
afterEach(() => { vi.unstubAllGlobals(); vi.restoreAllMocks(); });

test('the portable bank contains standalone exercises with only the fields needed for practice', () => {
  expect(bank.length).toBeGreaterThan(0);
  expect(parseRemoteBank(bank)).toEqual(bank);
  const fields = Object.keys(sample).sort();
  for (const question of bank) expect(Object.keys(question).sort()).toEqual(fields);
});

test('every real position opens with its original discard and the advertised best shanten', () => {
  expect(new Set(bank.map(q => q.id)).size).toBe(bank.length);
  const invalid = bank.filter(q => {
    const { tiles, originalCut, options, rivers } = openQuestion(q);
    return tiles.length !== 14 || imageKey(tiles[13]) !== q.draw || rivers.length !== 4
      || imageKey(originalCut.discard) !== q.original || options[0].analysis.shanten !== q.shanten
      || rivers.some(river => river.map(imageKey).join('') !== sortTiles(river).map(imageKey).join(''));
  });
  expect(invalid.map(q => q.id)).toEqual([]);
  const expected = analyzeDiscards(parseNotation(sample.hand + sample.draw), parseNotation(sample.dora + sample.rivers.join('')));
  expect(openQuestion(sample).options).toEqual(expected);
  expect(() => openQuestion({ ...sample, shanten: -1 })).toThrow('不一致');
}, 30000);

test('difficulty groups three or more shanten together, including in small question sets', () => {
  const levels = [0, 1, 2, 3, 4, 5, 6].map(shanten => ({ ...sample, shanten }));
  expect(filterQuestions(levels, 'all')).toEqual(levels);
  for (const difficulty of [0, 1, 2, 3]) {
    const matches = filterQuestions(levels, String(difficulty));
    expect(matches).toEqual(levels.filter(q => difficulty === 3 ? q.shanten >= 3 : q.shanten === difficulty));
  }
  expect(filterQuestions([sample], '2')).toEqual([]);
});

test('drawing again skips the last question unless it is the only choice', () => {
  vi.spyOn(Math, 'random').mockReturnValue(0);
  const previous = sample, next = { ...sample, id: 'practice-2' };
  expect(drawQuestion([previous, next], previous)).toBe(next);
  expect(drawQuestion([previous], previous)).toBe(previous);
  expect(drawQuestion([])).toBeUndefined();
});

test('remote exercises accept compact and expanded notation and show visible discards in tile order', () => {
  const expanded = { ...sample, id: 'practice-2', hand: '1m2m3m4m5m6m1p2p3p7s8s9s1z' };
  const questions = parseRemoteBank([sample, expanded]);
  expect(openQuestion(questions[1])).toEqual(openQuestion(sample));
  expect(openQuestion(sample).rivers[0].map(imageKey)).toEqual(['3m', '4z']);
  expect(openQuestion(sample).options.filter(q => q.rank === 1).map(q => imageKey(q.discard))).toEqual(['1z', '2z']);
  expect(parseRemoteBank([])).toEqual([]);
  expect(() => parseRemoteBank({ questions })).toThrow('格式无效');
  expect(() => parseRemoteBank([sample, sample])).toThrow('第 2 题');
});

test('remote bank accepts 5000 questions and rejects a larger set', () => {
  const full = Array.from({ length: 5000 }, (_, index) => ({ ...sample, id: String(index) }));
  expect(parseRemoteBank(full)).toHaveLength(5000);
  expect(() => parseRemoteBank([...full, sample])).toThrow('5000');
});

test.each([
  { id: '' }, { id: 'a'.repeat(65) }, { id: 'bad id' }, { fieldWind: 0 }, { seatWind: 5 },
  { shanten: 1.5 }, { shanten: 7 }, { hand: '123m' }, { draw: '12m' }, { original: '7z' }, { dora: '0z' },
  { rivers: ['', '', ''] }, { rivers: [null, '', '', ''] }, { rivers: ['1111m', '', '', ''] },
  { rivers: ['123456789m123456789p1234567s', '', '', ''] }, { extra: 'unused' },
])('malformed remote questions are rejected before drawing (%o)', change => {
  expect(() => parseRemoteBank([{ ...sample, ...change }])).toThrow('第 1 题');
});

test('only the remote loader requests the question endpoint and reports network and server failures', async () => {
  const fetch = vi.fn().mockResolvedValueOnce(Response.json([sample]))
    .mockResolvedValueOnce(new Response('', { status: 503 }))
    .mockResolvedValueOnce(new Response('<html>'))
    .mockRejectedValueOnce(new TypeError('offline'));
  vi.stubGlobal('fetch', fetch);
  const { signal } = new AbortController();
  openQuestion(getDiscardBank()[0]);
  expect(fetch).not.toHaveBeenCalled();
  await expect(fetchDiscardBank(signal)).resolves.toEqual([sample]);
  expect(fetch).toHaveBeenCalledWith('/api/discard/questions', { signal, mode: 'same-origin', redirect: 'error' });
  await expect(fetchDiscardBank(signal)).rejects.toThrow('503');
  await expect(fetchDiscardBank(signal)).rejects.toThrow('JSON');
  await expect(fetchDiscardBank(signal)).rejects.toThrow('无法连接');
});

test('feedback distinguishes a tie, fewer draws and a higher shanten', () => {
  const tiles = parseNotation('77m68p2333058899s');
  const options = analyzeDiscards(tiles);
  const feedback = (cut: string) => evaluateChoice(options, options.find(o => imageKey(o.discard) === cut)!);
  expect(feedback('3s').label).toBe('牌效最优');
  expect(feedback('6p')).toMatchObject({ label: '进张少 3 枚', extra: 0, loss: 3 });
  expect(feedback('7m')).toMatchObject({ label: '向听数多 1', extra: 1 });
  const tied = analyzeDiscards(tiles, parseNotation('666p'));
  const result = evaluateChoice(tied, tied[1]);
  expect(result.label).toBe('并列最优');
  expect(result.winners.map(o => imageKey(o.discard))).toEqual(['6p', '3s']);
});

test('favorites store only ids and coexist with a partial hand without overwriting stale data', () => {
  const data = new Map<string, string>();
  const setItem = vi.fn((key: string, value: string) => data.set(key, value));
  vi.stubGlobal('localStorage', { getItem: (key: string) => data.get(key) ?? null, setItem });
  const questions = [sample, { ...sample, id: 'practice-2' }];
  const tiles = parseNotation('120m567p');
  saveQuestions(questions);
  saveHand(tiles);
  const [key, ids] = setItem.mock.calls[0];
  expect(JSON.parse(ids)).toEqual(questions.map(q => q.id));
  expect(loadSaved(questions)).toEqual({ saved: questions, missing: [], warning: '' });
  expect(loadHand()).toEqual({ tiles, warning: '' });
  data.set(key, JSON.stringify([questions[0].id, 'removed', questions[0].id]));
  const loaded = loadSaved(questions);
  expect(loaded).toEqual({ saved: [questions[0]], missing: ['removed'], warning: '' });
  expect(setItem).toHaveBeenCalledTimes(2);
  saveQuestions([questions[1]], loaded.missing);
  expect(JSON.parse(data.get(key)!)).toEqual([questions[1].id, 'removed']);
});

test('remote favorites never select or overwrite local exercises with the same id', () => {
  const data = new Map<string, string>();
  vi.stubGlobal('localStorage', { getItem: (key: string) => data.get(key), setItem: (key: string, value: string) => data.set(key, value) });
  const remote = { ...sample, id: bank[0].id };
  saveQuestions([bank[0]]);
  expect(loadSaved([remote], 'remote').saved).toEqual([]);
  saveQuestions([remote], [], 'remote');
  expect(loadSaved([remote], 'remote').saved).toEqual([remote]);
  saveQuestions([], [], 'remote');
  expect(loadSaved(bank).saved).toEqual([bank[0]]);
});

test('corrupt or inaccessible storage gives a warning and write errors reach the caller', () => {
  const getItem = vi.fn(), setItem = vi.fn();
  vi.stubGlobal('localStorage', { getItem, setItem });
  getItem.mockReturnValueOnce('{').mockReturnValueOnce(JSON.stringify(parseNotation('00s')));
  expect(loadSaved(bank).warning).toContain('无法读取');
  expect(loadHand()).toEqual({ tiles: [], warning: expect.stringContaining('无法读取') });
  getItem.mockImplementation(() => { throw new Error('denied'); });
  expect(loadSaved(bank).warning).toContain('无法读取');
  expect(loadHand().warning).toContain('无法读取');
  expect(setItem).not.toHaveBeenCalled();
  setItem.mockImplementation(() => { throw new Error('quota'); });
  expect(() => saveQuestions([])).toThrow('quota');
  expect(() => saveHand([])).toThrow('quota');
});
