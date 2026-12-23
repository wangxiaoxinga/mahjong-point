import { afterEach, expect, test, vi } from 'vitest';
import { handExample } from '../src/examples';
import { calculateScore } from '../src/scoring';
import { compareAnswer, readMistakes, saveMistakes } from '../src/practiceReview';

const input = handExample('123456m23488p123s', '1m', { winType: 'tsumo', honba: 1, riichiSticks: 2 });
const source = { platform: 'majsoul', year: 2024, kyoku: 1 } as const;

afterEach(() => vi.unstubAllGlobals());

test('local review checks the original payment order including honba but not riichi sticks', () => {
  const result = calculateScore(input);
  const answer = { kind: 'normal' as const, han: 2, fu: 20, yakumanCount: 1, payments: [800, 500] };
  const rows = compareAnswer(answer, result);
  expect(rows.map(row => [row.label, row.correct])).toEqual([
    ['番数', true], ['符数', true], ['每位其他子家付款', true], ['亲家付款', true],
  ]);
  const wrong = compareAnswer({ ...answer, payments: [500, 800] }, result);
  expect(wrong.filter(row => !row.correct)).toHaveLength(2);
});

test('review distinguishes ordinary hands and yakuman without displaying zero han or fu', () => {
  const result = calculateScore(handExample('119m19p19s1234567z', '1m'));
  const answer = { kind: 'normal' as const, han: 13, fu: 30, yakumanCount: 2, payments: [64000] };
  expect(compareAnswer(answer, result)[0]).toEqual({ label: '和牌类型', actual: '13番30符', expected: '2倍役满', correct: false });
  expect(compareAnswer({ ...answer, kind: 'yakuman' }, result).every(row => row.correct)).toBe(true);
});

test('review storage contains no id or result and surfaces corruption or access denial', () => {
  const setItem = vi.fn();
  const getItem = vi.fn();
  vi.stubGlobal('localStorage', { getItem, setItem });
  const expired = { input, source, id: 'expired', result: { han: 123 } };
  saveMistakes([expired]);
  const [, serialized] = setItem.mock.calls[0];
  expect(JSON.parse(serialized)).toEqual([{ input, source }]);
  getItem.mockReturnValueOnce(serialized);
  expect(readMistakes()).toEqual({ hands: [{ input, source }], warning: '' });
  for (const bad of ['{', 'null', '[{}]', JSON.stringify([{ input: { ...input, winningTile: null }, source }])]) {
    getItem.mockReturnValueOnce(bad);
    expect(readMistakes().warning).toContain('无法读取');
  }
  getItem.mockImplementation(() => { throw new Error('denied'); });
  expect(readMistakes().warning).toContain('无法读取');
  expect(setItem).toHaveBeenCalledTimes(1);
});

test('a local mistake and earlier server mistakes share the same storage and can be removed independently', () => {
  const local = { input, source: { platform: 'local' as const } };
  const legacy = { input, source: { ...source, platform: 'tenhou' as const } };
  let stored = JSON.stringify([legacy]);
  vi.stubGlobal('localStorage', {
    getItem: (key: string) => key === 'mahjong-point:mistakes:v1' ? stored : null,
    setItem: (key: string, value: string) => {
      expect(key).toBe('mahjong-point:mistakes:v1');
      stored = value;
    },
  });
  saveMistakes([local, ...readMistakes().hands]);
  expect(JSON.parse(stored)).toEqual([local, legacy]);
  expect(readMistakes()).toEqual({ hands: [local, legacy], warning: '' });
  saveMistakes(readMistakes().hands.slice(1));
  expect(readMistakes()).toEqual({ hands: [legacy], warning: '' });
});
