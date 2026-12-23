import { useRef, useState, type FormEvent } from 'react';
import { validateDiscardTiles } from './discardAnalysis';
import { exactTileEqual, parseNotation, sortTiles, tileToString, toNotation, type Tile } from './tiles';
import Icon from './Icons';
import MahjongTile from './MahjongTile';
import TilePalette from './TilePalette';
import './discardEditor.css';

const example = '77m68p2333058899s';

interface Props {
  tiles: Tile[];
  onChange: (tiles: Tile[]) => void;
}

export default function DiscardEditor({ tiles, onChange }: Props) {
  const [history, setHistory] = useState<Tile[][]>([]);
  const [replacing, setReplacing] = useState<number | null>(null);
  const [notation, setNotation] = useState<string | null>(null);
  const [error, setError] = useState('');
  const panel = useRef<HTMLElement>(null);
  const importButton = useRef<HTMLButtonElement>(null);
  const statusLine = useRef<HTMLDivElement>(null);
  const complete = tiles.length === 14;
  const importing = notation !== null;
  const hand = tiles.slice(0, 13);
  const draw = tiles[13];

  function closeEditor() {
    setError('');
    setReplacing(null);
    setNotation(null);
    if (importing) importButton.current?.focus({ preventScroll: true });
    if (replacing !== null) panel.current?.querySelector<HTMLButtonElement>('.discard-slot-active button')?.focus({ preventScroll: true });
  }

  function commit(next: Tile[]) {
    const problem = validateDiscardTiles(next);
    if (problem) { setError(problem); return; }
    closeEditor();
    if (next.length !== tiles.length || next.some((tile, i) => !exactTileEqual(tile, tiles[i]))) {
      setHistory(previous => [...previous.slice(-29), tiles]);
      onChange(next);
    }
    if (next.length === 14 && document.activeElement?.matches('.tile-palette button:focus-visible')) {
      statusLine.current?.focus({ preventScroll: true });
    }
  }

  function undo() {
    const previous = history[history.length - 1];
    if (!previous) return;
    closeEditor();
    setHistory(history.slice(0, -1));
    onChange(previous);
  }

  function toggleImport() {
    if (importing) { closeEditor(); return; }
    setReplacing(null);
    setError('');
    // Keep the draw separate even when its suit would sort before the concealed tiles.
    setNotation(toNotation(hand) + (draw ? ' ' + toNotation([draw]) : ''));
  }

  function importTiles(event: FormEvent) {
    event.preventDefault();
    let parsed: Tile[];
    try { parsed = parseNotation(notation ?? ''); }
    catch (reason) { setError((reason as Error).message); return; }
    if (parsed.length !== 14) {
      setError(`需要 14 张牌，当前 ${parsed.length} 张。请将摸牌放在最后。`);
      return;
    }
    commit(parsed);
  }

  function withTile(tile: Tile) {
    if (replacing === null) return [...tiles, tile];
    return tiles.map((current, index) => index === replacing ? tile : current);
  }

  function edit(index: number) {
    if (!complete) { commit(tiles.filter((_, i) => i !== index)); return; }
    if (index === replacing) { closeEditor(); return; }
    setReplacing(index);
    if (document.activeElement?.matches('button:focus-visible')) {
      requestAnimationFrame(() => panel.current?.querySelector<HTMLButtonElement>('.tile-palette button[tabindex="0"]')?.focus());
    }
  }

  function slot(index: number) {
    const tile = tiles[index];
    if (!tile) return <span key={index} aria-hidden="true"
      className={`tile-placeholder${index === tiles.length ? ' next-slot' : ''}`}>＋</span>;
    const name = index === 13 ? '摸牌' : `手牌第${index + 1}张`;
    return <span className={index === replacing ? 'discard-slot-active' : undefined} key={index}>
      <MahjongTile tile={tile} onClick={importing ? undefined : () => edit(index)}
        label={`${complete ? '替换' : '移除'}${name}${tileToString(tile)}`} />
    </span>;
  }

  const status = replacing !== null ? `替换${replacing === 13 ? '摸牌' : '手牌'} · ${tileToString(tiles[replacing])}`
    : complete ? '已录满 14 张，点牌可替换或移除' : hand.length === 13 ? '请选择摸牌' : `还需 ${13 - hand.length} 张手牌和 1 张摸牌`;

  return <section className="panel discard-editor" ref={panel} aria-labelledby="discard-editor-heading"
    onKeyDown={event => { if (event.key === 'Escape') closeEditor(); }}>
    <div className="section-heading">
      <div className="heading-title"><h2 id="discard-editor-heading">录入手牌</h2></div>
      <button className="text-import" onClick={() => commit(parseNotation(example))}>载入示例</button>
      <button className="text-import" ref={importButton} aria-expanded={importing} onClick={toggleImport}>文本导入</button>
    </div>
    <div className="discard-editor-board">
      <div className="discard-editor-main">
        <div className="board-label">
          <h3>手牌 <span>{hand.length} / 13</span></h3>
          <div className="board-tools">
            <button disabled={importing || hand.length < 2} onClick={() => commit([...sortTiles(hand), ...tiles.slice(13)])}>理牌</button>
            <button className="icon-button" aria-label="撤销上一步" title="撤销上一步" disabled={importing || !history.length} onClick={undo}><Icon name="undo" /></button>
            <button className="icon-button" aria-label="清空手牌" title="清空手牌（可撤销）" disabled={importing || !tiles.length} onClick={() => commit([])}><Icon name="trash" /></button>
          </div>
        </div>
        <div className="discard-editor-slots">{Array.from({ length: 13 }, (_, index) => slot(index))}</div>
      </div>
      <div className="discard-editor-draw">
        <h3>摸牌</h3>
        <div className="discard-editor-slots">{slot(13)}</div>
      </div>
    </div>
    {importing ? <form className="discard-editor-import" onSubmit={importTiles}>
      <label htmlFor="discard-notation">手牌文本</label>
      <input id="discard-notation" value={notation} onChange={event => { setNotation(event.target.value); setError(''); }}
        aria-describedby="discard-notation-hint" aria-invalid={!!error} placeholder={example} spellCheck={false}
        autoCapitalize="none" autoComplete="off" autoFocus required />
      <p id="discard-notation-hint">输入 14 张，最后一张为摸牌。m 万、p 筒、s 索、z 字牌，0 表示赤五。</p>
      {error && <div role="alert" className="inline-error">{error}</div>}
      <div><button type="button" className="text-button" onClick={closeEditor}>取消</button>
        <button type="submit" className="primary-button">导入牌型</button></div>
    </form> : <>
      <div className="palette-heading">
        <div className="palette-status" tabIndex={-1} ref={statusLine} aria-live="polite">{status}</div>
        {replacing !== null && <>
          <button onClick={() => commit(tiles.filter((_, i) => i !== replacing))}>移除这张</button>
          <button onClick={closeEditor}>取消</button>
        </>}
      </div>
      {error && <div className="inline-error" role="alert">{error}</div>}
      {(!complete || replacing !== null) && <TilePalette redDora onSelect={tile => commit(withTile(tile))}
        disabledReason={tile => validateDiscardTiles(withTile(tile))} />}
    </>}
  </section>;
}
