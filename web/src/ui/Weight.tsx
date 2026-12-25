import { useState, type FormEvent } from 'react';
import { Trans } from 'react-i18next';
import { Link } from 'react-router-dom';
import { useContainer } from '../app/hooks';
import {
  BODY_MEASURES, type BodyComposition, type BodyMeasure, type BodyMeasureInfo, type WeightEntry, type WidgetSize,
} from '../domain/profile';
import { t } from '../i18n';
import { formatKg, formatWeight, parseNumber } from './format';
import { useToast } from './hooks';
import { Icons, LineChart, Modal, RoundActions, ProgressBar } from './kit';
import { BodyGauge } from './MuscleMap';
import type { WidgetKind } from './Widgets';

type Metric = 'weight' | BodyMeasure;

interface MetricInfo {
  readonly key: Metric;
  readonly unit: BodyMeasureInfo['unit'];
}

/** Weight first, then every measure a body-composition scale adds. */
export const METRICS: readonly MetricInfo[] = [{ key: 'weight', unit: 'kg' }, ...BODY_MEASURES];

const nameOf = (m: MetricInfo): string => t(`body.measure.${m.key}`);
const valueText = (m: MetricInfo, value: number) => `${formatWeight(value)}${m.unit === '%' ? '%' : m.unit ? ` ${m.unit}` : ''}`;

interface Point { readonly id: string; readonly date: string; readonly value: number }

const pointsOf = (entries: readonly WeightEntry[], key: Metric): Point[] =>
  entries.flatMap((e) => {
    const value = key === 'weight' ? e.kg : e.body?.[key];
    return value === undefined ? [] : [{ id: e.id, date: e.date, value }];
  });

/** A measure over time. Text alternatives carry the same numbers for screen readers. */
const MetricChart = ({ metric, points, height }: { metric: MetricInfo; points: readonly Point[]; height: number }) => (
  <LineChart height={height} points={points.map((p) => ({ ...p, title: `${p.date}: ${valueText(metric, p.value)}` }))}
    label={t('body.trend', { measure: nameOf(metric), from: valueText(metric, points[0]?.value ?? 0), to: valueText(metric, points.at(-1)?.value ?? 0), n: points.length })} />
);

/** One measure: its latest reading, the change since the first, and the trend; smaller when half-width. */
export const MetricCard = ({ metric, entries, size }: { metric: MetricInfo; entries: readonly WeightEntry[]; size: WidgetSize }) => {
  const points = pointsOf(entries, metric.key);
  const latest = points.at(-1);
  const first = points[0];
  const change = latest && first && first.id !== latest.id ? latest.value - first.value : null;
  const changeText = change === null ? null : `${change >= 0 ? '+' : '−'}${valueText(metric, Math.abs(change))}`;
  return (
    <section className={`card metric ${size}`} aria-label={nameOf(metric)}>
      <div className="metric-label">{nameOf(metric)}</div>
      {latest ? (
        <>
          <div className="metric-value">{valueText(metric, latest.value)}</div>
          {changeText !== null && (
            <div className="small muted">{size === 'full' ? t('body.since', { change: changeText, date: first!.date }) : changeText}</div>
          )}
          <MetricChart metric={metric} points={points} height={size === 'full' ? 120 : 70} />
        </>
      ) : (
        <p className="small muted">{t(metric.key === 'weight' ? 'body.noWeighIns' : 'body.noReadings')}</p>
      )}
    </section>
  );
};

/** What part of the body's weight a measure is, 0 to 100; undefined when it was not measured. */
const PARTS: readonly { readonly key: BodyMeasure; readonly percentOf: (e: WeightEntry) => number | undefined }[] = [
  { key: 'leanKg', percentOf: ({ kg, body }) => (body?.leanKg !== undefined ? (body.leanKg / kg) * 100 : body?.fatPct !== undefined ? 100 - body.fatPct : undefined) },
  { key: 'muscleKg', percentOf: ({ kg, body }) => (body?.muscleKg !== undefined ? (body.muscleKg / kg) * 100 : undefined) },
  { key: 'waterPct', percentOf: ({ body }) => body?.waterPct },
  { key: 'fatPct', percentOf: ({ body }) => body?.fatPct },
];

/** What the body is made of: each part with its trend, and the chosen one filling the figure. */
export const CompositionCard = ({ entries, onLog }: { entries: readonly WeightEntry[]; onLog: () => void }) => {
  const [picked, setPicked] = useState<Metric | null>(null);
  const parts = PARTS.flatMap((part) => {
    const points = entries.flatMap((e): Point[] => { const value = part.percentOf(e); return value === undefined ? [] : [{ id: e.id, date: e.date, value: Math.min(value, 100) }]; });
    const latest = points.at(-1);
    return latest ? [{ metric: { key: part.key, unit: '%' } as const, points, latest }] : [];
  });
  const shown = parts.find((p) => p.metric.key === picked) ?? parts[0];
  return (
    <section className="card" aria-label={t('body.composition')}>
      <div className="row between">
        <span className="title composition-title">{t('body.composition')}</span>
        <Link className="chip" to="/food?tab=stats">{t('body.stats')}</Link>
      </div>
      <div className="composition">
        <figure className="composition-body">
          <BodyGauge percent={shown?.latest.value ?? 0} label={shown ? t('body.partOfBody', { measure: nameOf(shown.metric), percent: Math.round(shown.latest.value) }) : t('body.body')} />
          {shown && <figcaption className="small muted">{nameOf(shown.metric)}</figcaption>}
        </figure>
        <div className="grow stack">
          {parts.map((p) => (
            <button key={p.metric.key} className={`body-part ${p === shown ? 'on' : ''}`} aria-pressed={p === shown} onClick={() => setPicked(p.metric.key)}>
              <span className="row between"><span className="small">{nameOf(p.metric)}</span><b>{formatWeight(Math.round(p.latest.value * 10) / 10)}%</b></span>
              {p.points.length > 1
                ? <MetricChart metric={p.metric} points={p.points} height={70} />
                : <ProgressBar value={p.latest.value} max={100} label={nameOf(p.metric)} />}
            </button>
          ))}
          {parts.length === 0 && (
            <p className="muted"><Trans i18nKey="body.compositionEmpty" t={t} components={{ log: <button className="link" onClick={onLog} /> }} /></p>
          )}
        </div>
      </div>
    </section>
  );
};

/** Every measure as a widget, for any board that offers them. */
export const metricWidgets = (entries: readonly WeightEntry[]): WidgetKind[] =>
  METRICS.map((m) => ({
    id: m.key,
    title: nameOf(m),
    group: 'Body',
    description: m.key === 'weight' ? t('body.weightAbout') : t('body.measureAbout', { measure: nameOf(m) }),
    sizes: m.key === 'weight' ? ['full', 'half'] : ['half', 'full'],
    render: (size) => <MetricCard metric={m} entries={entries} size={size} />,
  }));

/** Every body chart, opened from Diet: those with readings first. */
export const BodyStats = ({ entries }: { entries: readonly WeightEntry[] }) => {
  const isEmpty = (m: MetricInfo) => pointsOf(entries, m.key).length === 0;
  return <>{[...METRICS].sort((a, b) => Number(isEmpty(a)) - Number(isEmpty(b))).map((m) => <MetricCard key={m.key} metric={m} entries={entries} size="full" />)}</>;
};

/**
 * Logs a weigh-in for [date]. Shared by every + that offers it. Weight is all it needs; the arrow
 * opens the rest a body-composition scale reports (fat, lean and muscle mass, …), each optional.
 */
export const WeightDialog = ({ date, onClose }: { date: string; onClose: () => void }) => {
  const { repos } = useContainer();
  const toast = useToast();
  const [kg, setKg] = useState('');
  const [more, setMore] = useState(false);
  const [measures, setMeasures] = useState<Record<string, string>>({});
  const weight = parseNumber(kg);
  const parsed = BODY_MEASURES.map((m) => ({ m, text: measures[m.key] ?? '', value: parseNumber(measures[m.key] ?? '') }));
  const wrong = parsed.filter((p) => p.text.trim() !== '' && (p.value === null || p.value < p.m.min || p.value > p.m.max));
  const valid = weight !== null && weight >= 20 && weight <= 500 && wrong.length === 0;
  const submit = (e: FormEvent) => {
    e.preventDefault();
    if (!valid) return;
    const body: BodyComposition = Object.fromEntries(parsed.filter((p) => p.value !== null).map((p) => [p.m.key, p.value]));
    const extra = Object.keys(body).length;
    void repos.profile.setWeight(date, weight, body)
      .then(() => toast(extra > 0 ? t('body.loggedMore', { weight: formatKg(weight), count: extra }) : t('body.logged', { weight: formatKg(weight) })));
    onClose();
  };
  return (
    <Modal title={t('body.measure.weight')} onClose={onClose}>
      <form className="stack" onSubmit={submit}>
        <label className="stack"><span className="small muted">{t('body.weightKg')}</span>
          <input className="field" inputMode="decimal" autoFocus value={kg} onChange={(e) => setKg(e.target.value)} /></label>
        <button type="button" className={`more-toggle ${more ? 'open' : ''}`} aria-expanded={more} onClick={() => setMore(!more)}>
          <span className="grow">{t('body.more')}</span>
          <span className="small muted">{t('body.moreAbout')}</span>
          {Icons.chevron}
        </button>
        {more && (
          <div className="measure-grid">
            {parsed.map(({ m, text }) => (
              <label key={m.key} className={`measure ${wrong.some((w) => w.m.key === m.key) ? 'wrong' : ''}`}>
                <span className="small muted">{nameOf(m)}{m.unit ? ` (${m.unit})` : ''}</span>
                <input className="field" inputMode="decimal" value={text} placeholder={`${formatWeight(m.min)}–${formatWeight(m.max)}`}
                  onChange={(e) => setMeasures({ ...measures, [m.key]: e.target.value })} />
              </label>
            ))}
          </div>
        )}
        <RoundActions label={t('common.save')} disabled={!valid} onClose={onClose} />
      </form>
    </Modal>
  );
};
