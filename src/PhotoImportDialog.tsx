import { useEffect, useRef, useState, type ChangeEvent } from 'react';
import Icon from './Icons';
import MahjongTile from './MahjongTile';
import { MELD_NAMES } from './HandWorkspace';
import { imageKey, tileToString, type Meld } from './tiles';
import type { Conditions, HandInput } from './types';
import { usePhotoCamera } from './usePhotoCamera';
import { recognizePhoto } from './photoServer';
import {
  PHOTO_REVIEW_ZONES, PHOTO_TILES, PHOTO_TILE_BY_KEY, PHOTO_MELDS,
  captureCameraPhoto, inspectPhoto, readPhoto, suggestMeld,
  type PhotoRect, type PhotoSource, type PhotoZone, type Review, type ReviewIssue, type ReviewTile,
} from './photoImport';

export type PhotoHand = Pick<HandInput, 'hand' | 'winningTile' | 'melds' | 'doraIndicators' | 'uraDoraIndicators'>
  & { riichi: Conditions['riichi'] };
type Edit = { zone: PhotoZone; index: number; key: string; destination: PhotoZone };

const noTiles: ReviewTile[] = [];

function regionStyle(rect: PhotoRect) {
  return { left: `${rect.x * 100}%`, top: `${rect.y * 100}%`, width: `${rect.w * 100}%`, height: `${rect.h * 100}%` };
}

export default function PhotoImportDialog({ onClose, onImport }: { onClose: () => void; onImport: (hand: PhotoHand) => string | null }) {
  const dialog = useRef<HTMLDialogElement>(null);
  const gallery = useRef<HTMLInputElement>(null), systemCamera = useRef<HTMLInputElement>(null);
  const lifetime = useRef<AbortController | undefined>(undefined);
  const liveCamera = usePhotoCamera();
  const job = useRef(0), nextId = useRef(0);
  const reviewHeading = useRef<HTMLHeadingElement>(null);
  const focusReview = useRef(false);
  const [photo, setPhoto] = useState<PhotoSource | null>(null);
  const [busy, setBusy] = useState(false), [error, setError] = useState('');
  const [review, setReview] = useState<Review | null>(null);
  const [edit, setEdit] = useState<Edit | null>(null);
  const [meldTypes, setMeldTypes] = useState<Partial<Record<PhotoZone, Meld['type']>>>({});
  const [riichi, setRiichi] = useState<Conditions['riichi']>(0);
  const editSelect = useRef<HTMLSelectElement>(null);
  const editTrigger = useRef<HTMLButtonElement | null>(null);
  const [feedback, setFeedback] = useState('');

  useEffect(() => {
    const element = dialog.current;
    const controller = new AbortController();
    lifetime.current = controller;
    element?.showModal();
    return () => { controller.abort(); job.current++; element?.close(); };
  }, []);
  useEffect(() => {
    if (!review || !focusReview.current) return;
    focusReview.current = false;
    reviewHeading.current?.focus();
  }, [review]);

  useEffect(() => () => { if (photo) URL.revokeObjectURL(photo.preview); }, [photo]);

  function clearReview() {
    setReview(null);
    setEdit(null);
    setMeldTypes({});
    setRiichi(0);
    setFeedback('');
  }

  async function identifyPhoto(source: PhotoSource, ticket: number) {
    const controller = lifetime.current;
    if (!controller) return;
    const entries = await recognizePhoto(source.jpeg, controller.signal);
    if (job.current !== ticket) return;
    const next: Review = new Map();
    for (const entry of entries) {
      const tile = PHOTO_TILE_BY_KEY.get(entry.label);
      const values = next.get(entry.zone) ?? [];
      values.push({ id: nextId.current++, rect: entry.rect, tile, uncertain: entry.uncertain || !tile });
      next.set(entry.zone, values);
    }
    setReview(next);
  }

  async function load(source: () => PhotoSource | Promise<PhotoSource>) {
    const ticket = ++job.current;
    setBusy(true);
    setError('');
    liveCamera.setMessage('');
    focusReview.current = false;
    try {
      const image = await source();
      if (job.current !== ticket) { URL.revokeObjectURL(image.preview); return; }
      setPhoto(image);
      clearReview();
      focusReview.current = true;
      await identifyPhoto(image, ticket);
    } catch (reason) {
      if (job.current === ticket) {
        focusReview.current = false;
        setError(reason instanceof Error ? reason.message : '图片处理失败。');
      }
    } finally {
      if (job.current === ticket) setBusy(false);
    }
  }

  function chooseFile(event: ChangeEvent<HTMLInputElement>) {
    const file = event.target.files?.[0];
    if (file) void load(() => readPhoto(file));
    event.target.value = '';
  }

  function openCamera() {
    if (!navigator.mediaDevices?.getUserMedia) {
      liveCamera.setMessage('此页面可使用系统相机，拍完会自动识别。');
      systemCamera.current?.click();
      return;
    }
    void liveCamera.open();
  }

  function takePhoto() {
    const video = liveCamera.video.current;
    if (busy || !video || !liveCamera.ready) return;
    void load(async () => {
      const captured = await captureCameraPhoto(video);
      liveCamera.close();
      return captured;
    });
  }

  async function scan() {
    if (busy || !photo) return;
    const ticket = ++job.current;
    setBusy(true);
    setError('');
    setFeedback('');
    try {
      focusReview.current = true;
      await identifyPhoto(photo, ticket);
      if (job.current !== ticket) return;
      setEdit(null);
      setMeldTypes({});
      setRiichi(0);
    } catch (reason) {
      if (job.current === ticket) {
        focusReview.current = false;
        setError(reason instanceof Error ? reason.message : '识别失败，请重试。');
      }
    } finally {
      if (job.current === ticket) setBusy(false);
    }
  }

  function openEditor(zone: PhotoZone, index: number, trigger: HTMLButtonElement) {
    if (busy) return;
    editTrigger.current = trigger;
    const tile = review?.get(zone)?.[index]?.tile;
    setEdit({ zone, index, destination: zone, key: tile ? imageKey(tile) : '' });
    setError('');
    setFeedback('');
    requestAnimationFrame(() => {
      editSelect.current?.focus({ preventScroll: true });
      editSelect.current?.closest('.photo-editor')?.scrollIntoView({ block: 'nearest' });
    });
  }

  function visitIssue(issue: ReviewIssue, trigger: HTMLButtonElement) {
    if (issue.target !== 'riichi' && issue.index !== undefined) {
      openEditor(issue.target, issue.index, trigger);
      return;
    }
    setError('');
    dialog.current?.querySelector<HTMLSelectElement>(`#photo-${issue.target}`)?.focus();
  }

  function closeEditor(tileId?: number) {
    setEdit(null);
    requestAnimationFrame(() => {
      const saved = dialog.current?.querySelector<HTMLButtonElement>(`#photo-tile-${tileId}`);
      const trigger = editTrigger.current;
      const origin = trigger?.isConnected ? trigger : trigger?.id ? dialog.current?.querySelector<HTMLButtonElement>(`#${trigger.id}`) : null;
      (saved ?? origin ?? reviewHeading.current)?.focus();
    });
  }

  function saveEdit(destination: PhotoZone) {
    if (busy || !review || !edit) return;
    const tile = PHOTO_TILE_BY_KEY.get(edit.key);
    if (!tile) return;
    const tiles = [...(review.get(edit.zone) ?? noTiles)];
    const previous = tiles[edit.index];
    const confirmed = { ...previous, id: previous?.id ?? nextId.current++, tile, uncertain: false };
    const next = new Map(review);
    if (edit.zone === destination) {
      tiles[edit.index] = confirmed;
    } else if (destination === 'win' && edit.zone === 'hand' && review.get('win')?.length === 1) {
      // Move the entire entry so the crop and any unconfirmed flag follow the physical tile.
      tiles[edit.index] = review.get('win')![0];
      next.set('win', [confirmed]);
      setFeedback(`${tileToString(tile)}已设为和牌，原和牌已换回暗手。`);
    } else {
      tiles.splice(edit.index, 1);
      next.set(destination, [...(review.get(destination) ?? noTiles), confirmed]);
      if (!tiles.length) setMeldTypes(types => ({ ...types, [edit.zone]: undefined }));
    }
    next.set(edit.zone, tiles);
    setReview(next);
    setError('');
    closeEditor(confirmed.id);
  }

  function removeEditedTile() {
    if (busy || !review || !edit) return;
    const tiles = (review.get(edit.zone) ?? noTiles).filter((_, index) => index !== edit.index);
    setReview(new Map(review).set(edit.zone, tiles));
    if (!tiles.length) setMeldTypes(previous => ({ ...previous, [edit.zone]: undefined }));
    setError('');
    closeEditor(tiles[edit.index]?.id ?? tiles[tiles.length - 1]?.id);
  }

  function chosenTiles(zone: PhotoZone) {
    return (review?.get(zone) ?? noTiles).flatMap(entry => entry.tile ? [entry.tile] : []);
  }

  const total = review ? [...review.values()].reduce((count, tiles) => count + tiles.length, 0) : 0;
  const { pending, issues, melds } = review ? inspectPhoto(review, meldTypes, riichi) : { pending: 0, issues: [], melds: [] };
  const nextMeld = PHOTO_MELDS.find(zone => !review?.get(zone.id)?.length);
  const showIssues = !!error && error === issues[0]?.message;
  const dimensions = liveCamera.active ? liveCamera.size : photo;
  const aspect = dimensions ? dimensions.width / dimensions.height : undefined;
  const entered = edit ? review?.get(edit.zone)?.[edit.index] : undefined;

  function apply() {
    if (busy || !review || edit) return;
    if (issues.length) {
      setError(issues[0].message);
      dialog.current?.querySelector<HTMLButtonElement>('.photo-issues button')?.focus();
      return;
    }
    const message = onImport({
      hand: chosenTiles('hand'), winningTile: chosenTiles('win')[0], melds,
      doraIndicators: chosenTiles('dora'), uraDoraIndicators: chosenTiles('ura'), riichi,
    });
    if (message) {
      setError(message);
      requestAnimationFrame(() => dialog.current?.querySelector<HTMLElement>('.photo-error')?.focus());
    } else onClose();
  }

  return <dialog ref={dialog} className="tool-dialog photo-dialog" aria-labelledby="photo-title" onCancel={onClose}
    onClick={event => { if (event.target === dialog.current) onClose(); }}>
    <div className="dialog-inner">
      <header><h2 id="photo-title">拍照录牌</h2><button className="icon-button" aria-label="关闭拍照录牌" onClick={onClose}><Icon name="close" /></button></header>
      <div className="dialog-body photo-body">
        <p>选择照片或拍照后，会将整张照片上传到本站服务识别。</p>
        {(!review || liveCamera.active) && <p>手牌尽量排成一行，和牌单放，副露按组分开，暗杠的四张也翻开拍。</p>}
        <div className="photo-frame"
          style={aspect ? { width: `min(100%, ${420 * aspect}px)`, aspectRatio: aspect } : undefined}>
          {liveCamera.active
            ? <video ref={liveCamera.video} className="photo-video" autoPlay muted playsInline aria-label="相机实时取景" />
            : photo && <img className="photo-image" src={photo.preview} alt="已选择的摆牌照片" draggable={false} />}
          {(liveCamera.active || !photo) && <div className="photo-guide" aria-label="拍摄辅助线">
            <span>指示牌</span><span>暗手 · 和牌单放</span><span>副露按组摆放</span>
          </div>}
          {!liveCamera.active && review && PHOTO_REVIEW_ZONES.flatMap(zone => (review.get(zone.id) ?? noTiles).map((entry, index) =>
            entry.rect && <button className={`photo-detection${entry.uncertain ? ' photo-detection-review' : ''}`}
              key={entry.id} style={regionStyle(entry.rect)} disabled={busy}
              aria-label={`从照片核对${zone.label}第${index + 1}张`}
              aria-pressed={edit?.zone === zone.id && edit.index === index}
              onClick={event => openEditor(zone.id, index, event.currentTarget)} />
          ))}
        </div>
        <div className="photo-actions">
          <input ref={gallery} type="file" accept="image/*" hidden aria-label="摆牌照片" onChange={chooseFile} />
          <input ref={systemCamera} type="file" accept="image/*" capture="environment" hidden aria-label="相机照片" onChange={chooseFile} />
          {liveCamera.active ? <>
            <button className="photo-button" disabled={busy} onClick={liveCamera.close}>取消拍照</button>
            <button className="primary-button" disabled={!liveCamera.ready || busy} onClick={takePhoto}>拍照并识别</button>
          </> : <>
            <button className="photo-button" disabled={busy} onClick={openCamera}>{photo ? '重新拍照' : '打开相机'}</button>
            {liveCamera.message && <button className="photo-button" disabled={busy} onClick={() => systemCamera.current?.click()}>使用系统相机</button>}
            <button className="photo-button" disabled={busy} onClick={() => gallery.current?.click()}>选择照片</button>
            {photo && <button className="photo-button" disabled={busy} onClick={() => void scan()}>重新识别</button>}
          </>}
        </div>
        {liveCamera.message && <p className="photo-hint" role="status">{liveCamera.message}</p>}
        {liveCamera.active && <p className="photo-hint" role="status">{liveCamera.ready ? '辅助线可用于对齐牌列。拍下后会自动识别整张照片。' : '正在等待相机取景…'}</p>}
        {busy && <p className="photo-hint" role="status">正在上传并识别照片…</p>}
        {error && !showIssues && <p className="photo-error" role="alert" tabIndex={-1}>{error}</p>}
        {!liveCamera.active && review && <fieldset className="photo-review" aria-labelledby="photo-review-title" aria-busy={busy} disabled={busy}>
          <div className="photo-review-heading"><h3 id="photo-review-title" ref={reviewHeading} tabIndex={-1}>核对识别结果</h3><span>{total} 张 · {pending} 张待确认</span></div>
          <p className="photo-hint">{total ? '点照片中的框或下方牌面，可改牌、调整归属或设为和牌。' : '未识别到牌面，请重新拍照或手动补录。'}</p>
          {issues.length > 0 && <section className="photo-issues" aria-label="待处理项" role={showIssues ? 'alert' : undefined}>
            <h4>待处理 · {issues.length} 项</h4>
            {issues.map(issue => <button key={issue.message} onClick={event => visitIssue(issue, event.currentTarget)}>
              <span>{issue.message}</span><Icon name="arrow" />
            </button>)}
          </section>}
          <div className="photo-zones">
            {PHOTO_REVIEW_ZONES.map(zone => {
              const tiles = review.get(zone.id) ?? noTiles;
              if (zone.id === nextMeld?.id && edit?.zone !== zone.id) {
                return <button key={zone.id} id="photo-add-meld" className="photo-button photo-add-meld" aria-label="添加副露"
                  onClick={event => openEditor(zone.id, 0, event.currentTarget)}>＋ 添加副露</button>;
              }
              if ((zone.id === 'unassigned' || zone.id.startsWith('meld')) && !tiles.length && edit?.zone !== zone.id) return null;
              const meldType = meldTypes[zone.id] ?? suggestMeld(chosenTiles(zone.id));
              return <section className={`photo-review-zone${zone.id === 'hand' ? ' photo-review-hand' : ''}`}
                data-zone={zone.id} key={zone.id} aria-label={zone.label}>
                <div className="photo-zone-heading"><h4>{zone.label} <small>{tiles.length} 张</small></h4>
                  {tiles.length > 0 && zone.id.startsWith('meld') && <select id={`photo-${zone.id}`} aria-label={`${zone.label}类型`} value={meldType}
                    onChange={event => { setMeldTypes(previous => ({ ...previous, [zone.id]: event.target.value as Meld['type'] || undefined })); setError(''); }}>
                    <option value="">选择类型</option>
                    {Object.entries(MELD_NAMES).map(([type, name]) => <option key={type} value={type}>{name}</option>)}
                  </select>}
                </div>
                <div className="photo-picks">
                  {tiles.map((entry, index) => <button className={`photo-pick${entry.uncertain ? ' photo-pick-review' : ''}`} key={entry.id} id={`photo-tile-${entry.id}`}
                    aria-pressed={edit?.zone === zone.id && edit.index === index}
                    aria-label={`${zone.label}第${index + 1}张，${entry.tile ? tileToString(entry.tile) : '未知'}${entry.uncertain ? '，待确认' : ''}`}
                    onClick={event => openEditor(zone.id, index, event.currentTarget)}>
                    {entry.rect && photo
                      ? <svg className="photo-crop" aria-hidden="true" preserveAspectRatio="none"
                        viewBox={`${entry.rect.x * photo.width} ${entry.rect.y * photo.height} ${entry.rect.w * photo.width} ${entry.rect.h * photo.height}`}>
                        <image href={photo.preview} width={photo.width} height={photo.height} />
                      </svg>
                      : entry.tile && <MahjongTile tile={entry.tile} small />}
                    <span>{entry.tile ? tileToString(entry.tile) : '未知'}</span>
                    {entry.uncertain && <small>待确认</small>}
                  </button>)}
                  {tiles.length < zone.limit && !(edit?.zone === zone.id && !entered) && <button className="photo-button photo-add" id={`photo-add-${zone.id}`} aria-label={`补录${zone.label}`}
                    onClick={event => openEditor(zone.id, tiles.length, event.currentTarget)}>＋补录</button>}
                </div>
                {edit?.zone === zone.id && <div className="photo-editor">
                  <label htmlFor="photo-tile-choice">第 {edit.index + 1} 张牌</label>
                  <select id="photo-tile-choice" ref={editSelect} value={edit.key} onChange={event => setEdit({ ...edit, key: event.target.value })}>
                    <option value="">选牌</option>
                    {PHOTO_TILES.map(tile => <option key={imageKey(tile)} value={imageKey(tile)}>{tileToString(tile)}</option>)}
                  </select>
                  {entered && <label>牌的归属 <select value={edit.destination}
                    onChange={event => setEdit({ ...edit, destination: event.target.value as PhotoZone })}>
                    {PHOTO_REVIEW_ZONES.filter(target => target.id === edit.zone || (review.get(target.id)?.length ?? 0) < target.limit
                      || (edit.zone === 'hand' && target.id === 'win' && review.get('win')?.length === 1))
                      .map(target => <option key={target.id} value={target.id}>{target.label}{edit.zone === 'hand' && target.id === 'win' && review.get('win')?.length ? '（交换）' : ''}</option>)}
                  </select></label>}
                  <div className="photo-actions">
                    <button className="photo-button photo-save" disabled={!edit.key} onClick={() => saveEdit(edit.destination)}>确认牌面</button>
                    {entered && zone.id === 'hand' && edit.destination === 'hand' && (review.get('win')?.length ?? 0) <= 1 &&
                      <button className="photo-button" disabled={!edit.key} onClick={() => saveEdit('win')}>设为和牌</button>}
                    <button className="photo-button" onClick={() => closeEditor()}>取消</button>
                    {entered && <button className="photo-button photo-remove" onClick={removeEditedTile}>移除此张</button>}
                  </div>
                </div>}
                {zone.id === 'win' && feedback && <p className="photo-hint" role="status">{feedback}</p>}
              </section>;
            })}
          </div>
          <div className="photo-import-footer">
            <label>立直状态 <select id="photo-riichi" value={riichi} onChange={event => { setRiichi(Number(event.target.value) as Conditions['riichi']); setError(''); }}>
              <option value="0">未立直</option><option value="1">立直</option><option value="2">两立直</option>
            </select></label>
            <p className="photo-hint">导入将替换当前牌型和指示牌，可撤销。和牌方式与风位请在牌桌上设置。</p>
            <div className="photo-submit">
              {edit ? <button className="photo-button" onClick={() => editSelect.current?.focus()}>继续编辑牌面</button>
                : <button className="photo-button" onClick={() => reviewHeading.current?.focus()}>{issues.length ? `查看 ${issues.length} 项待处理` : '返回核对'}</button>}
              <button className="primary-button" disabled={busy || !!edit} onClick={apply}>确认导入 <Icon name="arrow" /></button>
            </div>
          </div>
        </fieldset>}
      </div>
    </div>
  </dialog>;
}
