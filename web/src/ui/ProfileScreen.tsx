import { Link } from 'react-router-dom';
import { useStream } from '../app/hooks';
import { useAuth } from './Account';
import { Icons, Loading, PageHeader } from './kit';
import { TrainingOverview } from './TrainingOverview';

/** Who you are, when signed in, and your training so far. What is about the app is in Settings, behind the gear. */
export const ProfileScreen = () => {
  const weights = useStream((c) => c.repos.profile.observeWeights());
  const auth = useAuth();

  if (!weights) return <Loading />;

  return (
    <>
      <PageHeader title="Profile" actions={<Link className="icon-btn" aria-label="Settings" to="/settings">{Icons.settings}</Link>} />

      {auth?.status === 'signedIn' && (
        <section className="card profile-hero" aria-label="You">
          <span className="avatar" aria-hidden="true">{auth.account.handle.charAt(0).toUpperCase()}</span>
          <span className="grow">
            <span className="hero-title">@{auth.account.handle}</span>
            {auth.account.displayName && <span className="hero-line muted">{auth.account.displayName}</span>}
          </span>
        </section>
      )}

      <h2>Stats</h2>
      <TrainingOverview weights={weights} />
    </>
  );
};
