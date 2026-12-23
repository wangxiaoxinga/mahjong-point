import { useState, type KeyboardEvent, type PointerEvent } from 'react';

const choices = {
  han: { label: '番数', unit: '番', values: Array.from({ length: 100 }, (_, i) => i + 1) },
  fu: { label: '符数', unit: '符', values: [20, 25, ...Array.from({ length: 48 }, (_, i) => (i + 3) * 10)] },
  yakuman: { label: '役满倍数', unit: '倍', values: Array.from({ length: 20 }, (_, i) => i + 1) },
};

interface Props {
  type: keyof typeof choices;
  value: string;
  onChange: (value: string) => void;
}

export default function PracticePicker({ type, value, onChange }: Props) {
  const { label, unit, values } = choices[type];
  const common = values.slice(0, 6);
  const [preview, setPreview] = useState<string | null>(null);
  const displayed = preview ?? value;
  const focusIndex = Math.max(0, common.indexOf(Number(value)));

  function valueAt(event: PointerEvent<HTMLDivElement>) {
    const rect = event.currentTarget.getBoundingClientRect();
    if (event.clientY < rect.top - 20 || event.clientY > rect.bottom + 20) return null;
    const index = Math.floor((event.clientX - rect.left) / rect.width * common.length);
    return String(common[Math.max(0, Math.min(index, common.length - 1))]);
  }

  function start(event: PointerEvent<HTMLDivElement>) {
    if (!event.isPrimary || event.button !== 0 || event.currentTarget.closest('fieldset:disabled')) return;
    // A vertical scroll cancels the pointer. Only commit on release, even across buttons.
    event.currentTarget.setPointerCapture(event.pointerId);
    setPreview(valueAt(event));
  }

  function finish(event: PointerEvent<HTMLDivElement>) {
    if (!event.currentTarget.hasPointerCapture(event.pointerId)) return;
    const next = valueAt(event);
    setPreview(null);
    if (next !== null) onChange(next);
  }

  function navigate(event: KeyboardEvent<HTMLButtonElement>, index: number) {
    let next: number;
    switch (event.key) {
      case 'ArrowLeft': next = Math.max(0, index - 1); break;
      case 'ArrowRight': next = Math.min(common.length - 1, index + 1); break;
      case 'Home': next = 0; break;
      case 'End': next = common.length - 1; break;
      default: return;
    }
    event.preventDefault();
    onChange(String(common[next]));
    event.currentTarget.parentElement?.querySelectorAll('button')[next].focus();
  }

  return <div className="practice-picker">
    <div className="picker-heading">
      <label htmlFor={`practice-${type}`}>{label}</label>
      {type === 'han' && <small>含宝牌</small>}
      <select id={`practice-${type}`} required value={displayed} onChange={event => onChange(event.target.value)}>
        <option value="">全部{label}</option>
        {values.map(n => <option key={n} value={n}>{n}{unit}</option>)}
      </select>
    </div>
    <div className="picker-options" role="group" aria-label={`常用${label}`}
      onPointerDown={start} onPointerUp={finish} onPointerCancel={() => setPreview(null)}
      onLostPointerCapture={() => setPreview(null)}
      onPointerMove={event => {
        if (event.currentTarget.hasPointerCapture(event.pointerId)) setPreview(valueAt(event));
      }}>
      {common.map((n, index) => <button key={n} type="button" aria-label={`${n}${unit}`}
        tabIndex={index === focusIndex ? 0 : -1} aria-pressed={displayed === String(n)}
        onClick={() => onChange(String(n))} onKeyDown={event => navigate(event, index)}>{n}</button>)}
    </div>
  </div>;
}
