import { useState } from 'react';
import { deletePlannedExercise, renamePlan, setPlannedLoad, setPlannedRests, updatePlannedExercise } from '../domain/edit';
import { daysOf } from '../domain/plan';
import { sessionOnDay, type PlannedExercise, type TrainingPlan } from '../domain/trainingPlan';
import { isWorkingSet, restAfterOf, restOf } from '../domain/workout';
import { t } from '../i18n';
import { dayName, describeProgression, formatRest, parseNumber, setSummary } from './format';
import { Modal, RestPicker, restChoices } from './kit';

/** The one value [pick] reads from every exercise, or null when they differ. */
const common = (exercises: readonly PlannedExercise[], pick: (e: PlannedExercise) => number): number | null => {
  const [first, ...others] = exercises.map(pick);
  return first !== undefined && others.every((v) => v === first) ? first : null;
};

/** The load of every working set of the exercise as text: empty for bodyweight, null when the sets differ. */
const loadText = (e: PlannedExercise): string | null => {
  const sets = e.sets.filter(isWorkingSet);
  const [first] = sets;
  if (!first || !sets.every((s) => s.weight === first.weight)) return null;
  return first.weight === null ? '' : String(first.weight);
};

const LoadField = ({ exercise, onChange }: { exercise: PlannedExercise; onChange: (weight: number | null) => void }) => {
  const initial = loadText(exercise);
  const [text, setText] = useState(initial ?? '');
  const accepted = (w: number | null): w is number => w !== null && w >= 0 && w <= 1000;
  const invalid = text.trim() !== '' && !accepted(parseNumber(text));
  return (
    <label className="stack grow"><span className="small muted">{t('plan.loadEverySet')}</span>
      <input className="field" inputMode="decimal" value={text} placeholder={t(initial === null ? 'plan.mixed' : 'training.bodyweight')} aria-invalid={invalid}
        aria-label={t('plan.loadOf', { name: exercise.name })}
        onChange={(e) => {
          setText(e.target.value);
          const w = parseNumber(e.target.value);
          if (e.target.value.trim() === '') onChange(null);
          else if (accepted(w)) onChange(w);
        }} /></label>
  );
};

const RestSelect = ({ label, value, onChange }: { label: string; value: number; onChange: (seconds: number) => void }) => (
  <label className="stack grow"><span className="small muted">{label}</span>
    <select className="field" value={value} onChange={(e) => onChange(Number(e.target.value))}>
      {restChoices(value).map((s) => <option key={s} value={s}>{formatRest(s)}</option>)}
    </select></label>
);

const ExerciseReview = ({ exercise, onChange }: { exercise: PlannedExercise; onChange: (edit: (plan: TrainingPlan) => TrainingPlan) => void }) => {
  const details = (rests: { restSeconds?: number; restAfterSeconds?: number }) =>
    onChange((plan) => updatePlannedExercise(plan, exercise.id, rests));
  return (
    <section className="review-exercise stack" aria-label={exercise.name}>
      <div className="row between">
        <div className="grow">
          <div className="title">{exercise.name}</div>
          <div className="small muted">{setSummary(exercise.sets)}{exercise.progression ? ` · ${describeProgression(exercise.progression)}` : ''}{exercise.supersetWithNext ? ` · ${t('plan.supersetWithNext')}` : ''}</div>
        </div>
        <button type="button" className="link danger-text" aria-label={t('plan.removeNamed', { name: exercise.name })}
          onClick={() => onChange((plan) => deletePlannedExercise(plan, exercise.id))}>{t('plan.remove')}</button>
      </div>
      <div className="row">
        <LoadField exercise={exercise} onChange={(w) => onChange((plan) => setPlannedLoad(plan, exercise.id, w))} />
        <RestSelect label={t('training.restBetweenSets')} value={restOf(exercise)} onChange={(s) => details({ restSeconds: s })} />
        <RestSelect label={t('plan.restAfter')} value={restAfterOf(exercise)} onChange={(s) => details({ restAfterSeconds: s })} />
      </div>
    </section>
  );
};

/**
 * A plan read from a file or an AI's answer, laid out day by day before it is kept: loads and
 * rests can be changed here, for one exercise or for all of them, then [onConfirm] stores the
 * plan as edited. Nothing is stored until then; [onClose] drops it.
 */
export const PlanReview = ({ initial, ignored = [], onConfirm, onClose }: {
  initial: TrainingPlan; ignored?: readonly string[]; onConfirm: (plan: TrainingPlan) => void; onClose: () => void;
}) => {
  const [plan, setPlan] = useState(initial);
  const days = daysOf(plan.recurrence).filter((d) => sessionOnDay(plan, d).length > 0);
  const all = days.flatMap((d) => sessionOnDay(plan, d));

  return (
    <Modal title={t('plan.review')} onClose={onClose}>
      <div className="stack">
        <label className="stack"><span className="small muted">{t('plan.name')}</span>
          <input className="field" value={plan.name} maxLength={80} onChange={(e) => setPlan(renamePlan(plan, e.target.value))} /></label>
        <p className="small muted" style={{ margin: 0 }}>
          {t('plan.reviewSummary', { count: days.length, exercises: all.length })}
        </p>
        {ignored.length > 0 && (
          <div role="status" className="stack small">
            <span>{t('plan.ignored')}</span>
            <ul style={{ margin: 0, paddingLeft: 18 }}>{ignored.map((line, i) => <li key={i}>{line}</li>)}</ul>
          </div>
        )}

        {all.length > 0 && (
          <section className="stack" aria-label={t('plan.allExercises')}>
            <div className="title">{t('plan.allExercises')}</div>
            <RestPicker label={t('plan.restBetweenEverywhere')} value={common(all, restOf)}
              onChange={(s) => setPlan(setPlannedRests(plan, { restSeconds: s }))} />
            <RestPicker label={t('plan.restAfterEverywhere')} value={common(all, restAfterOf)}
              onChange={(s) => setPlan(setPlannedRests(plan, { restAfterSeconds: s }))} />
          </section>
        )}

        {days.map((day) => (
          <section key={day} className="stack" aria-label={dayName(day)}>
            <div className="eyebrow">{dayName(day)}</div>
            {sessionOnDay(plan, day).map((exercise) => (
              <ExerciseReview key={exercise.id} exercise={exercise} onChange={(edit) => setPlan(edit(plan))} />
            ))}
          </section>
        ))}

        <div className="actions">
          <button type="button" className="btn secondary" onClick={onClose}>{t('common.cancel')}</button>
          <button type="button" className="btn" disabled={!plan.name.trim() || all.length === 0}
            onClick={() => onConfirm({ ...plan, name: plan.name.trim() })}>
            {t('plan.import')}
          </button>
        </div>
      </div>
    </Modal>
  );
};
