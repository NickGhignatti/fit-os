import { useState, type CSSProperties } from 'react';
import { Link } from 'react-router-dom';
import { useContainer, useStream } from '../app/hooks';
import { ACTIVITY_FACTOR, PACE_KG_PER_WEEK, ageOn, type ActivityLevel, type GoalPace, type Profile, type Sex } from '../domain/profile';
import { useAuth } from './Account';
import { ACTIVITY_LABEL, PACE_LABEL, SEX_LABEL, formatKg, parseNumber, today } from './format';
import { Icons, Loading, Modal, RoundActions, Segmented, PageHeader } from './kit';
import { Stepper } from './SetFields';
import { TrainingOverview } from './TrainingOverview';

/** One of a few choices that go from less to more, on a slider with the chosen one spelled out. */
const ChoiceSlider = <T extends string>({ label, choices, value, onChange, title, line }: {
  label: string; choices: readonly T[]; value: T; onChange: (value: T) => void; title: string; line?: string;
}) => {
  const last = choices.length - 1;
  const at = choices.indexOf(value);
  return (
    <div className="choice-slider">
      <span className="small muted">{label}</span>
      <div><span className="title">{title}</span>{line && <span className="small muted"> · {line}</span>}</div>
      <input type="range" className="target-slider" aria-label={label} aria-valuetext={title} min={0} max={last} value={at}
        style={{ '--color': 'var(--accent)', '--fill': `${(at / last) * 100}%` } as CSSProperties} onChange={(e) => onChange(choices[Number(e.target.value)]!)} />
    </div>
  );
};

const ProfileDialog = ({ profile, onSave, onClose }: { profile: Profile; onSave: (p: Profile) => void; onClose: () => void }) => {
  const [sex, setSex] = useState<Sex | ''>(profile.sex ?? '');
  const [birthDate, setBirthDate] = useState(profile.birthDate ?? '');
  const [height, setHeight] = useState(profile.heightCm === null ? '' : String(profile.heightCm));
  const [activity, setActivity] = useState<ActivityLevel>(profile.activity);
  const [pace, setPace] = useState<GoalPace>(profile.pace);
  const h = parseNumber(height);
  const valid = (height.trim() === '' || (h !== null && h >= 50 && h <= 260));

  return (
    <Modal title="Edit profile" onClose={onClose}>
      <form className="stack" onSubmit={(e) => {
        e.preventDefault();
        if (!valid) return;
        onSave({ ...profile, sex: sex || null, birthDate: birthDate || null, heightCm: height.trim() === '' ? null : h, activity, pace });
        onClose();
      }}>
        <Segmented<Sex | ''> label="Sex" value={sex} onChange={(s) => setSex(s === sex ? '' : s) /* a second tap clears it */}
          options={(Object.keys(SEX_LABEL) as Sex[]).map((s) => ({ value: s, label: SEX_LABEL[s] }))} />
        <div className="step-fields">
          <label className="step-field"><span className="small muted">Birth date</span>
            <input type="date" className="field" value={birthDate} max={today()} onChange={(e) => setBirthDate(e.target.value)} /></label>
          <Stepper label="Height (cm)" value={height} min={50} placeholder="–" onChange={setHeight} />
        </div>
        <ChoiceSlider label="Activity" choices={Object.keys(ACTIVITY_FACTOR) as ActivityLevel[]} value={activity} onChange={setActivity}
          title={ACTIVITY_LABEL[activity].title} line={ACTIVITY_LABEL[activity].description} />
        <ChoiceSlider label="Goal" choices={Object.keys(PACE_KG_PER_WEEK) as GoalPace[]} value={pace} onChange={setPace} title={PACE_LABEL[pace]} />
        <RoundActions label="Save" disabled={!valid} onClose={onClose} />
      </form>
    </Modal>
  );
};

export const ProfileScreen = () => {
  const { repos } = useContainer();
  const date = today();
  const profile = useStream((c) => c.repos.profile.observeProfile());
  const weights = useStream((c) => c.repos.profile.observeWeights());
  const auth = useAuth();
  const [editing, setEditing] = useState(false);

  if (!profile || !weights) return <Loading />;

  const latest = weights.at(-1);
  const age = ageOn(profile, date);
  const hasDetails = profile.sex !== null || profile.birthDate !== null || profile.heightCm !== null;

  return (
    <>
      <PageHeader title="Profile" actions={<Link className="icon-btn" aria-label="Settings" to="/settings">{Icons.settings}</Link>} />

      <button className="card profile-hero" aria-label={hasDetails ? 'Edit profile' : 'Set up profile'} onClick={() => setEditing(true)}>
        <span className="avatar">{Icons.person}</span>
        <span className="grow">
          <span className="hero-title">{hasDetails ? 'About you' : 'Set up your profile'}</span>
          <span className="hero-line">
            {hasDetails
              ? [profile.sex && SEX_LABEL[profile.sex], age !== null && `${age} years`, profile.heightCm !== null && `${profile.heightCm} cm`, latest && formatKg(latest.kg)].filter(Boolean).join(' · ')
              : 'Tell the app a little about you to get a daily calorie goal.'}
          </span>
          {auth?.status === 'signedIn' && <span className="hero-line muted">@{auth.account.handle}</span>}
          {hasDetails && <span className="hero-line muted">{ACTIVITY_LABEL[profile.activity].title} · {PACE_LABEL[profile.pace]}</span>}
        </span>
        <span className="muted hero-chevron" aria-hidden="true">›</span>
      </button>

      <h2>Stats</h2>
      <TrainingOverview weights={weights} />

      {editing && <ProfileDialog profile={profile} onClose={() => setEditing(false)} onSave={(p) => void repos.profile.saveProfile(p)} />}
    </>
  );
};
