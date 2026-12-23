import { useEffect, useState } from 'react';
import type { HandInput } from './types';
import type { Tile, Meld } from './tiles';
import { tileToString, getDoraValue, SUIT_NAMES } from './tiles';
import { canUpgradePon } from './handInput';
import { expectedHandSize, isClosed } from './scoring';
import MahjongTile from './MahjongTile';
import TilePalette from './TilePalette';
import Icon from './Icons';

export type InputTarget = 'hand' | 'meld' | 'dora' | 'ura';
export type MeldType = Meld['type'];
export const MELD_NAMES: Record<MeldType, string> = { chi: '吃', pon: '碰', kan: '明杠', ankan: '暗杠' };
interface Props {
  input: HandInput; target: InputTarget; onTarget: (target: InputTarget) => void;
  meldType: MeldType; onMeldType: (type: MeldType) => void;
  onSelect: (tile: Tile, handIndex?: number, chiStart?: number) => void; disabledReason: (tile: Tile, handIndex?: number, chiStart?: number) => string | null;
  onRemoveHand: (index: number) => void;
  onRemoveMeld: (index: number) => void; onUpgradePon: (index: number) => void; onToggleMeldRed: (index: number, tileIndex: number) => void;
  onRemoveIndicator: (type: 'dora' | 'ura', index: number) => void;
  onSort: () => void; onUndo: () => void; canUndo: boolean; onClear: () => void;
  onPhotoImport?: () => void; onTextImport: () => void;
}
export default function HandWorkspace(props: Props) {
  const { input, target, onTarget, onSelect, disabledReason } = props;
  const expected = expectedHandSize(input.melds);
  const markingMeld = target === 'meld';
  const showPalette = target !== 'hand' || input.hand.length < expected;
  const destination = {
    hand: `暗手 · 还需 ${expected - input.hand.length} 张`,
    meld: `副露 · ${MELD_NAMES[props.meldType]}`,
    dora: '请选择表宝指示牌', ura: '请选择里宝指示牌',
  }[target];
  const markingChi = markingMeld && props.meldType === 'chi';
  const [chiIndex, setChiIndex] = useState<number | null>(null);
  useEffect(() => { setChiIndex(null); }, [input, target, props.meldType]);
  const sequences = markingChi ? input.hand.map((tile, index) =>
    [tile.value - 2, tile.value - 1, tile.value].filter(start =>
      tile.suit !== 'z' && start >= 1 && start <= 7 && !disabledReason(tile, index, start))) : [];
  return <section className="panel hand-workspace" aria-labelledby="hand-heading"
    onKeyDown={event => { if (target !== 'hand' && event.key === 'Escape') onTarget('hand'); }}>
    <div className="section-heading">
      <div className="heading-title"><h2 id="hand-heading">牌型</h2></div>
      <button className="text-import" onClick={props.onTextImport}>文本导入</button>
      {props.onPhotoImport && <button className="photo-open" onClick={props.onPhotoImport}>拍照录牌</button>}
    </div>
    <div className="hand-board">
      <div className="board-label"><button className={`board-target ${target === 'hand' ? 'active' : ''}`} aria-pressed={target === 'hand'} onClick={() => onTarget('hand')}>暗手 <span>{input.hand.length} / {expected}</span></button>
        <div className="board-tools"><button onClick={props.onSort} disabled={!input.hand.length}>理牌</button><button className="icon-button" aria-label="撤销上一步" title="撤销上一步" onClick={props.onUndo} disabled={!props.canUndo}><Icon name="undo" /></button><button className="icon-button" aria-label="清空牌型" title="清空牌型（可撤销）" onClick={props.onClear}><Icon name="trash" /></button></div></div>
      <div className="concealed-tiles">
        {input.hand.map((tile, index) => {
          const name = `暗手第${index + 1}张${tileToString(tile)}`;
          const starts = sequences[index];
          const reason = markingChi ? (starts.length ? null : '暗手中需要两张可组成顺子的数牌，并留有足够牌位。')
            : markingMeld ? disabledReason(tile, index) : null;
          return <MahjongTile key={index} tile={tile} disabled={!!reason} title={reason ?? undefined}
            onClick={() => {
              if (!markingMeld) props.onRemoveHand(index);
              else if (starts?.length > 1) setChiIndex(index);
              else onSelect(tile, index, starts?.[0]);
            }}
            label={markingMeld ? `将${name}标记为${MELD_NAMES[props.meldType]}` : `移除${name}`} />;
        })}
        {Array.from({ length: Math.max(0, expected - input.hand.length) }, (_, i) =>
          <button key={`slot-${i}`} className={`tile-placeholder ${i === 0 && target === 'hand' ? 'next-slot' : ''}`}
            aria-label="选择暗手" tabIndex={-1} aria-hidden={i > 0} onClick={() => onTarget('hand')}><span>＋</span></button>)}
      </div>
      {chiIndex !== null && sequences[chiIndex]?.length > 1 && <div className="chi-options" role="group" aria-label="选择顺子">
        <span>选择顺子</span>{sequences[chiIndex].map(start => <button key={start}
          onClick={() => onSelect(input.hand[chiIndex], chiIndex, start)}>{start}{start + 1}{start + 2}{SUIT_NAMES[input.hand[chiIndex].suit]}</button>)}
        <button onClick={() => setChiIndex(null)}>取消</button>
      </div>}
      <div className="meld-heading">
        <button className="meld-trigger" aria-expanded={markingMeld} aria-controls="meld-options" disabled={!markingMeld && input.melds.length === 4}
          onClick={() => onTarget(markingMeld ? 'hand' : 'meld')}>
          <span aria-hidden="true">{markingMeld ? '−' : '＋'}</span>副露
        </button>
        <span className="subtle">{isClosed(input) ? '门前清' : '已副露'}</span>
      </div>
      <div id="meld-options" className="meld-builder" hidden={!markingMeld}>
        <div className="segmented" role="group" aria-label="副露类型">{(Object.keys(MELD_NAMES) as MeldType[]).map(type =>
          <button key={type} aria-pressed={props.meldType === type} className={props.meldType === type ? 'selected' : ''} onClick={() => props.onMeldType(type)}>{MELD_NAMES[type]}</button>
        )}</div>
        <p>{props.meldType === 'chi' ? '点暗手选顺子，有两张即可补吃。用下方牌区录入时，点顺子最小的一张。'
          : props.meldType === 'pon' ? '暗手有两张同牌即可点牌碰出，也可从下方牌区直接录入一组碰。'
          : '点暗手里的三张同牌之一即可补成杠，也可从下方牌区直接录入整杠。'}</p>
      </div>
      {input.melds.length > 0 && <div className="meld-list">{input.melds.map((meld, index) => {
        const upgradeable = canUpgradePon(input, meld);
        return <div className="meld-chip" key={index}>
          <span className="meld-name">{MELD_NAMES[meld.type]}</span>
          <div className={`meld-tiles ${meld.type === 'ankan' ? 'concealed-kan' : ''}`}>{meld.tiles.map((tile, i) => <MahjongTile small key={i} tile={tile}
            onClick={tile.value === 5 && tile.suit !== 'z' && input.rules.redDora ? () => props.onToggleMeldRed(index, i) : undefined}
            label={`切换副露第${index + 1}组第${i + 1}张赤五`} title={tile.value === 5 && input.rules.redDora ? '点击切换赤五' : tileToString(tile)} />)}</div>
          {meld.type === 'pon' && <button className="upgrade-pon" disabled={!upgradeable}
            aria-label={`将第${index + 1}组碰加杠`} title={upgradeable ? '将这组碰补成明杠' : '第四张牌已用于其他面子、和牌或指示牌'}
            onClick={() => props.onUpgradePon(index)}>加杠</button>}
          <button className="icon-button" aria-label={`移除第${index + 1}组${MELD_NAMES[meld.type]}`} onClick={() => props.onRemoveMeld(index)}><Icon name="close" /></button>
        </div>;
      })}</div>}
      <div className="indicator-groups">{(['dora', 'ura'] as const).map(type => {
        const tiles = type === 'dora' ? input.doraIndicators : input.uraDoraIndicators;
        const disabled = tiles.length === 5 || (type === 'ura' && !input.conditions.riichi);
        const count = type === 'dora' ? `${tiles.length}/5` : !input.conditions.riichi ? '立直后' :
          input.doraIndicators.length ? `${tiles.length}/${input.doraIndicators.length}` : '先选表宝';
        return <div className={`indicator-group ${disabled ? 'muted-group' : ''}`} key={type}>
          <button disabled={disabled} aria-pressed={target === type} className={`board-target ${target === type ? 'active' : ''}`} onClick={() => onTarget(type)}>{type === 'dora' ? '表宝指示牌' : '里宝指示牌'} <span>{count}</span></button>
          <div className="indicator-tiles">{tiles.map((tile, index) => <div className="indicator-pair" key={index}>
            <MahjongTile small tile={tile} onClick={() => props.onRemoveIndicator(type, index)} label={`移除${type === 'dora' ? '表' : '里'}宝指示牌${tileToString(tile)}`} />
            <span className="dora-arrow">→</span><MahjongTile small tile={getDoraValue(tile)} />
          </div>)}{tiles.length < 5 && <button className="indicator-add" disabled={disabled} onClick={() => onTarget(type)} aria-label={type === 'dora' ? '选择表宝指示牌' : '选择里宝指示牌'}>＋</button>}</div>
        </div>;
      })}</div>
    </div>
    {showPalette && <>
      <div className="palette-heading">
        <div className="palette-status" aria-live="polite">{destination}</div>
        {target !== 'hand' && <button onClick={() => onTarget('hand')}>完成</button>}
      </div>
      <TilePalette onSelect={onSelect} disabledReason={disabledReason} redDora={input.rules.redDora} />
    </>}
  </section>;
}
