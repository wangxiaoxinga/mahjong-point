import { afterEach, expect, test, vi } from 'vitest';
import { handExample } from '../src/examples';
import { drawPracticeQuestion, getPracticeBank, parsePracticeBank } from '../src/practiceBank';

const ron = handExample('123456m23488p123s', '1m');
const tsumo = { ...ron, winType: 'tsumo' as const };

afterEach(() => vi.restoreAllMocks());

test('the bundled bank is reusable and supplies both win filters', () => {
  const bank = getPracticeBank();
  expect(getPracticeBank()).toBe(bank);
  for (const filter of ['ron', 'tsumo']) {
    const first = drawPracticeQuestion(bank, filter);
    expect(first.winType).toBe(filter);
    expect(drawPracticeQuestion(bank, filter, first)).not.toEqual(first);
  }
});

test('local practice rejects missing, malformed and incomplete hands before displaying them', () => {
  expect(() => parsePracticeBank('{')).toThrow('无法解析');
  expect(() => parsePracticeBank('[]')).toThrow('为空');
  for (const value of [null, {}, [null], [ron, {}], [{ ...ron, winningTile: null }]]) {
    expect(() => parsePracticeBank(JSON.stringify(value))).toThrow('格式有误');
  }
  expect(parsePracticeBank(JSON.stringify([ron, tsumo]))).toEqual([ron, tsumo]);
});

test('local draws respect the win filter and skip the previous hand even after restoring a review', () => {
  const pool = [ron, tsumo];
  expect(drawPracticeQuestion(pool, 'ron')).toBe(ron);
  expect(drawPracticeQuestion(pool, 'tsumo')).toBe(tsumo);
  expect(drawPracticeQuestion(pool, 'all', ron)).toBe(tsumo);
  expect(drawPracticeQuestion(pool, 'all', structuredClone(tsumo))).toBe(ron);
  expect(drawPracticeQuestion(pool, 'ron', ron)).toBe(ron);
  expect(() => drawPracticeQuestion([ron], 'tsumo')).toThrow('切换和牌方式');
});

test('the first and last matching hands can both be drawn', () => {
  const second = { ...tsumo, honba: 1 };
  const pool = [ron, tsumo, second];
  vi.spyOn(Math, 'random').mockReturnValueOnce(0).mockReturnValueOnce(0.999);
  expect(drawPracticeQuestion(pool, 'tsumo')).toBe(tsumo);
  expect(drawPracticeQuestion(pool, 'tsumo')).toBe(second);
});
