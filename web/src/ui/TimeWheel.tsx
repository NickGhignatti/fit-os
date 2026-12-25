import { useLayoutEffect, useRef, useState, type KeyboardEvent } from 'react';
import { t } from '../i18n';

/** The height of a row, as in .wheel of styles.css. */
const ROW_PX = 40;

/** One column of numbers to spin with a finger, tap, or move with the arrow keys. */
const WheelColumn = ({ label, values, value, onChange }: {
  label: string; values: readonly number[]; value: number; onChange: (value: number) => void;
}) => {
  const column = useRef<HTMLDivElement>(null);
  // What the wheel itself shows: only a value set from elsewhere moves it, so it never fights the finger.
  const shown = useRef<number | null>(null);
  useLayoutEffect(() => {
    if (shown.current === value || !column.current) return;
    column.current.scrollTop = values.indexOf(value) * ROW_PX;
    shown.current = value;
  }, [value, values]);

  const spun = () => {
    const row = Math.round(column.current!.scrollTop / ROW_PX);
    const next = values[Math.min(Math.max(row, 0), values.length - 1)]!;
    if (next === shown.current) return;
    shown.current = next;
    onChange(next);
  };
  const onKey = (e: KeyboardEvent) => {
    const step = e.key === 'ArrowUp' ? 1 : e.key === 'ArrowDown' ? -1 : 0;
    const next = values[values.indexOf(value) + step];
    if (step === 0 || next === undefined) return;
    e.preventDefault();
    onChange(next);
  };

  return (
    <div className="wheel-column">
      <span className="small muted" aria-hidden="true">{label}</span>
      <div ref={column} className="wheel" role="spinbutton" tabIndex={0} aria-label={label} aria-valuenow={value}
        aria-valuemin={values[0]} aria-valuemax={values.at(-1)} onScroll={spun} onKeyDown={onKey}>
        {values.map((v) => (
          <div key={v} className={`wheel-row ${v === value ? 'on' : ''}`} onClick={() => onChange(v)}>{String(v).padStart(2, '0')}</div>
        ))}
      </div>
    </div>
  );
};

const upTo = (count: number, step: number, also: number): number[] =>
  [...new Set([...Array.from({ length: Math.ceil(count / step) }, (_, i) => i * step), also])].sort((a, b) => a - b);

/** Minutes and seconds on two wheels; seconds go by [step], besides the ones it starts from. */
export const TimeWheel = ({ label, value, step = 1, onChange }: { label: string; value: number; step?: number; onChange: (seconds: number) => void }) => {
  const [minutes, seconds] = [Math.floor(value / 60), value % 60];
  const [minuteRows] = useState(() => upTo(60, 1, minutes));
  const [secondRows] = useState(() => upTo(60, step, seconds));
  return (
    <div className="time-wheel" role="group" aria-label={label}>
      <WheelColumn label={t('training.minutes')} values={minuteRows} value={minutes} onChange={(m) => onChange(m * 60 + seconds)} />
      <span className="wheel-colon" aria-hidden="true">:</span>
      <WheelColumn label={t('training.seconds')} values={secondRows} value={seconds} onChange={(s) => onChange(minutes * 60 + s)} />
    </div>
  );
};
