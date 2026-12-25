import { Link } from 'react-router-dom';
import { useStream } from '../app/hooks';
import { t } from '../i18n';
import { useAuth } from './Account';
import { Icons, Loading, PageHeader } from './kit';
import { LevelCard } from './Medals';
import { TrainingOverview } from './TrainingOverview';

/** Who you are, when signed in, and your training so far. What is about the app is in Settings, behind the gear. */
export const ProfileScreen = () => {
  const weights = useStream((c) => c.repos.profile.observeWeights());
  const auth = useAuth();

  if (!weights) return <Loading />;

  return (
    <>
      <PageHeader title={t('app.profile')} actions={<Link className="icon-btn" aria-label={t('settings.title')} to="/settings">{Icons.settings}</Link>} />

      {auth?.status === 'signedIn' && (
        <section className="card profile-hero" aria-label={t('profile.you')}>
          <span className="avatar" aria-hidden="true">{auth.account.email.charAt(0).toUpperCase()}</span>
          <span className="grow">
            <span className="hero-title">{auth.account.email}</span>
          </span>
        </section>
      )}

      <LevelCard />

      <h2>{t('profile.stats')}</h2>
      <TrainingOverview weights={weights} />
    </>
  );
};
