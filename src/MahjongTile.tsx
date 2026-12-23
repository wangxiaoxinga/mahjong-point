import type { Tile } from './tiles';
import { imageKey, tileToString } from './tiles';
import tileImages from './assets/tileImages';

interface Props { tile: Tile; onClick?: () => void; onFocus?: () => void; disabled?: boolean; tabIndex?: number; label?: string; title?: string; small?: boolean }
export default function MahjongTile({ tile, onClick, onFocus, disabled = false, label, title, tabIndex, small = false }: Props) {
  const body = <img src={tileImages[imageKey(tile)]} alt={tileToString(tile)} draggable={false} />;
  const className = `mahjong-tile${small ? ' small' : ''}${tile.red ? ' red-tile' : ''}`;
  return onClick
    ? <button type="button" tabIndex={tabIndex} className={className} onFocus={onFocus} onClick={onClick} disabled={disabled} aria-label={label ?? tileToString(tile)} title={title ?? label ?? tileToString(tile)}>{body}</button>
    : <span className={className} title={tileToString(tile)}>{body}</span>;
}
