import { describe, expect, it } from 'vitest';
import { analyzeDiscards, validateDiscardTiles } from '../src/discardAnalysis';
import { parseNotation, tileCode, type Tile } from '../src/tiles';

describe('closed-hand discard efficiency', () => {
  it('prioritizes shanten before the number of draws, including the seven-pairs route', () => {
    const tiles = parseNotation('77m68p2333058899s');
    const options = analyzeDiscards(tiles);
    expect(options).toHaveLength(9);
    expect(options[0]).toMatchObject({
      discard: { suit: 's', value: 3 }, rank: 1,
      analysis: { shanten: 1, standard: 3, sevenPairs: 1, remaining: 9 },
    });
    expect(options[0].analysis.effective.map(entry => tileCode(entry.tile))).toEqual(['p6', 'p8', 's2']);
    expect(options[1]).toMatchObject({ discard: { suit: 'p', value: 6 }, rank: 2, analysis: { remaining: 6 } });
    expect(options[4]).toMatchObject({ rank: 5, analysis: { shanten: 2, remaining: 25 } });
  });

  it('deducts all fourteen tiles, including the discarded tile, and all additional visible copies', () => {
    const hand = parseNotation('19m19p19s1234567z1m');
    const best = analyzeDiscards(hand)[0];
    expect(tileCode(best.discard)).toBe('m1');
    expect(best.analysis).toMatchObject({ shanten: 0, orphans: 0, remaining: 38 });
    expect(best.analysis.effective).toHaveLength(13);
    expect(best.analysis.effective[0].remaining).toBe(2);
    const visible = parseNotation('11m7z');
    const adjusted = analyzeDiscards(hand, visible)[0].analysis;
    expect(adjusted.remaining).toBe(35);
    expect(adjusted.effective).toHaveLength(12);
    expect(adjusted.effective.some(entry => tileCode(entry.tile) === 'm1')).toBe(false);
    expect(adjusted.effective.find(entry => tileCode(entry.tile) === 'z7')?.remaining).toBe(2);
  });

  it('ranks equal counts together even with different draw types and keeps standard tile order', () => {
    const tiles = parseNotation('55z432p987654321m');
    const visible = parseNotation('1133m');
    const original = structuredClone({ tiles, visible });
    const options = analyzeDiscards(tiles, visible);
    expect(options.slice(0, 5).map(({ discard, rank, analysis }) =>
      [tileCode(discard), rank, analysis.effective.length, analysis.remaining])).toEqual([
      ['m1', 1, 3, 7], ['m9', 1, 3, 7], ['p2', 1, 2, 7], ['p4', 1, 2, 7], ['m4', 5, 2, 6],
    ]);
    expect({ tiles, visible }).toEqual(original);
    expect(analyzeDiscards([...tiles].reverse(), visible)).toEqual(options);
  });

  it('distinguishes red and ordinary five discards but groups them in the unseen draw count', () => {
    const tiles = parseNotation('22345m456p789s55z0m');
    const options = analyzeDiscards(tiles, parseNotation('5m'));
    const fives = options.filter(option => option.discard.suit === 'm' && option.discard.value === 5);
    expect(fives.map(option => tileCode(option.discard))).toEqual(['m0', 'm5']);
    expect(fives[0].rank).toBe(fives[1].rank);
    expect(fives[0].analysis).toEqual(fives[1].analysis);
    const two = options.find(option => tileCode(option.discard) === 'm2')!;
    expect(two.analysis.effective.map(entry => [tileCode(entry.tile), entry.remaining])).toEqual([['m5', 1], ['z5', 2]]);
  });

  it('reports zero live draws when all tiles forming a shape wait are visible', () => {
    const options = analyzeDiscards(parseNotation('123m456p789s11223z'), parseNotation('1122z'));
    const west = options.find(option => tileCode(option.discard) === 'z3')!;
    expect(west.analysis).toMatchObject({ shanten: 0, effective: [], remaining: 0 });
  });
});

describe('discard inventory validation', () => {
  it('allows manual entry in progress but only analyzes a full fourteen-tile hand', () => {
    expect(validateDiscardTiles([])).toBeNull();
    const partial = parseNotation('123456m2348p123s');
    expect(validateDiscardTiles(partial)).toBeNull();
    expect(() => analyzeDiscards(partial)).toThrow('14 张');
    expect(() => analyzeDiscards(parseNotation('123456m23488p1234s'))).toThrow('14 张');
  });

  it('rejects invalid faces and excess copies even when they are split between hand and visible tiles', () => {
    expect(validateDiscardTiles(parseNotation('0555m5555z'))).toBeNull();
    expect(validateDiscardTiles(parseNotation('555m'), parseNotation('5m'))).toContain('3 张');
    expect(validateDiscardTiles(parseNotation('0s'), parseNotation('0s'))).toContain('1 张');
    expect(validateDiscardTiles(parseNotation('555z'), parseNotation('55z'))).toContain('4 张');
    expect(validateDiscardTiles([], [{ suit: 'z', value: 8 }])).toContain('无效');
    expect(validateDiscardTiles([{ suit: 'm', value: 3, red: true }])).toContain('无效');
    expect(validateDiscardTiles([{ suit: 'p', value: 5, red: 'false' } as unknown as Tile])).toContain('无效');
    expect(() => analyzeDiscards(parseNotation('123456m23488p123s'), parseNotation('1111m'))).toThrow('4 张');
  });
});
