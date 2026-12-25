import { useState, type CSSProperties } from 'react';
import { useContainer, useStream } from '../app/hooks';
import { targetsForProfile } from '../domain/nutritionTargets';
import type { Profile } from '../domain/profile';
import { t } from '../i18n';
import { formatWeight, parseNumber } from './format';
import { Loading, Modal, RoundActions } from './kit';

type TargetKey = 'customKcal' | 'customProtein' | 'customCarbs' | 'customFat';

interface Field {
  readonly key: TargetKey;
  readonly nutrient: 'kcal' | 'protein' | 'carbs' | 'fat';
  readonly unit: string;
  readonly min: number;
  readonly max: number;
}

interface Macro extends Field {
  readonly color: string;
  readonly kcalPerGram: number;
  /** Where the slider ends; more can still be typed. */
  readonly sliderMax: number;
}

const CALORIES: Field = { key: 'customKcal', nutrient: 'kcal', unit: 'kcal', min: 500, max: 10_000 };
const MACROS: readonly Macro[] = [
  { key: 'customProtein', nutrient: 'protein', unit: 'g', min: 0, max: 1_000, color: 'var(--protein)', kcalPerGram: 4, sliderMax: 300 },
  { key: 'customCarbs', nutrient: 'carbs', unit: 'g', min: 0, max: 2_000, color: 'var(--carbs)', kcalPerGram: 4, sliderMax: 500 },
  { key: 'customFat', nutrient: 'fat', unit: 'g', min: 0, max: 1_000, color: 'var(--fat)', kcalPerGram: 9, sliderMax: 200 },
];
const FIELDS: readonly Field[] = [CALORIES, ...MACROS];
const labelOf = ({ nutrient }: Field): string => t(nutrient === 'kcal' ? 'targets.calories' : `macro.${nutrient}`);
const NO_TARGETS = { customKcal: null, customProtein: null, customCarbs: null, customFat: null } as const;

const KCAL_STEP = 50;
/** Where − and + start from when nothing is known yet. */
const USUAL_KCAL = 2_000;

const RING_RADIUS = 88;
const RING_LENGTH = 2 * Math.PI * RING_RADIUS;
const RING_GAP = 5;

const text = (n: number | null) => (n === null ? '' : formatWeight(Math.round(n * 10) / 10));

/** The day's targets: calories in a ring split by macro, and a slider per macro. A macro left automatic follows the rest. */
const TargetsForm = ({ profile, weightKg, onClose }: { profile: Profile; weightKg: number | null; onClose: () => void }) => {
  const { repos } = useContainer();
  const [typed, setTyped] = useState(() => Object.fromEntries(FIELDS.map((f) => [f.key, text(profile[f.key])])) as Record<TargetKey, string>);
  const set = (key: TargetKey, value: string) => setTyped((t) => ({ ...t, [key]: value }));

  const numbers = Object.fromEntries(FIELDS.map((f) => [f.key, typed[f.key].trim() === '' ? null : parseNumber(typed[f.key])])) as Record<TargetKey, number | null>;
  const isValid = ({ key, min, max }: Field) => {
    const n = numbers[key];
    return typed[key].trim() === '' || (n !== null && n >= min && n <= max);
  };
  const own = Object.fromEntries(FIELDS.map((f) => [f.key, isValid(f) ? numbers[f.key] : null])) as Record<TargetKey, number | null>;
  const result = targetsForProfile({ ...profile, ...own }, weightKg);

  const isEmpty = FIELDS.every((f) => typed[f.key].trim() === '');
  const canSave = FIELDS.every(isValid) && (isEmpty || result !== null);

  const kcalOf = (m: Macro) => (result ? result[m.nutrient] * m.kcalPerGram : 0);
  const macroKcal = MACROS.reduce((total, m) => total + kcalOf(m), 0);
  const shareOf = (m: Macro) => (macroKcal > 0 ? kcalOf(m) / macroKcal : 0);
  const save = (next: Pick<Profile, TargetKey>) => { void repos.profile.saveProfile({ ...profile, ...next }); onClose(); };

  const kcal = own.customKcal ?? result?.kcal ?? USUAL_KCAL;
  const moveKcal = (to: number) => set('customKcal', String(Math.min(Math.max(to, CALORIES.min), CALORIES.max)));

  const input = (f: Field, className: string) => (
    <input className={className} inputMode="decimal" aria-label={`${labelOf(f)} (${f.unit})`} value={typed[f.key]} maxLength={6}
      placeholder={result ? String(Math.round(result[f.nutrient])) : '–'} aria-invalid={!isValid(f)} aria-describedby={isValid(f) ? undefined : `${f.key}-error`}
      onFocus={(e) => e.target.select()} onChange={(e) => set(f.key, e.target.value)} />
  );
  // Calories can only be worked out from all three macros, a macro only once there are calories.
  const auto = (f: Field) => {
    const isAuto = typed[f.key].trim() === '';
    return result && (f !== CALORIES || MACROS.every((m) => own[m.key] !== null)) && (
      <button type="button" className={`auto-pill ${isAuto ? 'on' : ''}`} aria-label={t(`targets.automatic.${f.nutrient}`)} aria-pressed={isAuto}
        onClick={() => set(f.key, isAuto ? String(Math.round(result[f.nutrient])) : '')}>{t('targets.auto')}</button>
    );
  };
  const error = (f: Field) => !isValid(f) && <p id={`${f.key}-error`} className="danger-text small">{t('targets.between', { min: f.min, max: f.max, unit: f.unit })}</p>;

  let drawn = 0;
  return (
    <Modal title={t('targets.title')} onClose={onClose}>
      <form className="stack" onSubmit={(e) => { e.preventDefault(); if (canSave) save(numbers); }}>
        <div className="target-kcal">
          <button type="button" className="step-btn" aria-label={t('targets.less')} onClick={() => moveKcal(Math.ceil(kcal / KCAL_STEP) * KCAL_STEP - KCAL_STEP)}>−</button>
          <div className="target-ring">
            <svg viewBox="0 0 200 200" aria-hidden="true">
              <circle cx="100" cy="100" r={RING_RADIUS} stroke="var(--track)" />
              {MACROS.map((m) => {
                const length = shareOf(m) * RING_LENGTH;
                const start = drawn;
                drawn += length;
                return length > RING_GAP && (
                  <circle key={m.key} cx="100" cy="100" r={RING_RADIUS} stroke={m.color} transform="rotate(-90 100 100)"
                    strokeDasharray={`${length - RING_GAP} ${RING_LENGTH}`} strokeDashoffset={-start} />
                );
              })}
            </svg>
            <div className="target-center">{input(CALORIES, 'target-number')}<span className="small muted">{t('targets.kcalADay')}</span>{auto(CALORIES)}</div>
          </div>
          <button type="button" className="step-btn" aria-label={t('targets.more')} onClick={() => moveKcal(Math.floor(kcal / KCAL_STEP) * KCAL_STEP + KCAL_STEP)}>+</button>
        </div>
        {error(CALORIES)}

        {MACROS.map((m) => {
          const grams = Math.round(own[m.key] ?? result?.[m.nutrient] ?? 0);
          const max = Math.max(m.sliderMax, grams);
          return (
            <div key={m.key} className="target-macro" style={{ '--color': m.color, '--fill': `${(grams / max) * 100}%` } as CSSProperties}>
              <div className="row">
                <span className="grow"><i className="target-dot" /><b>{labelOf(m)}</b> <span className="small muted">{Math.round(shareOf(m) * 100)}%</span></span>
                {auto(m)}
                <span className="target-grams">{input(m, '')} g</span>
              </div>
              <input type="range" className="target-slider" aria-label={t('targets.slider', { macro: labelOf(m) })} aria-valuetext={`${grams} g`} min={0} max={max} value={grams}
                onChange={(e) => set(m.key, e.target.value)} />
              {error(m)}
            </div>
          );
        })}

        {!isEmpty && !result && FIELDS.every(isValid) && <p className="small muted" role="status">{t('targets.setMore')}</p>}
        {result && Math.abs(macroKcal - result.kcal) > result.kcal * 0.05 && (
          <p className="small muted" role="status">{t('targets.mismatch', { macros: Math.round(macroKcal), target: Math.round(result.kcal) })}</p>
        )}
        <button type="button" className="link target-reset" disabled={FIELDS.every((f) => profile[f.key] === null)} onClick={() => save(NO_TARGETS)}>{t('targets.remove')}</button>
        <RoundActions label={t('common.save')} disabled={!canSave} onClose={onClose} />
      </form>
    </Modal>
  );
};

export const TargetsDialog = ({ onClose }: { onClose: () => void }) => {
  const profile = useStream((c) => c.repos.profile.observeProfile());
  const weights = useStream((c) => c.repos.profile.observeWeights());
  if (!profile || !weights) {
    return <Modal title={t('targets.title')} onClose={onClose}><Loading /></Modal>;
  }
  return <TargetsForm profile={profile} weightKg={weights.at(-1)?.kg ?? null} onClose={onClose} />;
};
