import { useState } from 'react';
import { Trans } from 'react-i18next';
import { Link, useNavigate, useSearchParams } from 'react-router-dom';
import { useContainer, useStream } from '../app/hooks';
import { newTrainingPlan } from '../domain/edit';
import { weekdayOf, type LocalDate, type Recurrence } from '../domain/plan';
import { sessionOn, sessionOnDay, trainingDays, type TrainingPlan } from '../domain/trainingPlan';
import { observeTrainingWeeks, type TrainingWeek, type TrainingWeekDay } from '../domain/useCases';
import { t } from '../i18n';
import { ExerciseBrowser } from './Exercises';
import { dayName, setSummary, shortDayName, today } from './format';
import { Carousel, Empty, Fab, Icons, Loading, Modal, PageHeader, RoundActions, Segmented, Tiles, type FabAction } from './kit';
import { SessionMuscles } from './MuscleMap';
import { PlanRows, TRAINING_TEXTS } from './Plans';
import { AddEntryDialog, ProgressTab } from './Progress';
import { useCreateWithAiAction } from './AiPlan';
import { SessionAction, SessionSheet } from './SessionSheet';
import { useImportFileAction, useOpenLinkAction } from './Transfer';

export const trainingSummary = (plan: TrainingPlan): string => {
  const days = trainingDays(plan);
  if (days.length === 0) return t('plan.noExercises');
  if (plan.recurrence === 'daily') return t('training.exercises', { count: sessionOnDay(plan, 0).length });
  return days.map(shortDayName).join(' · ');
};

/** Exercises a card shows before the rest fold away behind its dots. */
const SHOWN_ROWS = 3;

/** One plan's session on one day of the week. Tapping the card opens it in a sheet; today's has a play button. */
const SessionCard = ({ week, day }: { week: TrainingWeek; day: TrainingWeekDay }) => {
  const [open, setOpen] = useState(false);
  const { plan } = week;
  const exercises = sessionOn(plan, day.date);
  const hidden = exercises.length - SHOWN_ROWS;
  return (
    <section className="card week-card" aria-label={plan.name}>
      <div className="meal-head">
        <Link className="grow meal-name card-link" to={`/workouts?plan=${plan.id}&date=${day.date}`}>{plan.name}</Link>
        <SessionMuscles exercises={exercises} />
      </div>
      {(open ? exercises : exercises.slice(0, SHOWN_ROWS)).map((e) => (
        <div key={e.id} className="exercise-row"><span>{e.name}</span><span className="muted">{setSummary(e.sets)}</span></div>
      ))}
      <div className="week-foot">
        {hidden > 0 && (
          <button className="more-btn" aria-expanded={open} aria-label={open ? t('plan.showFewer') : t('plan.showMore', { hidden })}
            onClick={() => setOpen(!open)}>
            {open ? t('plan.showLess') : '•••'}
          </button>
        )}
        <SessionAction week={week} day={day} />
      </div>
    </section>
  );
};

/**
 * The training days of this week, swiped through and opening on [start], or else on today (or the
 * next day with training), each with one card per active plan that trains that day.
 */
const WeekCarousel = ({ weeks, date, start }: { weeks: readonly TrainingWeek[]; date: LocalDate; start: LocalDate | null }) => {
  const days = [...new Set(weeks.flatMap((w) => w.days.map((d) => d.date)))].sort();
  const next = days.findIndex((d) => d >= date);
  const [slide, setSlide] = useState(() => (start && days.includes(start) ? days.indexOf(start) : null));
  if (days.length === 0) return <Empty><Trans i18nKey="plan.emptyThisWeek" t={t} /></Empty>;
  const index = Math.min(slide ?? (next === -1 ? days.length - 1 : next), days.length - 1);

  return (
    <Carousel label={t('plan.trainingDays')} titles={days.map((d) => `${shortDayName(weekdayOf(d))}\n${Number(d.slice(8))}`)} index={index} onIndex={setSlide}>
      {days.map((d) => (
        <section key={d} className="week-day" aria-label={dayName(weekdayOf(d))}>
          {weeks.flatMap((week) => week.days.filter((x) => x.date === d).map((day) => (
            <SessionCard key={week.plan.id} week={week} day={day} />
          )))}
        </section>
      ))}
    </Carousel>
  );
};

const planPath = (p: TrainingPlan) => `/workouts/plan/${p.id}`;

/** Names a workout and says how it repeats; it opens right away, to add its exercises. */
const NewWorkoutDialog = ({ onClose }: { onClose: () => void }) => {
  const { repos } = useContainer();
  const navigate = useNavigate();
  const [name, setName] = useState(t('plan.defaultName'));
  const [recurrence, setRecurrence] = useState<Recurrence>('daily');
  const create = () => {
    if (!name.trim()) return;
    const plan = newTrainingPlan(name.trim(), recurrence);
    void repos.trainingPlans.save(plan).then(() => navigate(planPath(plan)));
    onClose();
  };
  return (
    <Modal title={t('plan.new')} onClose={onClose}>
      <form className="stack" onSubmit={(e) => { e.preventDefault(); create(); }}>
        <label className="stack"><span className="small muted">{t('plan.name')}</span>
          <input className="field" value={name} maxLength={80} onChange={(e) => setName(e.target.value)} autoFocus /></label>
        <span className="small muted">{t('plan.repeats')}</span>
        <Segmented<Recurrence> label={t('plan.repeats')} value={recurrence} onChange={setRecurrence}
          options={[{ value: 'daily', label: t('plan.daily') }, { value: 'weekly', label: t('plan.weekly') }]} />
        <p className="small muted">{t(recurrence === 'daily' ? 'plan.dailyAbout' : 'plan.weeklyAbout')}</p>
        <RoundActions label={t('plan.create')} disabled={!name.trim()} onClose={onClose} />
      </form>
    </Modal>
  );
};

export const Workouts = () => {
  const [params] = useSearchParams();
  const tab = params.get('tab');
  const date = today();
  const navigate = useNavigate();
  const { repos } = useContainer();
  const plans = useStream((c) => c.repos.trainingPlans.observePlans());
  const weeks = useStream((c) => observeTrainingWeeks(c.repos, date), [date]);
  const [open, setOpen] = useState<'list' | 'add' | 'new' | 'record' | null>(null);
  const close = () => setOpen(null);
  const [importFile, importing] = useImportFileAction();
  const [openLink, openingLink] = useOpenLinkAction();
  const [withAi, writingWithAi] = useCreateWithAiAction();
  // Active ones first, then by name: the list is mostly for switching plans on and off.
  const sorted = [...(plans ?? [])].sort((a, b) => Number(b.isActive) - Number(a.isActive) || a.name.localeCompare(b.name));

  if (tab === 'library') return <><PageHeader back title={t('plan.library')} /><ExerciseBrowser /></>;
  if (tab === 'progress') return <><PageHeader back title={t('plan.progress')} /><ProgressTab /></>;

  const waysToAdd: FabAction[] = [
    { label: t('plan.new'), icon: Icons.workout, onSelect: () => setOpen('new') },
    withAi, importFile, openLink,
  ];
  // The open card lives in the address, so the phone's Back button closes it.
  const openWeek = weeks?.find((w) => w.plan.id === params.get('plan'));
  const openDay = openWeek?.days.find((d) => d.date === params.get('date'));
  return (
    <>
      <h1 className="sr-only">{t('app.workouts')}</h1>
      {weeks === undefined ? (
        <Loading />
      ) : weeks.length === 0 ? (
        <Empty>
          <Trans i18nKey="plan.noneActive" t={t} components={{
            list: <button className="link" onClick={() => setOpen('list')} />, add: <button className="link" onClick={() => setOpen('add')} />,
          }} />
        </Empty>
      ) : (
        <section className="training-week" aria-label={t('plan.thisWeek')}>
          <WeekCarousel weeks={weeks} date={date} start={params.get('date')} />
        </section>
      )}
      <Fab label={t('plan.actions')} actions={[
        { label: t('plan.library'), icon: Icons.library, onSelect: () => navigate('/workouts?tab=library') },
        { label: t('plan.logProgress'), icon: Icons.record, onSelect: () => setOpen('record') },
        { label: t('plan.seeProgress'), icon: Icons.trend, onSelect: () => navigate('/workouts?tab=progress') },
        { label: t('plan.yours'), icon: Icons.clipboard, onSelect: () => setOpen('list') },
        { label: t('plan.createWorkout'), icon: Icons.createWorkout, onSelect: () => setOpen('add') },
      ]} />
      {openWeek && openDay && <SessionSheet week={openWeek} day={openDay} onClose={() => navigate(-1)} />}
      {open === 'new' && <NewWorkoutDialog onClose={close} />}
      {open === 'record' && <AddEntryDialog onClose={close} />}
      {open === 'add' && (
        <Modal title={t('plan.createWorkout')} onClose={close}>
          <Tiles actions={waysToAdd} onPick={close} />
        </Modal>
      )}
      {open === 'list' && (
        <Modal title={t('plan.yours')} onClose={close}>
          {sorted.length === 0
            ? <p className="muted"><Trans i18nKey="plan.none" t={t} components={{ add: <button className="link" onClick={() => setOpen('add')} /> }} /></p>
            : <PlanRows plans={sorted} repo={repos.trainingPlans} texts={TRAINING_TEXTS} summary={(p) => `${t(`plan.${p.recurrence}`)} · ${trainingSummary(p)}`} href={planPath} onOpen={close} />}
        </Modal>
      )}
      {importing}
      {openingLink}
      {writingWithAi}
    </>
  );
};
