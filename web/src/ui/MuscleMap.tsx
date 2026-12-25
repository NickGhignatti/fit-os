import { useMemo, type CSSProperties } from 'react';
import { useContainer } from '../app/hooks';
import { noFilter, type ExerciseInfo, type Muscle } from '../domain/catalog';
import type { MuscleLookup } from '../domain/trainingHistory';
import { t } from '../i18n';
import { BODY_BACK, BODY_FRONT, type BodyArea } from './bodyPaths';
import { muscleLabel } from './format';
import { useAsync } from './hooks';

/** How strongly each muscle is coloured, from 0 to 1; muscles left out stay grey. */
export type MuscleLevels = ReadonlyMap<Muscle, number>;

const SECONDARY = 0.4;

/** Main muscles in full colour, the ones that help in a lighter one. */
export const levelsOf = (exercises: readonly Pick<ExerciseInfo, 'primaryMuscles' | 'secondaryMuscles'>[]): MuscleLevels =>
  new Map([
    ...exercises.flatMap((e) => e.secondaryMuscles.map((m) => [m, SECONDARY] as const)),
    ...exercises.flatMap((e) => e.primaryMuscles.map((m) => [m, 1] as const)),
  ]);

/** Muscles coloured by their [sets], the one with most in full. */
export const levelsBySets = (sets: ReadonlyMap<Muscle, number>): MuscleLevels => {
  const most = Math.max(...sets.values());
  return new Map([...sets].map(([m, n]) => [m, 0.2 + 0.8 * (n / most)]));
};

interface Coloring {
  readonly levels: MuscleLevels;
  readonly onPick?: (muscle: Muscle) => void;
}

const BodySide = ({ areas, viewBox, levels, onPick }: Coloring & { areas: readonly BodyArea[]; viewBox: string }) => (
  <svg viewBox={viewBox} aria-hidden="true">
    {areas.map(([muscle, d]) => (
      <path key={muscle ?? 'body'} d={d} data-muscle={muscle ?? undefined} className={muscle ? 'muscle' : 'body'}
        style={{ '--level': `${Math.round((muscle ? levels.get(muscle) ?? 0 : 0) * 100)}%` } as CSSProperties}
        onClick={muscle && onPick ? () => onPick(muscle) : undefined}>
        {muscle && onPick && <title>{muscleLabel(muscle)}</title>}
      </path>
    ))}
  </svg>
);

const BodyFront = (coloring: Coloring) => <BodySide areas={BODY_FRONT} viewBox="40 85 644 1265" {...coloring} />;

/** The body from the front and the back, its muscles coloured by [levels]. With [onPick], tapping a muscle picks it. */
export const MuscleMap = ({ label, onPick, levels }: Coloring & { label: string }) => (
  <div className={`muscle-map ${onPick ? 'pickable' : ''}`} role="img" aria-label={label}>
    <BodyFront levels={levels} onPick={onPick} />
    <BodySide areas={BODY_BACK} viewBox="764 85 644 1265" levels={levels} onPick={onPick} />
  </div>
);

const NO_LEVELS: MuscleLevels = new Map();

/** The same body from the front, filled from the feet up to [percent] of its height, like a gauge. */
export const BodyGauge = ({ percent, label }: { percent: number; label: string }) => (
  <div className="muscle-map body-gauge" role="img" aria-label={label}>
    <BodyFront levels={NO_LEVELS} />
    <div className="body-fill" style={{ clipPath: `inset(${100 - percent}% 0 0 0)` }}><BodyFront levels={NO_LEVELS} /></div>
  </div>
);

/** Every exercise of the library by id, to know which muscles it works; undefined while loading. */
export const useMuscleLookup = (): MuscleLookup | undefined => {
  const { repos } = useContainer();
  const all = useAsync(() => repos.exercises.search('', noFilter), [repos]);
  return useMemo(() => (all.state === 'ready' ? new Map(all.value.map((e) => [e.id, e])) : undefined), [all]);
};

/** A small body showing what a session trains; nothing when none of its exercises is in the library. */
export const SessionMuscles = ({ exercises }: { exercises: readonly { readonly catalogId: string | null }[] }) => {
  const library = useMuscleLookup();
  const levels = levelsOf(exercises.flatMap((e) => (e.catalogId === null ? [] : library?.get(e.catalogId) ?? [])));
  if (levels.size === 0) return null;
  const main = [...levels].filter(([, level]) => level === 1).map(([m]) => muscleLabel(m));
  return <div className="session-muscles"><MuscleMap levels={levels} label={t('exercises.trains', { muscles: main.join(', ') })} /></div>;
};
