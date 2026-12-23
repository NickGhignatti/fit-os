import { useState } from 'react';
import { secondsOf, type Progression, type SetKind, type SetPlan } from '../domain/workout';
import { KIND_LABEL, parseNumber } from './format';
import { Segmented } from './kit';
import { TimeWheel } from './TimeWheel';

/** A number to raise and lower with two big buttons, or to type. Below [min] it empties when [clearable]. */
export const Stepper = ({ label, name = label, value, step = 1, min = 1, clearable = false, placeholder, onChange }: {
  label: string; /** What a screen reader says, when [label] is not enough to tell it apart. */ name?: string; value: string; step?: number; min?: number; clearable?: boolean; placeholder?: string; onChange: (value: string) => void;
}) => {
  const n = parseNumber(value);
  const move = (by: number) => {
    const next = Number(((n ?? 0) + by).toFixed(2));
    onChange(next >= min ? String(next) : clearable ? '' : String(min));
  };
  return (
    <div className="step-field">
      <span className="small muted" aria-hidden="true">{label}</span>
      <div className="step-row">
        <button type="button" className="step-btn" aria-label={`Less: ${name}`} disabled={n === null || (!clearable && n <= min)} onClick={() => move(-step)}>−</button>
        <input className="step-value" inputMode="decimal" aria-label={name} value={value} placeholder={placeholder}
          onFocus={(e) => e.target.select()} onChange={(e) => onChange(e.target.value)} />
        <button type="button" className="step-btn" aria-label={`More: ${name}`} onClick={() => move(step)}>+</button>
      </div>
    </div>
  );
};

/** What one set asks for, as typed; [parseAmount] reads it. */
export interface AmountText {
  readonly reps: string;
  readonly weight: string;
  /** Null for a set counted in reps alone. */
  readonly seconds: number | null;
}

export const amountText = (s: SetPlan): AmountText => ({ reps: String(s.reps), weight: s.weight === null ? '' : String(s.weight), seconds: secondsOf(s) });

/** The amount typed, or null when it is not valid. */
export const parseAmount = (t: AmountText): SetPlan | null => {
  const reps = parseNumber(t.reps);
  const weight = parseNumber(t.weight);
  const validWeight = t.weight.trim() === '' || (weight !== null && weight >= 0 && weight <= 1000);
  return reps !== null && Number.isInteger(reps) && reps >= 1 && reps <= 10_000 && validWeight
    && (t.seconds === null || (Number.isInteger(t.seconds) && t.seconds >= 1))
    ? { reps, weight, seconds: t.seconds } : null;
};

export const DEFAULT_HOLD = 30;

/** The reps, or the seconds of a hold, and the load on one line. [of] tells apart the sets of a list. */
export const RepsAndLoad = ({ value, onChange, of = '' }: { value: AmountText; onChange: (value: AmountText) => void; of?: string }) => (
  <div className="step-fields">
    {value.seconds === null
      ? <Stepper label="Reps" name={`Reps${of}`} value={value.reps} onChange={(reps) => onChange({ ...value, reps })} />
      : <Stepper label="Seconds" name={`Seconds${of}`} value={value.seconds === 0 ? '' : String(value.seconds)} step={5} onChange={(s) => onChange({ ...value, seconds: parseNumber(s) ?? 0 })} />}
    <Stepper label="kg" name={`kg${of}`} value={value.weight} step={2.5} min={0.01} clearable placeholder="body" onChange={(weight) => onChange({ ...value, weight })} />
  </div>
);

/** Reps or time, and the load, of a set. */
export const AmountFields = ({ value, onChange }: { value: AmountText; onChange: (value: AmountText) => void }) => {
  // The reps to go back to when switching from time.
  const [reps, setReps] = useState(value.seconds === null ? value.reps : '10');
  const timed = value.seconds !== null;
  return (
    <>
      <Segmented<'reps' | 'time'> label="Counted in" value={timed ? 'time' : 'reps'} options={[{ value: 'reps', label: 'Reps' }, { value: 'time', label: 'Time' }]}
        onChange={(mode) => {
          if ((mode === 'time') === timed) return;
          if (mode === 'time') { setReps(value.reps); onChange({ ...value, reps: '1', seconds: DEFAULT_HOLD }); }
          else onChange({ ...value, reps, seconds: null });
        }} />
      {value.seconds !== null && <TimeWheel label="Time of each rep" value={value.seconds} onChange={(seconds) => onChange({ ...value, seconds })} />}
      <div className="step-fields">
        <Stepper label="Reps" value={value.reps} onChange={(r) => onChange({ ...value, reps: r })} />
        <Stepper label="kg" value={value.weight} step={2.5} min={0.01} clearable placeholder="body" onChange={(weight) => onChange({ ...value, weight })} />
      </div>
    </>
  );
};

export const SetKindPicker = ({ value, onChange }: { value: SetKind | null; onChange: (kind: SetKind | null) => void }) => (
  <Segmented<SetKind | 'working'> label="Kind of set" value={value ?? 'working'} onChange={(k) => onChange(k === 'working' ? null : k)}
    options={[{ value: 'warmup', label: KIND_LABEL.warmup }, { value: 'working', label: 'Working' }, { value: 'drop', label: KIND_LABEL.drop }]} />
);

const RIR_CHOICES = [0, 1, 2, 3, 4, 5];

/** How many more reps were possible (reps in reserve); tapping the chosen one clears it. */
export const RirPicker = ({ value, onChange }: { value: number | null; onChange: (rir: number | null) => void }) => (
  <div className="rir" role="group" aria-label="Reps left in you">
    <span className="small muted">Reps left in you</span>
    {RIR_CHOICES.map((n) => (
      <button key={n} type="button" className={`rir-btn ${value === n ? 'on' : ''}`} aria-pressed={value === n} onClick={() => onChange(value === n ? null : n)}>{n}</button>
    ))}
  </div>
);

/** The progression fields as typed; [parseProgression] reads them. */
export interface ProgressionText {
  readonly on: boolean;
  readonly step: string;
  readonly top: string;
}

export const progressionText = (p: Progression | null | undefined): ProgressionText =>
  ({ on: Boolean(p), step: String(p?.stepKg ?? 2.5), top: p?.topReps ? String(p.topReps) : '' });

/** The progression typed, null when switched off, undefined when it is not valid. */
export const parseProgression = (t: ProgressionText): Progression | null | undefined => {
  if (!t.on) return null;
  const stepKg = parseNumber(t.step);
  const topReps = t.top.trim() === '' ? null : parseNumber(t.top);
  if (stepKg === null || stepKg <= 0 || stepKg > 100) return undefined;
  if (t.top.trim() !== '' && (topReps === null || !Number.isInteger(topReps) || topReps < 1 || topReps > 1000)) return undefined;
  return { stepKg, topReps };
};

export const ProgressionFields = ({ value, onChange }: { value: ProgressionText; onChange: (text: ProgressionText) => void }) => (
  <div className="stack">
    <label className="row"><input type="checkbox" checked={value.on} onChange={(e) => onChange({ ...value, on: e.target.checked })} /> Raise the weight by itself</label>
    {value.on && (
      <>
        <div className="row">
          <label className="stack grow"><span className="small muted">Add kg</span>
            <input className="field" inputMode="decimal" value={value.step} onChange={(e) => onChange({ ...value, step: e.target.value })} /></label>
          <label className="stack grow"><span className="small muted">Top reps (optional)</span>
            <input className="field" inputMode="numeric" value={value.top} placeholder="e.g. 12" onChange={(e) => onChange({ ...value, top: e.target.value })} /></label>
        </div>
        <p className="small muted">
          When you finish every working set, the next session adds this weight. With top reps, you first go up one rep at a time to
          that number. If you miss reps, the weight stays. The plan's weight is only where you start. Timed sets don't change.
        </p>
      </>
    )}
  </div>
);
