import { useState, type KeyboardEvent } from 'react';
import type { Tile, Suit } from './tiles';
import { ALL_TILES, RED_TILES, SUIT_NAMES, tileToString, tileCode } from './tiles';
import MahjongTile from './MahjongTile';

interface Props {
  onSelect: (tile: Tile) => void;
  disabledReason: (tile: Tile) => string | null;
  redDora: boolean;
}
export default function TilePalette({ onSelect, disabledReason, redDora }: Props) {
  const [active, setActive] = useState('m1');
  const tiles = redDora ? [...ALL_TILES, ...RED_TILES] : ALL_TILES;
  const reasons = new Map(tiles.map(tile => [tileCode(tile), disabledReason(tile)]));
  const codes = [...reasons.keys()];
  const start = Math.max(0, codes.indexOf(active));
  const tabStop = [...codes.slice(start), ...codes.slice(0, start)].find(code => !reasons.get(code));

  function selectTile(tile: Tile) {
    const focused = document.activeElement;
    const palette = focused?.matches('button:focus-visible') ? focused.closest('.tile-palette') : null;
    onSelect(tile);
    // A fourth copy disables its own button. Keep keyboard entry in the palette.
    if (palette) requestAnimationFrame(() => {
      if (focused?.matches(':disabled') && (document.activeElement === document.body || document.activeElement === focused)) {
        palette.querySelector<HTMLButtonElement>('button[tabindex="0"]')?.focus();
      }
    });
  }

  function navigate(event: KeyboardEvent<HTMLDivElement>) {
    const { key, currentTarget, target } = event;
    if (!(target instanceof HTMLButtonElement) || !['ArrowUp', 'ArrowDown', 'ArrowLeft', 'ArrowRight', 'Home', 'End'].includes(key)) return;
    event.preventDefault();
    const rows = Array.from(currentTarget.querySelectorAll('.palette-tiles, .red-palette'), row =>
      Array.from(row.querySelectorAll('button')));
    const row = rows.findIndex(buttons => buttons.includes(target));
    const col = rows[row].indexOf(target);
    let next: HTMLButtonElement | undefined;
    if (key === 'ArrowUp' || key === 'ArrowDown') {
      const step = key === 'ArrowUp' ? -1 : 1;
      for (let i = row + step; rows[i] && !next; i += step) {
        const buttons = rows[i];
        next = buttons.filter(b => !b.disabled).sort((a, b) =>
          Math.abs(buttons.indexOf(a) - col) - Math.abs(buttons.indexOf(b) - col))[0];
      }
    } else {
      const buttons = rows[row];
      const candidates = key === 'ArrowRight' ? buttons.slice(col + 1) : key === 'ArrowLeft' ? buttons.slice(0, col).reverse()
        : key === 'End' ? [...buttons].reverse() : buttons;
      next = candidates.find(b => !b.disabled);
    }
    next?.focus();
  }

  function renderTile(tile: Tile) {
    const code = tileCode(tile), reason = reasons.get(code);
    return <MahjongTile key={code} tile={tile} onFocus={() => setActive(code)} onClick={() => selectTile(tile)}
      tabIndex={tabStop === code ? 0 : -1}
      disabled={!!reason} label={`添加${tileToString(tile)}`} title={reason ?? `添加${tileToString(tile)}`} />;
  }

  return <div className="tile-palette" role="group" aria-label="选牌区，使用方向键移动" onKeyDown={navigate}>
    {(['m', 'p', 's', 'z'] as Suit[]).map(suit => <div className="palette-row" key={suit}>
      <span className="suit-label">{SUIT_NAMES[suit]}</span>
      <div className="palette-tiles">{ALL_TILES.filter(t => t.suit === suit).map(renderTile)}</div>
    </div>)}
    {redDora && <div className="red-palette"><span>赤五</span>{RED_TILES.map(renderTile)}<small>每种花色 1 张</small></div>}
  </div>;
}
