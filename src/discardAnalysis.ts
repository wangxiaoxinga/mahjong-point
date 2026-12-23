import { createInput } from './defaults';
import { analyzeHand } from './scoring';
import { countTiles, exactTileEqual, sortTiles, tileCode, tileKey, tileToString, validTile, type Tile } from './tiles';
import type { HandAnalysis } from './types';

export interface DiscardOption {
  discard: Tile;
  analysis: HandAnalysis;
  rank: number;
}

export function validateDiscardTiles(tiles: Tile[], visible: Tile[] = []): string | null {
  if (!Array.isArray(tiles) || !Array.isArray(visible)) return '手牌或可见牌格式无效。';
  if (tiles.length > 14) return '何切手牌最多 14 张。';
  const counts = new Map<string, number>();
  for (const tile of [...tiles, ...visible]) {
    if (!validTile(tile) || (tile.red !== undefined && typeof tile.red !== 'boolean')) return '手牌或可见牌中存在无效牌面。';
    const code = tileCode(tile);
    const limit = tile.red ? 1 : tile.suit !== 'z' && tile.value === 5 ? 3 : 4;
    const count = (counts.get(code) ?? 0) + 1;
    if (count > limit) return `${tileToString(tile)}在手牌和可见牌中合计不能超过 ${limit} 张。`;
    counts.set(code, count);
  }
  return null;
}

function compareEfficiency(a: DiscardOption, b: DiscardOption) {
  return a.analysis.shanten - b.analysis.shanten || b.analysis.remaining - a.analysis.remaining;
}

export function analyzeDiscards(tiles: Tile[], visible: Tile[] = []): DiscardOption[] {
  const error = validateDiscardTiles(tiles, visible);
  if (error) throw new Error(error);
  if (tiles.length !== 14) throw new Error('请录满 14 张手牌后再分析。');

  // The cut stays visible for every candidate. Red and ordinary fives share one draw pool.
  const counts = countTiles([...tiles, ...visible]);
  const sorted = sortTiles(tiles);
  const input = createInput();
  const options: DiscardOption[] = [];
  sorted.forEach((discard, index) => {
    if (index && exactTileEqual(discard, sorted[index - 1])) return;
    const hand = sorted.filter((_, i) => i !== index);
    const shape = analyzeHand({ ...input, hand });
    if (!shape) throw new Error('无法分析舍牌后的手牌，请核对牌型。');
    const effective = shape.effective.map(({ tile }) => ({
      tile, remaining: 4 - (counts.get(tileKey(tile)) ?? 0),
    })).filter(entry => entry.remaining > 0);
    const remaining = effective.reduce((sum, entry) => sum + entry.remaining, 0);
    options.push({ discard, analysis: { ...shape, effective, remaining }, rank: 0 });
  });

  // A stable sort keeps tile order within a tie. The number of distinct draws is informational.
  options.sort(compareEfficiency);
  options.forEach((option, index) => {
    const previous = options[index - 1];
    option.rank = previous && compareEfficiency(previous, option) === 0 ? previous.rank : index + 1;
  });
  return options;
}
