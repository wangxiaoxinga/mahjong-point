export type Suit = 'm' | 'p' | 's' | 'z';
export interface Tile { suit: Suit; value: number; red?: boolean }
export interface Meld { type: 'chi' | 'pon' | 'kan' | 'ankan'; tiles: Tile[] }
export const SUIT_NAMES: Record<Suit, string> = { m: '万', p: '筒', s: '索', z: '字' };
export const HONOR_NAMES: Record<number, string> = { 1: '东', 2: '南', 3: '西', 4: '北', 5: '白', 6: '发', 7: '中' };
export const WIND_NAMES = ['东', '南', '西', '北'];
export const ALL_TILES: Tile[] = (['m', 'p', 's', 'z'] as Suit[]).flatMap(suit =>
  Array.from({ length: suit === 'z' ? 7 : 9 }, (_, i) => ({ suit, value: i + 1 })));
export const RED_TILES: Tile[] = (['m', 'p', 's'] as Suit[]).map(suit => ({ suit, value: 5, red: true }));
export function tileToString(tile: Tile): string {
  return tile.suit === 'z' ? HONOR_NAMES[tile.value] : `${tile.red ? '赤' : ''}${tile.value}${SUIT_NAMES[tile.suit]}`;
}
export function tileKey(tile: Tile): string { return `${tile.suit}${tile.value}`; }
export function tileCode(tile: Tile): string { return `${tile.suit}${tile.red ? 0 : tile.value}`; }
export function imageKey(tile: Tile): string { return `${tile.red ? 0 : tile.value}${tile.suit}`; }
export function tilesEqual(a: Tile, b: Tile): boolean { return a.suit === b.suit && a.value === b.value; }
export function exactTileEqual(a: Tile, b: Tile): boolean { return tilesEqual(a, b) && !!a.red === !!b.red; }
export function sortTiles(tiles: Tile[]): Tile[] {
  return [...tiles].sort((a, b) => 'mpsz'.indexOf(a.suit) - 'mpsz'.indexOf(b.suit) || a.value - b.value || Number(!!b.red) - Number(!!a.red));
}
export function validTile(tile: Tile): boolean {
  return !!tile && ['m', 'p', 's', 'z'].includes(tile.suit) && Number.isInteger(tile.value)
    && tile.value >= 1 && tile.value <= (tile.suit === 'z' ? 7 : 9)
    && (!tile.red || tile.suit !== 'z' && tile.value === 5);
}
export function getDoraValue(tile: Tile): Tile {
  if (tile.suit === 'z') return { suit: 'z', value: tile.value <= 4 ? tile.value % 4 + 1 : (tile.value - 4) % 3 + 5 };
  return { suit: tile.suit, value: tile.value % 9 + 1 };
}
export function countTiles(tiles: Tile[]): Map<string, number> {
  const counts = new Map<string, number>();
  tiles.forEach(tile => counts.set(tileKey(tile), (counts.get(tileKey(tile)) ?? 0) + 1));
  return counts;
}
/** MPSZ notation; 0 denotes a red five. Never silently ignore input. */
export function parseNotation(text: string): Tile[] {
  const compact = text.toLowerCase().replace(/\s/g, '');
  if (!compact || !/^(?:[0-9]+[mpsz])+$/.test(compact)) throw new Error('请使用牌谱格式，如 123456m23488p123s；0 表示赤五。');
  const tiles: Tile[] = [];
  for (const match of compact.matchAll(/([0-9]+)([mpsz])/g)) {
    const suit = match[2] as Suit;
    for (const number of match[1]) {
      const n = Number(number);
      const tile: Tile = { suit, value: n === 0 ? 5 : n, ...(n === 0 ? { red: true } : {}) };
      if (!validTile(tile)) throw new Error('字牌只能使用 1–7，赤牌只能是数牌的赤五。');
      tiles.push(tile);
    }
  }
  return tiles;
}
export function toNotation(tiles: Tile[]): string {
  return (['m', 'p', 's', 'z'] as Suit[]).map(suit => {
    const values = sortTiles(tiles.filter(tile => tile.suit === suit)).map(tile => tile.red ? 0 : tile.value).join('');
    return values ? values + suit : '';
  }).join('');
}
