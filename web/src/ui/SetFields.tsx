import { kindOf, secondsOf, type Progression, type SetKind, type SetPlan } from '../domain/workout';
import { KIND_LABEL, parseNumber } from './format';
import { Segmented } from './kit';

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
  /** How many times the seconds are held in a timed set, nearly always once. */
  readonly holds: string;
  readonly kind: SetKind | null;
}

export const NEW_AMOUNT: AmountText = { reps: '10', weight: '', seconds: null, holds: '1', kind: null };

export const amountText = (s: SetPlan): AmountText => {
  const seconds = secondsOf(s);
  return { ...NEW_AMOUNT, ...(seconds === null ? { reps: String(s.reps) } : { holds: String(s.reps) }), seconds, weight: s.weight === null ? '' : String(s.weight), kind: kindOf(s) };
};

/** The amount typed, or null when it is not valid. */
export const parseAmount = (t: AmountText): SetPlan | null => {
  const reps = parseNumber(t.seconds === null ? t.reps : t.holds);
  const weight = parseNumber(t.weight);
  const validWeight = t.weight.trim() === '' || (weight !== null && weight >= 0 && weight <= 1000);
  return reps !== null && Number.isInteger(reps) && reps >= 1 && reps <= 10_000 && validWeight
    && (t.seconds === null || (Number.isInteger(t.seconds) && t.seconds >= 1 && t.seconds <= 86_400))
    ? { reps, weight, seconds: t.seconds, kind: t.kind } : null;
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
    <label className="row"><span className="grow">Raise the weight by itself</span>
      <input type="checkbox" className="switch" checked={value.on} onChange={(e) => onChange({ ...value, on: e.target.checked })} /></label>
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
