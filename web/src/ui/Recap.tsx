import { useEffect, useMemo, useState, type ReactNode } from 'react';
import { Link } from 'react-router-dom';
import { useStream } from '../app/hooks';
import { isMet, recapOf, type Recap } from '../domain/game';
import { addDays, mondayOnOrBefore, type LocalDate } from '../domain/plan';
import { combine } from '../domain/stream';
import { doneSetsOf } from '../domain/workout';
import { language, t } from '../i18n';
import { describeEntry, formatKcal, formatVolume, muscleLabel, today } from './format';
import { Carousel, Loading, PageHeader } from './kit';
import { ChallengeWidget, LevelBar, MedalTile, challengeText, useHistory } from './Medals';
import { useMuscleLookup } from './MuscleMap';

/** Things to compare the weight lifted with, in kg, heaviest first. */
const COMPARISONS = [
  [30_000, 'whale'], [12_000, 'bus'], [8_000, 'trex'], [4_000, 'elephant'], [1_300, 'car'], [450, 'piano'], [100, 'panda'],
] as const;

const SEEN_KEY = 'fit-os.recap-seen';
const lastMonday = (date: LocalDate): LocalDate => addDays(mondayOnOrBefore(date), -7);

const wasSeen = (monday: LocalDate): boolean => {
  try {
    return localStorage.getItem(SEEN_KEY) === monday;
  } catch {
    return false;
  }
};

const weekText = (monday: LocalDate): string => {
  const day = (date: LocalDate) => new Date(`${date}T12:00:00`).toLocaleDateString(language(), { day: 'numeric', month: 'short' });
  return `${day(monday)} – ${day(addDays(monday, 6))}`;
};

/** On Today, from Monday until it is opened: the way into the recap of last week, if there is anything to tell. */
export const RecapCard = () => {
  const monday = lastMonday(today());
  const [seen] = useState(() => wasSeen(monday));
  const any = useStream((c) => combine(
    [c.repos.workouts.observeWorkoutsBetween(monday, addDays(monday, 6)), c.repos.foodLog.observeDays(monday, addDays(monday, 6))],
    (workouts, food) => workouts.some((w) => doneSetsOf(w) > 0) || food.some((d) => d.entries.length > 0),
  ), [monday]);
  if (seen || !any) return null;
  return (
    <Link className="card recap-card" to="/recap">
      <span className="recap-emoji" aria-hidden="true">🎬</span>
      <span className="grow"><span className="title">{t('recap.ready')}</span><br /><span className="small">{weekText(monday)}</span></span>
      <span aria-hidden="true">›</span>
    </Link>
  );
};

const Slide = ({ emoji, big, children }: { emoji: string; big: string; children?: ReactNode }) => (
  <section className="card recap-slide">
    <span className="recap-emoji" aria-hidden="true">{emoji}</span>
    <strong className="recap-big">{big}</strong>
    {children}
  </section>
);

const slidesOf = (r: Recap) => {
  const like = COMPARISONS.find(([kg]) => r.kg >= kg)?.[1];
  return [
    { title: t('recap.training'), slide: (
      <Slide key="training" emoji="🏋️" big={t('recap.trainedDays', { count: r.trainedDays })}>
        {r.minutes > 0 && <p>{t('recap.minutes', { count: r.minutes })}</p>}
        {r.topMuscle && <p>{t('recap.topMuscle', { muscle: muscleLabel(r.topMuscle) })}</p>}
      </Slide>
    ) },
    ...(r.kg > 0 ? [{ title: t('recap.lifted'), slide: (
      <Slide key="lifted" emoji="🐘" big={formatVolume(r.kg)}>{like && <p>{t(`recap.like.${like}`)}</p>}</Slide>
    ) }] : []),
    ...(r.records.length > 0 ? [{ title: t('recap.records'), slide: (
      <Slide key="records" emoji="🔥" big={t('recap.recordsBroken', { count: r.records.length })}>
        <ul className="widget-list">{r.records.slice(-5).reverse().map((e) => <li key={e.id}><span>{e.exerciseName}</span><b>{describeEntry(e)}</b></li>)}</ul>
      </Slide>
    ) }] : []),
    ...(r.food ? [{ title: t('recap.food'), slide: (
      <Slide key="food" emoji="🍝" big={t('recap.foodDays', { count: r.food.days })}>
        <p>{t('recap.averageDay', { kcal: formatKcal(r.food.kcal), protein: Math.round(r.food.protein) })}</p>
      </Slide>
    ) }] : []),
    { title: t('recap.result'), slide: (
      <Slide key="result" emoji={r.levelUp ? '🚀' : '⭐'} big={t('recap.points', { points: r.points })}>
        {r.levelUp && <p>{t('recap.levelUp')}</p>}
        <p>{t(isMet(r.challenge) ? 'recap.challengeMet' : 'recap.challengeMissed', { challenge: challengeText(r.challenge) })}</p>
        {r.medals.length > 0 && <ul className="medals earned">{r.medals.map((m) => <MedalTile key={m.id} medal={m} />)}</ul>}
      </Slide>
    ) },
  ];
};

/** Last week, a card at a time, and the challenge of this one. */
export const RecapScreen = () => {
  const monday = lastMonday(today());
  const history = useHistory();
  const library = useMuscleLookup();
  const [index, setIndex] = useState(0);
  const recap = useMemo(() => (history && library ? recapOf(history, monday, library) : undefined), [history, library, monday]);
  useEffect(() => {
    try {
      localStorage.setItem(SEEN_KEY, monday);
    } catch {
      // not remembered, so Today offers it again
    }
  }, [monday]);
  const slides = recap && !recap.isEmpty ? slidesOf(recap) : [];
  return (
    <>
      <PageHeader back title={t('recap.title')} subtitle={weekText(monday)} />
      {!recap ? <Loading /> : recap.isEmpty ? <Slide emoji="🌱" big={t('recap.freshStart')}><p>{t('recap.freshStartAbout')}</p></Slide> : (
        <Carousel label={t('recap.title')} titles={slides.map((s) => s.title)} index={index} onIndex={setIndex}>{slides.map((s) => s.slide)}</Carousel>
      )}
      <ChallengeWidget />
    </>
  );
};
