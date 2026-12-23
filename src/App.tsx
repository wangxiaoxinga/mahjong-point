import { useEffect, useMemo, useRef, useState } from 'react';
import type { HandInput, Conditions, HistoryEntry, Rules, ScoreResult } from './types';
import type { Tile, Suit } from './tiles';
import { countTiles, tilesEqual, exactTileEqual, parseNotation, sortTiles } from './tiles';
import { createInput, DEFAULT_CONDITIONS } from './defaults';
import { analyzeHand, calculateScore, expectedHandSize, knownTiles, validateInput } from './scoring';
import { addMeld, isWinningWait, normalizeInput, upgradePon, waitChoices } from './handInput';
import { createHistoryId, readDraft, readHistory, saveDraft, saveHistory } from './storage';
import HandWorkspace, { MELD_NAMES, type InputTarget, type MeldType } from './HandWorkspace';
import SessionControls from './SessionControls';
import AppHeader from './AppHeader';
import { features } from './features';
import { AnalysisCard, ResultCard, resultSummary } from './ResultCard';
import ToolDialog, { type ToolTab } from './ToolDialog';
import PhotoImportDialog, { type PhotoHand } from './PhotoImportDialog';
import HistoryPanel from './HistoryPanel';
import Icon from './Icons';
import './photoImport.css';

function addTile(input: HandInput, target: InputTarget, meldType: MeldType, tile: Tile, handIndex?: number, chiStart?: number): HandInput {
  let next: HandInput;
  if (target === 'hand') {
    if (input.hand.length >= expectedHandSize(input.melds)) throw new Error('暗手已满，请先移除一张暗手。');
    next = { ...input, hand: [...input.hand, tile] };
  } else if (target === 'dora') {
    if (input.doraIndicators.length >= 5) throw new Error('表宝牌指示牌最多五张。');
    next = { ...input, doraIndicators: [...input.doraIndicators, tile] };
  } else if (target === 'ura') {
    if (!input.conditions.riichi) throw new Error('立直后才能输入里宝牌。');
    if (input.uraDoraIndicators.length >= input.doraIndicators.length) throw new Error('请先添加对应的表宝牌指示牌。');
    next = { ...input, uraDoraIndicators: [...input.uraDoraIndicators, tile] };
  } else return addMeld(input, meldType, tile, handIndex, chiStart);
  next = normalizeInput(next);
  const errors = validateInput(next, false);
  if (errors.length) throw new Error(errors[0]);
  return next;
}

function initialInput(): HandInput {
  const input = readDraft();
  // Older drafts could store a separate win even before the hand was complete.
  return input.winningTile && !isWinningWait(input) ? { ...input, winningTile: null } : input;
}

function showSection(node: HTMLElement | null, force = false) {
  requestAnimationFrame(() => {
    if (!node) return;
    const rect = node.getBoundingClientRect();
    const content = node.querySelector('.score-hero') ?? node;
    node.focus({ preventScroll: true });
    if (force || rect.top < 0 || content.getBoundingClientRect().bottom > window.innerHeight) {
      node.scrollIntoView({ block: 'start' });
    }
  });
}

type Calculation = { input: HandInput; result: ScoreResult };
type UndoStep = { input: HandInput; target: InputTarget; meldType: MeldType; calculation?: Calculation | null };

export default function App() {
  const [input, setInput] = useState<HandInput>(initialInput);
  const [target, setTarget] = useState<InputTarget>('hand');
  const [meldType, setMeldType] = useState<MeldType>('chi');
  const [undo, setUndo] = useState<UndoStep[]>([]);
  const [history, setHistory] = useState<HistoryEntry[]>(readHistory);
  const [calculated, setCalculated] = useState<Calculation | null>(null);
  const [tool, setTool] = useState<ToolTab | 'photo' | null>(null);
  const [error, setError] = useState(''), [toast, setToast] = useState('');
  const resultsRef = useRef<HTMLDivElement>(null), inputRef = useRef<HTMLDivElement>(null), errorRef = useRef<HTMLDivElement>(null);
  const storageWarned = useRef(false);
  const analysis = useMemo(() => analyzeHand(input), [input]);
  const choices = waitChoices(input, analysis);
  const stale = !!calculated && JSON.stringify(calculated.input) !== JSON.stringify(input);
  const canChooseWait = analysis?.shanten === 0 && analysis.remaining > 0;
  const missing = !analysis ? '补录暗手' : input.winningTile ? '' : canChooseWait ? '前往听牌区' : '调整牌型';

  useEffect(() => {
    const id = setTimeout(() => {
      if (!saveDraft(input) && !storageWarned.current) { storageWarned.current = true; setToast('浏览器未允许本地保存，当前页面仍可使用。'); }
    }, 250);
    return () => clearTimeout(id);
  }, [input]);
  useEffect(() => { if (!saveHistory(history) && !storageWarned.current) { storageWarned.current = true; setToast('历史记录无法保存，请导出备份。'); } }, [history]);
  useEffect(() => { if (!toast) return; const id = setTimeout(() => setToast(''), 4500); return () => clearTimeout(id); }, [toast]);

  useEffect(() => { if (error) showSection(errorRef.current); }, [error]);

  function commit(next: HandInput, notification?: string, replaceResult = false) {
    const normalized = normalizeInput(next), errors = validateInput(normalized, false);
    if (errors.length) { setError(errors[0]); return false; }
    if (normalized.winningTile && !isWinningWait(normalized)) normalized.winningTile = null;
    // Persist before the render so an immediate reload cannot lose the latest edit.
    if (!saveDraft(normalized) && !storageWarned.current) { storageWarned.current = true; setToast('草稿无法保存，请保持页面开启或导出历史。'); }
    const step: UndoStep = { input, target, meldType };
    if (replaceResult) step.calculation = calculated;
    if (replaceResult || JSON.stringify(input) !== JSON.stringify(normalized)) setUndo(prev => [...prev.slice(-29), step]);
    setInput(normalized); setError('');
    if ((target === 'ura' && (!normalized.conditions.riichi || normalized.uraDoraIndicators.length >= normalized.doraIndicators.length))
      || (target === 'dora' && normalized.doraIndicators.length === 5)) setTarget('hand');
    if (notification) setToast(notification);
    return true;
  }
  function undoStep() {
    const previous = undo[undo.length - 1];
    if (!previous) return;
    setInput(previous.input); setTarget(previous.target); setMeldType(previous.meldType);
    if (previous.calculation !== undefined) setCalculated(previous.calculation);
    setUndo(undo.slice(0, -1)); setError('');
    setToast(saveDraft(previous.input) ? '已撤销上一步。' : '已撤销，但浏览器未能保存草稿。');
  }
  function selectTarget(destination: InputTarget) {
    if (destination === 'ura' && input.uraDoraIndicators.length >= input.doraIndicators.length) {
      setToast('请先添加对应的表宝指示牌。');
      setTarget(input.doraIndicators.length < 5 ? 'dora' : 'hand');
    } else setTarget(destination);
  }
  function change(patch: Partial<HandInput>) { commit({ ...input, ...patch }); }
  function conditions(patch: Partial<Conditions>) {
    let next = { ...input, conditions: { ...input.conditions, ...patch } };
    if (patch.riichi) next.conditions.heavenly = 0;
    if (patch.lastTile) { next.conditions.rinshan = false; next.conditions.chankan = false; next.conditions.heavenly = 0; }
    if (patch.chankan) { next = { ...next, winType: 'ron' }; next.conditions.lastTile = false; next.conditions.rinshan = false; next.conditions.heavenly = 0; }
    if (patch.rinshan) { next = { ...next, winType: 'tsumo' }; next.conditions.lastTile = false; next.conditions.chankan = false; next.conditions.ippatsu = false; next.conditions.heavenly = 0; }
    if (patch.heavenly) next = { ...next, winType: 'tsumo', conditions: { ...DEFAULT_CONDITIONS, heavenly: patch.heavenly } };
    commit(next);
  }
  function showWaitChoices(focus: boolean) {
    requestAnimationFrame(() => {
      const column = inputRef.current;
      const panel = column?.querySelector<HTMLElement>('.analysis-card');
      if (!column || !panel) return;
      if (focus) (panel.querySelector<HTMLButtonElement>('button:enabled') ?? panel).focus({ preventScroll: true });
      // Keep the hand visible alongside its waits whenever the viewport has room.
      const section = column.offsetHeight + 12 <= window.innerHeight ? column : panel;
      section.scrollIntoView({ block: 'nearest' });
    });
  }
  function select(tile: Tile, handIndex?: number, chiStart?: number) {
    try {
      const next = addTile(input, target, meldType, tile, handIndex, chiStart);
      const keyboard = !!document.activeElement?.matches('button:focus-visible');
      if (!commit(next)) return;
      const full = next.hand.length === expectedHandSize(next.melds);
      if (target === 'meld') {
        setToast(`已记录${MELD_NAMES[meldType]}。`);
        if (next.melds.length === 4 || full) setTarget('hand');
      }
      if (full && (target === 'hand' || target === 'meld')) showWaitChoices(keyboard);
    } catch (e) { setError((e as Error).message); }
  }
  function disabledReason(tile: Tile, handIndex?: number, chiStart?: number) {
    try { addTile(input, target, meldType, tile, handIndex, chiStart); return null; } catch (e) { return (e as Error).message; }
  }
  function chooseWait(tile: Tile) {
    const selected = input.winningTile && exactTileEqual(input.winningTile, tile);
    if (!selected && !choices.some(choice => choice.remaining && exactTileEqual(choice.tile, tile))) return;
    if (commit({ ...input, winningTile: selected ? null : tile })) setTarget('hand');
  }
  function changeRules(rules: Rules) {
    const counts = countTiles(knownTiles(input));
    const redSuits = new Set<Suit>();
    if (rules.redDora && !input.rules.redDora) for (const suit of ['m', 'p', 's'] as Suit[]) if (counts.get(`${suit}5`) === 4) redSuits.add(suit);
    function transform(tile: Tile): Tile {
      if (!rules.redDora && tile.red) return { suit: tile.suit, value: tile.value };
      if (tile.value === 5 && redSuits.has(tile.suit)) { redSuits.delete(tile.suit); return { ...tile, red: true }; }
      return tile;
    }
    commit({ ...input, rules, hand: input.hand.map(transform), winningTile: input.winningTile ? transform(input.winningTile) : null,
      melds: input.melds.map(m => ({ ...m, tiles: m.tiles.map(transform) })), doraIndicators: input.doraIndicators.map(transform), uraDoraIndicators: input.uraDoraIndicators.map(transform) });
  }
  function calculate() {
    setToast('');
    try {
      if (analysis && !input.winningTile) {
        if (analysis.shanten) throw new Error(`当前 ${analysis.shanten} 向听，请根据有效进张调整暗手。`);
        if (!analysis.remaining) throw new Error('听牌已全部用尽，请核对暗手、副露和指示牌。');
        throw new Error('请在听牌区选择一张和牌。');
      }
      const result = calculateScore(input), snapshot = structuredClone(input);
      setCalculated({ input: snapshot, result }); setError('');
      const entry: HistoryEntry = { id: createHistoryId(), timestamp: Date.now(), input: snapshot, result };
      setHistory(prev => JSON.stringify(prev[0]?.input) === JSON.stringify(snapshot)
        ? [entry, ...prev.slice(1)] : [entry, ...prev].slice(0, 40));
      showSection(resultsRef.current, window.innerWidth < 1024);
    } catch (e) {
      if (missing) setTarget('hand');
      setError((e as Error).message);
      if (error) showSection(errorRef.current);
    }
  }
  function clear(nextHand = false) {
    const next = { ...createInput(), fieldWind: input.fieldWind, seatWind: input.seatWind, winType: input.winType, honba: input.honba, riichiSticks: input.riichiSticks, rules: input.rules };
    if (commit(next, '已清空牌型，保留局况和规则。可撤销。', nextHand)) {
      setTarget('hand');
      if (nextHand) { setCalculated(null); showSection(inputRef.current, true); }
    }
  }
  function importNotation(text: string, winning: string) {
    try {
      const parsed = parseNotation(text), expected = expectedHandSize(input.melds);
      const specified = winning.trim() ? parseNotation(winning) : [];
      if (specified.length > 1) throw new Error('和牌只能输入一张。');
      let winningTile = specified[0] ?? null;
      if (parsed.length === expected + 1) {
        winningTile ??= parsed[parsed.length - 1];
        const index = parsed.findIndex(t => exactTileEqual(t, winningTile!));
        if (index < 0) throw new Error('指定和牌不在完整牌型中；赤五与普通五请分别输入。');
        parsed.splice(index, 1);
      } else if (parsed.length !== expected) throw new Error(`当前副露下应输入${expected}张暗手，或${expected + 1}张完整牌型。`);
      const next = { ...input, hand: parsed, winningTile }, errors = validateInput(next, false);
      if (errors.length) return errors[0];
      if (winningTile && !isWinningWait(next)) return '这张和牌不在听牌中。请核对牌型，或只导入暗手后在听牌区选择。';
      commit(next, '牌型已导入。'); setTarget('hand'); return null;
    } catch (e) { return (e as Error).message; }
  }
  function importPhoto({ riichi, ...tiles }: PhotoHand) {
    const next = { ...input, ...tiles, conditions: { ...DEFAULT_CONDITIONS, riichi } };
    const [problem] = validateInput(next);
    if (problem) return problem;
    if (!isWinningWait(next)) return '识别出的和牌不在听牌中，请核对暗手、副露和和牌。';
    if (!commit(next, '照片牌型已导入，可撤销。')) return '牌型未能导入，请核对识别结果。';
    setTarget('hand');
    return null;
  }
  async function copy() {
    if (!calculated || stale) return;
    try { await navigator.clipboard.writeText(resultSummary(calculated.input, calculated.result)); setToast('计算结果已复制。'); }
    catch { setError('浏览器未允许复制，请手动选择结果内容复制。'); }
  }
  function restoreEntry(entry: HistoryEntry) {
    if (!commit(structuredClone(entry.input), '已恢复牌型、局况和规则。', true)) return;
    setCalculated({ input: entry.input, result: entry.result }); setTarget('hand');
    showSection(resultsRef.current, true);
  }

  return <div className="app-shell">
    <AppHeader active="calculator" onOpenTools={() => setTool('quick')} />
    <main>
      <div className="workspace-grid"><div className="input-column" ref={inputRef} tabIndex={-1}>
        <HandWorkspace input={input} target={target} onTarget={selectTarget} meldType={meldType} onMeldType={setMeldType} onSelect={select} disabledReason={disabledReason}
          onPhotoImport={features.photo ? () => setTool('photo') : undefined} onTextImport={() => setTool('import')}
          onSort={() => change({ hand: sortTiles(input.hand) })} onUndo={undoStep} canUndo={undo.length > 0} onClear={() => clear()}
          onRemoveHand={index => { change({ hand: input.hand.filter((_, i) => i !== index) }); setTarget('hand'); }}
          onRemoveMeld={index => { change({ melds: input.melds.filter((_, i) => i !== index) }); setTarget('hand'); }}
          onUpgradePon={index => {
            const next = upgradePon(input, index);
            const needsTile = next.hand.length < input.hand.length;
            if (commit(next, needsTile ? '已加杠，请补一张暗手。' : '已加杠。') && needsTile) setTarget('hand');
          }}
          onToggleMeldRed={(index, tileIndex) => {
            const meld = input.melds[index], tile = meld.tiles[tileIndex];
            if (tile.value !== 5 || tile.suit === 'z') return;
            const tiles = meld.tiles.map((t, i) => i === tileIndex ? { ...t, red: !t.red } : !tile.red && tilesEqual(t, tile) ? { ...t, red: false } : t);
            change({ melds: input.melds.map((m, i) => i === index ? { ...m, tiles } : m) });
          }} onRemoveIndicator={(type, index) => change(type === 'dora' ? {
            doraIndicators: input.doraIndicators.filter((_, i) => i !== index), uraDoraIndicators: input.uraDoraIndicators.filter((_, i) => i !== index),
          } : { uraDoraIndicators: input.uraDoraIndicators.filter((_, i) => i !== index) })} />
        {analysis && <AnalysisCard analysis={analysis} choices={choices}
          winningTile={input.winningTile} onSelect={chooseWait} />}
      </div>
      <div className="result-column">
        <SessionControls input={input} onChange={change} onConditions={conditions} />
        <div className="calculate-bar">
          {error && <div className="inline-error page-error" role="alert" ref={errorRef} tabIndex={-1}>
            <Icon name="info" /><span>{error}</span>
            {missing && <button className="fix-input" onClick={() => {
              setTarget('hand');
              if (canChooseWait) showWaitChoices(true);
              else showSection(inputRef.current, true);
            }}>{missing}</button>}
            <button className="icon-button" aria-label="关闭提示" onClick={() => setError('')}><Icon name="close" /></button>
          </div>}
          <button className="primary-button" onClick={calculate}><Icon name="spark" />{stale ? '重新计算点数' : '计算点数'} <Icon name="arrow" /></button>
        </div>
        <div className="result-anchor" ref={resultsRef} tabIndex={-1} hidden={!calculated}>
          {calculated && <ResultCard result={calculated.result} input={calculated.input} stale={stale} onCopy={copy}
            onEdit={() => showSection(inputRef.current, true)} onNext={() => clear(true)} />}
        </div>
        <HistoryPanel history={history} onHistory={setHistory} onRestore={restoreEntry} onNotice={setToast} />
      </div></div>
    </main>
    {tool === 'photo' ? <PhotoImportDialog onClose={() => setTool(null)} onImport={importPhoto} />
      : tool && <ToolDialog tab={tool} onTab={setTool} onClose={() => setTool(null)} input={input} onRules={changeRules} onImport={importNotation} />}
    <div className={`toast ${toast ? 'visible' : ''}`} role="status" aria-live="polite">{toast && <><Icon name="check" />{toast}</>}</div>
  </div>;
}
