import { useState, type FormEvent } from 'react';
import { Link } from 'react-router-dom';
import { useContainer } from '../app/hooks';
import { deleteExercise, deleteSet, renameWorkout, updateExercise, updateSet, type ExerciseDetails } from '../domain/edit';
import { addDays, type LocalDate } from '../domain/plan';
import type { ProgressEntry } from '../domain/progress';
import { exerciseSetSchema } from '../domain/schemas';
import { FIRST_DAY, isNewBest, lastTimeOf, resultOfSet, resultsOf, volumeOf, type LastTime } from '../domain/trainingHistory';
import { afterSet, supersetOf } from '../domain/sessionFlow';
import {
  LAST_TIME_DAYS, addSetLikeLast, copyWorkoutTo, logSet, saveWorkoutAsPlan, toggleSetDone,
} from '../domain/useCases';
import {
  actualSecondsOf, deviatesFromPlan, doneSets, doneSetsOf, exerciseToPlan, isExerciseDone, isWorkingSet, kindOf, markedDone, plannedSecondsOf,
  restAfterOf, restOf, stopwatchOf, totalSetsOf, type Exercise, type ExerciseSet, type Workout,
} from '../domain/workout';
import { t } from '../i18n';
import { useScreenOn, useSound } from './alerts';
import { formatKg, formatRest, formatVolume, formatWeight, parseNumber, relativeDay, setSummary, setWork, today } from './format';
import { useAsync, useToast } from './hooks';
import { ActionMenu, ConfirmDialog, Icons, Modal, RoundActions, ProgressBar, PromptDialog, RestPicker, SwipeToComplete } from './kit';
import { NewBestPrompt } from './Progress';
import { RirPicker, SetKindPicker } from './SetFields';
import { BETWEEN_EXERCISES, RestTimer, SessionClock, restFor, useRest } from './Timers';
import { ShareButton } from './Transfer';

export const DateDialog = ({ title, initial, confirmLabel, onSubmit, onClose }: {
  title: string; initial: LocalDate; confirmLabel: string; onSubmit: (date: LocalDate) => void; onClose: () => void;
}) => {
  const [date, setDate] = useState(initial);
  return (
    <Modal title={title} onClose={onClose}>
      <input type="date" className="field" value={date} aria-label={t('training.date')} onChange={(e) => setDate(e.target.value)} />
      <div className="actions">
        <button className="btn secondary" onClick={onClose}>{t('common.cancel')}</button>
        <button className="btn" disabled={!date} onClick={() => { onSubmit(date); onClose(); }}>{confirmLabel}</button>
      </div>
    </Modal>
  );
};

const numberText = (n: number | null) => (n === null ? '' : String(n));

const SetDialog = ({ number, set, onSave, onDelete, onClose }: {
  number: number; set: ExerciseSet; onSave: (set: ExerciseSet) => void; onDelete: () => void; onClose: () => void;
}) => {
  const [plannedReps, setPlannedReps] = useState(numberText(set.plannedReps));
  const [plannedWeight, setPlannedWeight] = useState(numberText(set.plannedWeight));
  const [actualReps, setActualReps] = useState(numberText(set.actualReps));
  const [actualWeight, setActualWeight] = useState(numberText(set.actualWeight));
  const [plannedSeconds, setPlannedSeconds] = useState(numberText(plannedSecondsOf(set)));
  const [actualSeconds, setActualSeconds] = useState(numberText(actualSecondsOf(set)));
  const [note, setNote] = useState(set.note ?? '');
  const [done, setDone] = useState(set.done);
  const [kind, setKind] = useState(kindOf(set));
  const [rir, setRir] = useState(set.rir ?? null);

  const reps = parseNumber(plannedReps);
  const optionalInt = (text: string) => { const n = parseNumber(text); return n === null ? null : Math.round(n); };
  /** Seconds may be left empty (an untimed set); typed, they must be a positive count. */
  const secondsOk = (text: string) => text.trim() === '' || (optionalInt(text) ?? 0) > 0;
  const edited: ExerciseSet = {
    ...set, done, kind, rir, note: note.trim(),
    plannedReps: reps ?? 0, plannedWeight: parseNumber(plannedWeight), plannedSeconds: optionalInt(plannedSeconds),
    actualReps: optionalInt(actualReps), actualWeight: parseNumber(actualWeight), actualSeconds: optionalInt(actualSeconds),
  };
  const valid = secondsOk(plannedSeconds) && secondsOk(actualSeconds) && exerciseSetSchema.safeParse(edited).success;
  const submit = (e: FormEvent) => {
    e.preventDefault();
    if (!valid) return;
    onSave(edited);
    onClose();
  };
  const field = (label: string, value: string, set: (v: string) => void) => (
    <label className="stack grow"><span className="small muted">{label}</span>
      <input className="field" inputMode="decimal" value={value} onChange={(e) => set(e.target.value)} /></label>
  );
  return (
    <Modal title={t('training.setNumber', { number })} onClose={onClose}>
      <form className="stack" onSubmit={submit}>
        <SetKindPicker value={kind} onChange={setKind} />
        <p className="small muted">{t('training.planned')}</p>
        <div className="row">{field(t('metric.reps'), plannedReps, setPlannedReps)}{field(t('training.seconds'), plannedSeconds, setPlannedSeconds)}{field('kg', plannedWeight, setPlannedWeight)}</div>
        <p className="small muted">{t('training.actuallyDone')}</p>
        <div className="row">{field(t('metric.reps'), actualReps, setActualReps)}{field(t('training.seconds'), actualSeconds, setActualSeconds)}{field('kg', actualWeight, setActualWeight)}</div>
        <RirPicker value={rir} onChange={setRir} />
        <p className="small muted">{t('training.secondsAbout')}</p>
        <label className="stack"><span className="small muted">{t('training.note')}</span>
          <textarea className="field" rows={2} maxLength={500} value={note} placeholder={t('training.noteExample')}
            onChange={(e) => setNote(e.target.value)} /></label>
        <label className="row"><input type="checkbox" checked={done} onChange={(e) => setDone(e.target.checked)} /> {t('training.completed')}</label>
        <RoundActions label={t('common.save')} disabled={!valid} onDelete={() => { onDelete(); onClose(); }} deleteLabel={t('training.deleteSet')} onClose={onClose} />
      </form>
    </Modal>
  );
};

/** Edits an exercise of a workout under way; its sets are edited one by one. */
const ExerciseDialog = ({ exercise, onSave, onClose }: {
  exercise: Exercise; onSave: (details: ExerciseDetails) => void; onClose: () => void;
}) => {
  const [superset, setSuperset] = useState(exercise.supersetWithNext ?? false);
  const [name, setName] = useState(exercise.name);
  const [notes, setNotes] = useState(exercise.notes);
  const [rest, setRest] = useState(restOf(exercise));
  const [restAfter, setRestAfter] = useState(restAfterOf(exercise));
  return (
    <Modal title={t('training.editExercise')} onClose={onClose}>
      <form className="stack" onSubmit={(e) => {
        e.preventDefault();
        if (!name.trim()) return;
        onSave({ name: name.trim(), notes: notes.trim(), restSeconds: rest, restAfterSeconds: restAfter, supersetWithNext: superset });
        onClose();
      }}>
        <label className="stack"><span className="small muted">{t('training.exercise')}</span>
          <input className="field" value={name} maxLength={120} onChange={(e) => setName(e.target.value)} /></label>
        <label className="stack"><span className="small muted">{t('training.notes')}</span>
          <input className="field" value={notes} maxLength={2000} onChange={(e) => setNotes(e.target.value)} /></label>
        <RestPicker label={t('training.restBetweenSets')} value={rest} onChange={setRest} />
        <RestPicker label={t('training.restAfterExercise')} value={restAfter} onChange={setRestAfter} />
        <label className="row"><input type="checkbox" checked={superset} onChange={(e) => setSuperset(e.target.checked)} /> {t('training.supersetWithNext')}</label>
        <RoundActions label={t('common.save')} disabled={!name.trim()} onClose={onClose} />
      </form>
    </Modal>
  );
};

/** "1m 30s between sets · 2m after", leaving out the rests that are off. */
export const restLine = (e: { readonly restSeconds?: number | null; readonly restAfterSeconds?: number | null }): string =>
  [restOf(e) > 0 ? t('training.betweenSets', { rest: formatRest(restOf(e)) }) : '', restAfterOf(e) > 0 ? t('training.after', { rest: formatRest(restAfterOf(e)) }) : '']
    .filter(Boolean).join(' · ');

/**
 * One set: its number, what to do spelled out ("5 reps · 100 kg"), and its note (or room for one)
 * on the right. A tap opens the set to edit it; it is ticked off by swiping it away. The toggle is
 * still there for screen readers and keyboards, only out of sight.
 */
const SetRow = ({ set, number, onToggle, onEdit }: { set: ExerciseSet; number: number; onToggle: () => void; onEdit: () => void }) => (
  <div className={`set-row ${set.done ? 'done' : ''}`}>
    <button className="set-main" onClick={onEdit}>
      <span className="set-label">{kindOf(set) === 'warmup' ? t('training.warmUp') : kindOf(set) === 'drop' ? t('training.drop') : t('training.setNumber', { number })}</span>{' '}
      <span className="set-vals">
        <span className="set-val">
          {plannedSecondsOf(set) === null ? <><b>{set.plannedReps}</b> {t('training.repsUnit')}</> : <b>{setWork({ reps: set.plannedReps, seconds: plannedSecondsOf(set) })}</b>}
        </span>{' '}
        <span className="set-val">{set.plannedWeight === null ? t('training.bodyweight') : <><b>{formatWeight(set.plannedWeight)}</b> kg</>}</span>
        {deviatesFromPlan(set) && (
          <span className="chip carbs">
            {t('training.did', {
              work: setWork({ reps: set.actualReps ?? set.plannedReps, seconds: actualSecondsOf(set) ?? plannedSecondsOf(set) })
                + (set.actualWeight !== null ? ` × ${formatKg(set.actualWeight)}` : ''),
            })}
          </span>
        )}
        {set.done && set.rir != null && <span className="chip">{t('training.rirLeft', { rir: set.rir })}</span>}
      </span>{' '}
      <span className={`set-note ${set.note ? '' : 'blank'}`}>{set.note || t('training.addNote')}</span>
    </button>
    <button className="sr-only" aria-label={t(set.done ? 'training.setDone' : 'training.setNotDone', { number })} aria-pressed={set.done} onClick={onToggle} />
  </div>
);

/** How the first working set goes beyond last time: "+2.5 kg", "+1 rep"; empty when it does not. */
const stepUp = (exercise: Exercise, last: LastTime): string => {
  const [now, before] = [exercise.sets.find(isWorkingSet), last.sets[0]];
  if (!now || !before || plannedSecondsOf(now) !== before.seconds) return '';
  const kg = (now.plannedWeight ?? 0) - (before.weight ?? 0);
  const reps = now.plannedReps - before.reps;
  return kg > 0 ? `+${formatKg(kg)}` : kg === 0 && reps > 0 ? `+${t('format.reps', { count: reps })}` : '';
};

/** What to do next: the exercise after the one just finished, with its rest, or with 0 seconds the other half of a superset. */
interface Offer {
  readonly done: string;
  readonly next: string;
  readonly seconds: number;
}

type Dialog =
  | { kind: 'rename' } | { kind: 'delete' } | { kind: 'saveAsPlan' } | { kind: 'copy' } | { kind: 'completed' }
  | { kind: 'editExercise'; exercise: Exercise } | { kind: 'deleteExercise'; exercise: Exercise }
  | { kind: 'editSet'; exercise: Exercise; set: ExerciseSet; number: number };

/**
 * A workout being done. On top, the stopwatch and, after an exercise, the rest before the next;
 * then a card gathering the exercises already done; then what is left, each exercise swiped away
 * (or ticked set by set) once finished. The page around it shows its name.
 */
export const WorkoutCard = ({ workout }: { workout: Workout }) => {
  const { repos } = useContainer();
  const toast = useToast();
  const [dialog, setDialog] = useState<Dialog | null>(null);
  const close = () => setDialog(null);
  const save = (w: Workout) => void repos.workouts.save(w);
  const [newBest, setNewBest] = useState<ProgressEntry | null>(null);
  const [rest, setRest] = useRest(workout.id);
  useSound();
  useScreenOn(rest !== null || stopwatchOf(workout).runningSince !== null);
  const [offer, setOffer] = useState<Offer | null>(null);
  const [shownDone, setShownDone] = useState<ReadonlySet<string>>(new Set());
  const toggleShownDone = (id: string) =>
    setShownDone((s) => { const next = new Set(s); if (next.has(id)) next.delete(id); else next.add(id); return next; });
  const done = workout.exercises.filter(isExerciseDone);
  const left = workout.exercises.filter((e) => !isExerciseDone(e));

  const history = useAsync(
    () => repos.workouts.getWorkoutsBetween(addDays(workout.date, -LAST_TIME_DAYS), addDays(workout.date, -1)), [repos, workout.date]);
  const past = history.state === 'ready' ? history.value : [];
  const volume = volumeOf(workout);

  /** After a set is done: celebrate it if it beats everything logged or lifted before for its exercise. */
  const checkForBest = async (exercise: Exercise, set: ExerciseSet) => {
    const candidate = resultOfSet(workout.date, exercise, set);
    if (!candidate) return;
    const sameExercise = (e: ProgressEntry) => e.exerciseKey === candidate.exerciseKey;
    const [logged, workouts] = await Promise.all([
      repos.progress.getFor(candidate.exerciseKey), repos.workouts.getWorkoutsBetween(FIRST_DAY, workout.date),
    ]);
    const earlier = resultsOf(workouts.filter((w) => w.id !== workout.id)).filter(sameExercise);
    const others = workout.exercises.flatMap((e) => e.sets.flatMap((s) => (s.done && s.id !== set.id ? resultOfSet(workout.date, e, s) ?? [] : [])));
    if (isNewBest(candidate, [...logged, ...earlier], others.filter(sameExercise))) setNewBest(candidate);
  };

  const toggle = async (exercise: Exercise, set: ExerciseSet) => {
    await toggleSetDone(repos, workout.id, set);
    if (set.done) {
      if (rest?.at === set.id) setRest(null);
      return;
    }
    void checkForBest(exercise, markedDone(set));
    const ticked = updateSet(workout, markedDone(set));
    const then = afterSet(ticked, set.id);
    if (then?.kind === 'rest') {
      setOffer(null);
      // A finished exercise leaves the list, so its rest shows on top.
      const at = exercise.sets.every((s) => s.done || s.id === set.id) ? BETWEEN_EXERCISES : set.id;
      if (then.seconds > 0) setRest(restFor(at, then.seconds));
    } else if (then) {
      if (rest && (then.kind === 'go_on' || rest.at !== BETWEEN_EXERCISES)) setRest(null);
      const next = then.next?.id === exercise.id ? null : then.next;
      const seconds = then.kind === 'finished' ? then.seconds : 0;
      setOffer(next && (then.kind === 'go_on' || seconds > 0) ? { done: exercise.name, next: next.name, seconds } : null);
    }
  };

  const setRow = (exercise: Exercise, set: ExerciseSet, index: number) => (
    <SetRow set={set} number={index + 1} onToggle={() => void toggle(exercise, set)}
      onEdit={() => setDialog({ kind: 'editSet', exercise, set, number: index + 1 })} />
  );
  /** A set to swipe: away to tick it off, or, once done, back to undo it. */
  const swipeable = (exercise: Exercise, set: ExerciseSet, index: number) => (
    <SwipeToComplete key={set.id} label={t('training.setOf', { number: index + 1, name: exercise.name })} undo={set.done}
      onComplete={() => void toggle(exercise, set)}>
      {setRow(exercise, set, index)}
    </SwipeToComplete>
  );
  const setRows = (exercise: Exercise) => exercise.sets.map((set, index) => swipeable(exercise, set, index));

  /**
   * The sets still to do, each swiped away (or ticked) once done; done ones step aside, shown
   * again on request. The rest after a set sits where that set was, above the next one.
   */
  const openSets = (exercise: Exercise) => {
    const rested = rest === null ? undefined : exercise.sets.find((s) => s.id === rest.at);
    const done = exercise.sets.filter((s) => s.done).length;
    const showing = shownDone.has(exercise.id);
    return (
      <>
        {done > 0 && (
          <button className="done-sets-toggle" aria-expanded={showing} onClick={() => toggleShownDone(exercise.id)}>
            {Icons.check}{t(showing ? 'training.hideDone' : 'training.showDone', { count: done })}
          </button>
        )}
        {rest && rested && <RestTimer key={rest.at} rest={rest} label={t('training.resting')} onChange={setRest} />}
        {rested && isWorkingSet(rested) && <RirPicker value={rested.rir ?? null} onChange={(rir) => void logSet(repos, workout.id, { ...rested, rir })} />}
        {exercise.sets.map((set, index) => (set.done && !showing ? null : swipeable(exercise, set, index)))}
      </>
    );
  };

  return (
    <section className="card workout" aria-label={workout.title}>
      <div className="row between">
        <div className="grow">
          <div className="small muted">{t('training.setsDone', { done: doneSetsOf(workout), total: totalSetsOf(workout) })}{volume > 0 && <span> · {t('training.lifted', { volume: formatVolume(volume) })}</span>}</div>
        </div>        <ShareButton kind="workout" data={workout} title={workout.title} />
        <ActionMenu actions={[
          { label: t('training.rename'), onSelect: () => setDialog({ kind: 'rename' }) },
          { label: t('training.saveAsPlan'), onSelect: () => setDialog({ kind: 'saveAsPlan' }) },
          { label: t('training.copy'), onSelect: () => setDialog({ kind: 'copy' }) },
          { label: t('common.delete'), danger: true, onSelect: () => setDialog({ kind: 'delete' }) },
        ]} />
      </div>
      <ProgressBar value={doneSetsOf(workout)} max={totalSetsOf(workout)} label={t('training.progressOf', { name: workout.title })} />

      <div className="timer-zone">
        <SessionClock workout={workout} />
        {rest?.at === BETWEEN_EXERCISES ? (
          <RestTimer key={rest.at} rest={rest} label={t('training.restBeforeNext')} onChange={setRest} />
        ) : offer && (
          <div className="rest-offer" role="status">
            <div className="grow">
              <div className="rest-label">{offer.seconds > 0 ? t('training.exerciseDone', { name: offer.done }) : t('training.supersetNoRest')}</div>
              <div className="rest-next">{t('training.next', { name: offer.next })}</div>
            </div>
            {offer.seconds > 0 && <button className="btn small" onClick={() => { setRest(restFor(BETWEEN_EXERCISES, offer.seconds)); setOffer(null); }}>
              {t('training.startRest', { time: formatRest(offer.seconds) })}
            </button>}
            <button className="icon-btn small-icon" aria-label={t(offer.seconds > 0 ? 'training.noRest' : 'common.close')} onClick={() => setOffer(null)}>×</button>
          </div>
        )}
      </div>

      {done.length > 0 && (
        <button className="done-card" aria-haspopup="dialog" onClick={() => setDialog({ kind: 'completed' })}>
          <span className="set-check on" aria-hidden="true"><span className="set-box">{Icons.check}</span></span>
          <span className="grow">
            <span className="title">{t('training.completedExercises')}</span>
            <span className="small muted">{done.map((e) => e.name).join(' · ')}</span>
          </span>
          <span className="done-count">{done.length}/{workout.exercises.length}</span>
          <span className="done-chevron" aria-hidden="true">{Icons.chevron}</span>
        </button>
      )}

      {left.length === 0 && workout.exercises.length > 0 && <p className="all-done">{t('training.allDone')}</p>}
      {left.map((exercise) => {
        const lastTime = lastTimeOf(past, exercise, workout.date);
        const superset = supersetOf(workout.exercises, workout.exercises.indexOf(exercise));
        return (
        <div key={exercise.id} className={`exercise-block ${superset.length > 1 ? 'superset' : ''}`} role="group" aria-label={exercise.name}>
          <div className="row between">
            <div className="grow">
              {superset.length > 1 && <div className="eyebrow">{t('training.supersetWith', { names: superset.filter((e) => e.id !== exercise.id).map((e) => e.name).join(', ') })}</div>}
              {exercise.catalogId
                ? <Link className="title" to={`/exercises/${encodeURIComponent(exercise.catalogId)}`}>{exercise.name}</Link>
                : <span className="title">{exercise.name}</span>}
              <div className="small muted">
                {t('training.setsOf', { done: doneSets(exercise), total: exercise.sets.length })} · {setSummary(exerciseToPlan(exercise).sets)}
              </div>
              {restLine(exercise) && <div className="exercise-rest">{t('training.rest', { rests: restLine(exercise) })}</div>}
              {lastTime && <div className="last-time">{Icons.record}<span>{relativeDay(lastTime.date)}: {setSummary(lastTime.sets)}</span>{stepUp(exercise, lastTime) && <span className="badge">{stepUp(exercise, lastTime)}</span>}</div>}
              {exercise.notes && <div className="exercise-notes">{exercise.notes}</div>}
            </div>
            <ActionMenu label={t('training.optionsOf', { name: exercise.name })} actions={[
              { label: t('training.addSet'), onSelect: () => void addSetLikeLast(repos, workout.id, exercise.id) },
              { label: t('common.edit'), onSelect: () => setDialog({ kind: 'editExercise', exercise }) },
              { label: t('common.delete'), danger: true, onSelect: () => setDialog({ kind: 'deleteExercise', exercise }) },
            ]} />
          </div>
          {exercise.sets.length === 0 && <p className="small muted">{t('training.noSets')}</p>}
          {openSets(exercise)}
        </div>
        );
      })}
      {left.length > 0 && <p className="swipe-hint">{t('training.swipeHint')}</p>}

      {newBest && <NewBestPrompt entry={newBest} onClose={() => setNewBest(null)} />}

      {dialog?.kind === 'completed' && (
        <Modal title={t('training.completedExercises')} onClose={close}>
          {done.length === 0 ? <p className="muted">{t('training.noneCompleted')}</p> : done.map((exercise) => (
            <section key={exercise.id} className="completed-exercise" aria-label={exercise.name}>
              <div className="title">{exercise.name}</div>
              <div className="small muted">{setSummary(exerciseToPlan(exercise).sets)}</div>
              {setRows(exercise)}
            </section>
          ))}
          <p className="small muted">{t('training.untickHint')}</p>
        </Modal>
      )}
      {dialog?.kind === 'rename' && (
        <PromptDialog title={t('training.renameWorkout')} label={t('plan.name')} initial={workout.title} onClose={close} onSubmit={(title) => save(renameWorkout(workout, title))} />
      )}
      {dialog?.kind === 'delete' && (
        <ConfirmDialog title={t('training.deleteWorkout')} message={t('training.deleteWorkoutAbout', { name: workout.title })} onClose={close}
          onConfirm={() => void repos.workouts.delete(workout.id)} />
      )}
      {dialog?.kind === 'saveAsPlan' && (
        <PromptDialog title={t('training.saveAsPlan')} label={t('plan.name')} initial={workout.title} confirmLabel={t('common.save')} onClose={close}
          onSubmit={(name) => void saveWorkoutAsPlan(repos, workout.id, name).then(() => toast(t('training.savedAsPlan', { name })))} />
      )}
      {dialog?.kind === 'copy' && (
        <DateDialog title={t('training.copy')} initial={today()} confirmLabel={t('training.copyConfirm')} onClose={close}
          onSubmit={(date) => void copyWorkoutTo(repos, workout.id, date).then(() => toast(t('training.copied', { day: relativeDay(date) })))} />
      )}
      {dialog?.kind === 'editExercise' && (
        <ExerciseDialog exercise={dialog.exercise} onClose={close} onSave={(details) => save(updateExercise(workout, dialog.exercise.id, details))} />
      )}
      {dialog?.kind === 'deleteExercise' && (
        <ConfirmDialog title={t('training.deleteExercise')} message={t('training.deleteExerciseAbout', { name: dialog.exercise.name })} onClose={close}
          onConfirm={() => save(deleteExercise(workout, dialog.exercise.id))} />
      )}
      {dialog?.kind === 'editSet' && (
        <SetDialog number={dialog.number} set={dialog.set} onClose={close}
          onSave={(s) => void logSet(repos, workout.id, s).then(() => (s.done ? checkForBest(dialog.exercise, s) : undefined))}
          onDelete={() => save(deleteSet(workout, dialog.set.id))} />
      )}
    </section>
  );
};
