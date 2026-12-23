import { analyzeHand, expectedHandSize, isClosed, knownTiles, validateInput } from './scoring';
import { exactTileEqual, tilesEqual, type Meld, type Tile } from './tiles';
import type { EffectiveTile, HandAnalysis, HandInput } from './types';

export function isWinningWait(input: HandInput): boolean {
  const { winningTile } = input;
  if (!winningTile) return false;
  const analysis = analyzeHand(input);
  return analysis?.shanten === 0 && analysis.effective.some(({ tile }) => tilesEqual(tile, winningTile));
}

export function waitChoices(input: HandInput, analysis: HandAnalysis | null): EffectiveTile[] {
  if (analysis?.shanten !== 0) return [];
  if (!input.rules.redDora) return analysis.effective;
  // The engine groups fives by suit. Remaining counts already exclude the selected win.
  const known = knownTiles(input);
  return analysis.effective.flatMap(entry => {
    const { tile, remaining } = entry;
    if (tile.suit === 'z' || tile.value !== 5) return [entry];
    const red = known.some(t => t.suit === tile.suit && t.red) ? 0 : 1;
    const choices = [
      { tile, remaining: remaining - red },
      { tile: { ...tile, red: true }, remaining: red },
    ].filter(choice => choice.remaining > 0 || (input.winningTile && exactTileEqual(input.winningTile, choice.tile)));
    return choices.length ? choices : [entry];
  });
}

export function normalizeInput(input: HandInput): HandInput {
  const next = { ...input, conditions: { ...input.conditions } }, c = next.conditions;
  if (!isClosed(next)) { c.riichi = 0; c.ippatsu = false; }
  if (!c.riichi) { c.ippatsu = false; next.uraDoraIndicators = []; }
  if (next.winType === 'ron') { c.rinshan = false; c.heavenly = 0; }
  else c.chankan = false;
  if (!next.melds.some(m => m.type === 'kan' || m.type === 'ankan')) c.rinshan = false;
  if (next.melds.length) c.heavenly = 0;
  if (c.heavenly) c.heavenly = next.seatWind === 1 ? 1 : 2;
  if (c.rinshan) c.ippatsu = false;
  next.uraDoraIndicators = next.uraDoraIndicators.slice(0, next.doraIndicators.length);
  return next;
}

export function addMeld(input: HandInput, type: Meld['type'], selectedTile: Tile, handIndex?: number, chiStart = selectedTile.value): HandInput {
  if (input.melds.length >= 4) throw new Error('最多四组面子。');
  if (handIndex !== undefined && (!input.hand[handIndex] || !exactTileEqual(input.hand[handIndex], selectedTile))) {
    throw new Error('请重新选择要标记的暗手牌。');
  }
  const { suit, value } = selectedTile;
  if (type === 'chi' && (suit === 'z' || chiStart < 1 || chiStart > 7 || value < chiStart || value > chiStart + 2)) {
    throw new Error('吃牌需要同花色的连续三张数牌，顺子从 1–7 开始。');
  }

  const kan = type === 'kan' || type === 'ankan';
  const size = kan ? 4 : 3;
  const selectedPosition = type === 'chi' ? value - chiStart : 0;
  // Opening a hand can release ura indicators. Count stock under the new conditions.
  const base = normalizeInput({ ...input, melds: [...input.melds, { type, tiles: [] }],
    conditions: kan ? { ...input.conditions, ippatsu: false } : input.conditions });
  const hasRedFive = input.rules.redDora && suit !== 'z';
  const usedNormalFives = knownTiles(base).filter(t => t.suit === suit && t.value === 5 && !t.red).length;

  function assemble(useHand: boolean): HandInput {
    const hand = [...input.hand];
    const markedTile = useHand && handIndex !== undefined ? hand.splice(handIndex, 1)[0] : undefined;
    const tiles: Tile[] = [];
    let normalFivesLeft = 3 - usedNormalFives;
    for (let i = 0; i < size; i++) {
      const isSelected = i === selectedPosition;
      if (isSelected && markedTile) { tiles.push(markedTile); continue; }
      let tile: Tile = isSelected ? selectedTile : { suit, value: type === 'chi' ? chiStart + i : value };
      if (useHand) {
        let index = hand.findIndex(t => exactTileEqual(t, tile));
        if (index < 0 && !isSelected) index = hand.findIndex(t => tilesEqual(t, tile));
        if (index >= 0) { tiles.push(hand.splice(index, 1)[0]); continue; }
      }
      if (hasRedFive && tile.value === 5 && !tile.red) {
        if (normalFivesLeft <= 0 && !isSelected) tile = { ...tile, red: true };
        else normalFivesLeft--;
      }
      tiles.push(tile);
    }
    return { ...base, hand, melds: [...input.melds, { type, tiles }] };
  }

  // The palette can enter a separate meld, even if some identical tiles are in the hand.
  let paletteError: string | undefined;
  if (handIndex === undefined && input.hand.length <= expectedHandSize(base.melds)) {
    const fresh = assemble(false);
    [paletteError] = validateInput(fresh, false);
    if (!paletteError) return fresh;
  }

  const grouped = assemble(true);
  if (input.hand.length - grouped.hand.length < size - 1) {
    throw new Error(paletteError ?? (kan ? '标记杠需要暗手中至少三张同牌。'
      : type === 'chi' ? '标记吃需要暗手中至少两张能组成同一顺子的数牌。' : '标记碰需要暗手中至少两张同牌。'));
  }
  const [error] = validateInput(grouped, false);
  if (error) throw new Error(error);
  return grouped;
}

export function canUpgradePon(input: HandInput, meld: Meld): boolean {
  if (meld.type !== 'pon') return false;
  const fixedTiles = knownTiles({ ...input, hand: [] });
  return fixedTiles.filter(t => tilesEqual(t, meld.tiles[0])).length === 3;
}

export function upgradePon(input: HandInput, meldIndex: number): HandInput {
  const pon = input.melds[meldIndex];
  if (!pon || !canUpgradePon(input, pon)) throw new Error('加杠需要一组碰牌，且第四张牌须可用。');
  const first = pon.tiles[0];
  const index = input.hand.findIndex(t => tilesEqual(t, first));
  const red = input.rules.redDora && first.suit !== 'z' && first.value === 5 && !pon.tiles.some(t => t.red);
  const fourth = index >= 0 ? input.hand[index] : { suit: first.suit, value: first.value, red };
  const kan: Meld = { type: 'kan', tiles: [...pon.tiles, fourth] };
  return { ...input, hand: input.hand.filter((_, i) => i !== index), melds: input.melds.map((meld, i) => i === meldIndex ? kan : meld) };
}
