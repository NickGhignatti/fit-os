import { useEffect, useMemo, useState } from 'react';
import { Link } from 'react-router-dom';
import { useStream } from '../app/hooks';
import { gameOn, isMet, newMedals, ranksOf, type Challenge, type Game, type Level } from '../domain/game';
import { medalsOf, rankOf, type History, type Medal, type MedalId } from '../domain/medals';
import { combine } from '../domain/stream';
import { FIRST_DAY } from '../domain/trainingHistory';
import { t } from '../i18n';
import { formatKg, formatSeconds, formatVolume, muscleLabel, today } from './format';
import { Loading, Modal, PageHeader } from './kit';
import { useMuscleLookup } from './MuscleMap';
import { WidgetCard } from './Widgets';

/** Everything medals and points are worked out from; undefined while loading. */
export const useHistory = (): History | undefined => {
  const date = today();
  return useStream((c) => combine(
    [c.repos.progress.observeAll(), c.repos.workouts.observeWorkoutsBetween(FIRST_DAY, date), c.repos.foodLog.observeDays(FIRST_DAY, date)],
    (progress, workouts, food): History => ({ progress: progress.filter((e) => e.date <= date), workouts, food }),
  ), [date]);
};

const useGame = (): Game | undefined => {
  const history = useHistory();
  const library = useMuscleLookup();
  const date = today();
  return useMemo(() => (history && library ? gameOn(history, date, library) : undefined), [history, library, date]);
};

const EMOJI: Readonly<Record<MedalId, string>> = {
  gymBro: '💪', backbone: '🏛️', crane: '🏗️', raptor: '🦅', zeroGravity: '🚀', monkey: '🐒', piston: '⚙️', statue: '🗿',
  metronome: '⏱️', veteran: '🎖️', heavyweight: '🐘', logbook: '📓', myth: '👑',
};

const resultText = ({ unit, value }: NonNullable<Medal['result']>): string => {
  switch (unit) {
    case 'weight': return formatKg(value);
    case 'volume': return formatVolume(value);
    case 'length': return `${Math.round(value)} cm`;
    case 'hold': return formatSeconds(value);
    case 'reps': return t('format.reps', { count: value });
    case 'weeks': return t('medals.weeks', { count: value });
    case 'workouts': return t('medals.workouts', { count: value });
    case 'days': return t('medals.days', { count: value });
  }
};

/** A medal: its name always, but its picture and what earned it only once earned. How to earn it is never said. */
export const MedalTile = ({ medal }: { medal: Medal }) => (
  <li className={`medal ${medal.tier ?? 'locked'}`}>
    <span className="medal-disc" aria-hidden="true">{medal.tier ? EMOJI[medal.id] : '?'}</span>
    <span className="title">{t(`medals.name.${medal.id}`)}</span>
    <span className="small muted">{medal.tier ? t(`medals.tier.${medal.tier}`) : t('medals.locked')}</span>
    {medal.result && <span className="small muted">{resultText(medal.result)}</span>}
  </li>
);

export const LevelBar = ({ level, points }: { level: Level; points: number }) => (
  <div>
    <div className="hero-title">{t(`game.title.${level.title}`)}</div>
    <div className="small muted">{t('game.level', { level: level.number })} · {t('game.pointsOf', { points, next: level.next })}</div>
    <div className="session-bar" role="progressbar" aria-label={t('game.toNext')} aria-valuemin={level.from} aria-valuemax={level.next} aria-valuenow={points}>
      <span style={{ width: `${((points - level.from) / (level.next - level.from)) * 100}%` }} />
    </div>
  </div>
);

export const challengeText = (c: Challenge): string => {
  switch (c.kind) {
    case 'days': return t('game.challenge.days', { count: c.goal });
    case 'food': return t('game.challenge.food', { count: c.goal });
    case 'record': return t('game.challenge.record');
    case 'muscle': return t('game.challenge.muscle', { count: c.goal, muscle: muscleLabel(c.muscle) });
  }
};

const ChallengeProgress = ({ challenge }: { challenge: Challenge }) => (
  <div>
    <div className="title">{challengeText(challenge)}</div>
    <div className="small muted">{isMet(challenge) ? t('game.met') : t('game.progress', { done: challenge.done, goal: challenge.goal })}</div>
    <div className="session-bar"><span style={{ width: `${Math.min(challenge.done / challenge.goal, 1) * 100}%` }} /></div>
  </div>
);

export const ChallengeWidget = () => {
  const game = useGame();
  return <WidgetCard title={t('game.challengeTitle')}>{game && <ChallengeProgress challenge={game.challenge} />}</WidgetCard>;
};

/** On Profile: the level, and the way to the medals. */
export const LevelCard = () => {
  const game = useGame();
  if (!game) return null;
  return (
    <Link className="card level-card" to="/medals" aria-label={t('medals.open')}>
      <LevelBar level={game.level} points={game.points} />
      <span className="small">{t('medals.count', { earned: game.medals.filter((m) => m.tier).length, total: game.medals.length })} ›</span>
    </Link>
  );
};

export const MedalsScreen = () => {
  const game = useGame();
  return (
    <>
      <PageHeader back title={t('medals.title')} />
      {!game ? <Loading /> : (
        <>
          <section className="card"><LevelBar level={game.level} points={game.points} /></section>
          <h2>{t('game.challengeTitle')}</h2>
          <section className="card"><ChallengeProgress challenge={game.challenge} /></section>
          <p><Link to="/recap">{t('recap.last')}</Link></p>
          <h2>{t('medals.title')}</h2>
          <p className="small muted">{t('medals.secret')}</p>
          <ul className="medals">{game.medals.map((m) => <MedalTile key={m.id} medal={m} />)}</ul>
        </>
      )}
    </>
  );
};

const SEEN_KEY = 'fit-os.medals-seen';

const readSeen = (): Map<string, number> | null => {
  try {
    const stored = localStorage.getItem(SEEN_KEY);
    return stored === null ? null : new Map(Object.entries(JSON.parse(stored) as Record<string, number>));
  } catch {
    return null;
  }
};
const writeSeen = (ranks: ReadonlyMap<string, number>): boolean => {
  try {
    localStorage.setItem(SEEN_KEY, JSON.stringify(Object.fromEntries(ranks)));
    return true;
  } catch {
    return false;
  }
};

/**
 * Celebrates a medal the moment it is earned, whatever the screen. Medals earned before this device
 * first looked are not news, and one lost and earned again (a set ticked twice) is not either.
 */
export const MedalWatch = () => {
  const history = useHistory();
  const [earned, setEarned] = useState<readonly Medal[]>([]);
  useEffect(() => {
    if (!history) return;
    const medals = medalsOf(history);
    const seen = readSeen();
    const news = seen ? newMedals(seen, medals) : [];
    if (seen && news.length === 0) return;
    const ranks = new Map([...(seen ?? []), ...(seen ? news.map((m) => [m.id, rankOf(m.tier)] as const) : ranksOf(medals))]);
    // Not remembered means celebrated again at every change: better not at all.
    if (writeSeen(ranks) && news.length > 0) setEarned((shown) => [...shown.filter((s) => !news.some((n) => n.id === s.id)), ...news]);
  }, [history]);
  if (earned.length === 0) return null;
  const close = () => setEarned([]);
  return (
    <Modal title={t('medals.earned', { count: earned.length })} onClose={close}>
      <ul className="medals earned">{earned.map((m) => <MedalTile key={m.id} medal={m} />)}</ul>
      <div className="actions">
        <Link className="btn secondary" style={{ textDecoration: 'none' }} to="/medals" onClick={close}>{t('medals.all')}</Link>
        <button className="btn" onClick={close}>{t('medals.great')}</button>
      </div>
    </Modal>
  );
};
