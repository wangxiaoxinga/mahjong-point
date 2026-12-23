import { expect, test } from 'vitest';
import { getPracticeBank } from '../src/practiceBank';
import { calculateScore } from '../src/scoring';

test('all packaged practice exercises have only business fields and yield a payable hand', () => {
  const bank = getPracticeBank();
  expect(bank.length).toBeGreaterThan(0);
  expect(new Set(bank.map(q => JSON.stringify(q))).size).toBe(bank.length);
  for (const input of bank) {
    expect(Object.keys(input).sort()).toEqual([
      'conditions', 'doraIndicators', 'fieldWind', 'hand', 'honba', 'melds', 'riichiSticks', 'rules',
      'seatWind', 'uraDoraIndicators', 'winType', 'winningTile',
    ]);
    expect(Object.keys(input.conditions).sort()).toEqual(['chankan', 'heavenly', 'ippatsu', 'lastTile', 'riichi', 'rinshan']);
    expect(Object.keys(input.rules).sort()).toEqual([
      'countedYakuman', 'doubleWindPairFu', 'doubleYakuman', 'kiriage', 'openTanyao', 'redDora', 'stackYakuman',
    ]);
    for (const meld of input.melds) expect(Object.keys(meld).sort()).toEqual(['tiles', 'type']);
    for (const tile of [...input.hand, ...input.melds.flatMap(m => m.tiles), input.winningTile!,
      ...input.doraIndicators, ...input.uraDoraIndicators]) {
      expect(Object.keys(tile).sort()).toEqual(['red', 'suit', 'value']);
    }
    const result = calculateScore(input);
    expect(result.totalScore).toBeGreaterThan(0);
    const paid = result.payments.reduce((sum, group) => sum + group.withHonba * group.count, 0);
    expect(paid + input.riichiSticks * 1000).toBe(result.totalIncome);
  }
});
