import type { Progression, SetKind } from '../domain/workout';
import { KIND_LABEL, parseNumber } from './format';
import { Segmented } from './kit';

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
