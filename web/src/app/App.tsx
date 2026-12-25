import { Component, type CSSProperties, type ErrorInfo, type ReactNode } from 'react';
import { NavLink, Navigate, Route, Routes, useLocation } from 'react-router-dom';
import { useTranslation } from 'react-i18next';
import { t } from '../i18n';
import { Day } from '../ui/Day';
import { DietPlanScreen, Food } from '../ui/Diet';
import { ExerciseDetail, ExercisePicker } from '../ui/Exercises';
import { FoodPicker } from '../ui/FoodPicker';
import { ToastProvider } from '../ui/hooks';
import { PrivacyPolicy, TermsOfService } from '../ui/Legal';
import { MedalWatch, MedalsScreen } from '../ui/Medals';
import { PhotoFoods } from '../ui/PhotoFoods';
import { ProfileScreen } from '../ui/ProfileScreen';
import { SharedPlanScreen } from '../ui/SharedPlan';
import { SettingsScreen } from '../ui/SettingsScreen';
import { ReportProblem } from '../ui/ReportProblem';
import { ProgressScreen } from '../ui/Progress';
import { RecapScreen } from '../ui/Recap';
import { Today } from '../ui/Today';
import { Tracker } from '../ui/Tracker';
import { TrainingPlanScreen } from '../ui/TrainingPlanScreen';
import { ImportShared } from '../ui/Transfer';
import { Workouts } from '../ui/Workouts';
import { noteProblem } from './problems';

interface Tab {
  readonly path: string;
  readonly label: 'app.today' | 'app.workouts' | 'app.diet' | 'app.tracker' | 'app.profile';
  readonly icon: ReactNode;
}

const Icon = ({ d }: { d: string }) => (
  <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" aria-hidden>
    <path d={d} />
  </svg>
);

/** The bottom bar, left to right. */
const TABS: readonly Tab[] = [
  { path: '/', label: 'app.today', icon: <Icon d="M8 2v4M16 2v4M3 10h18M5 4h14a2 2 0 0 1 2 2v14a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2V6a2 2 0 0 1 2-2z" /> },
  { path: '/workouts', label: 'app.workouts', icon: <Icon d="M6.5 6.5v11M17.5 6.5v11M3 9v6M21 9v6M6.5 12h11" /> },
  { path: '/food', label: 'app.diet', icon: <Icon d="M7 2v8a3 3 0 0 0 3 3v9M7 2v6M4 2v6a3 3 0 0 0 3 3M17 2c-2 2-3 5-3 8s1 4 3 4v8" /> },
  { path: '/tracker', label: 'app.tracker', icon: <Icon d="M4 20V10M10 20V4M16 20v-8M22 20H2" /> },
  { path: '/profile', label: 'app.profile', icon: <Icon d="M20 21a8 8 0 0 0-16 0M12 13a5 5 0 1 0 0-10 5 5 0 0 0 0 10z" /> },
];

/** A bug in one screen should show a message and a way out, not a blank page. */
class ErrorBoundary extends Component<{ children: ReactNode }, { failed: boolean }> {
  override state = { failed: false };

  static getDerivedStateFromError() {
    return { failed: true };
  }

  override componentDidCatch(error: Error, info: ErrorInfo) {
    console.error(error, info.componentStack);
    noteProblem(error);
  }

  override render() {
    if (!this.state.failed) return this.props.children;
    return (
      <div className="empty" role="alert">
        <p>{t('app.failed')}</p>
        <button className="btn" onClick={() => window.location.assign('/')}>{t('app.backToToday')}</button>
        <div style={{ marginTop: 12 }}><ReportProblem /></div>
      </div>
    );
  }
}

export const App = () => {
  const { i18n } = useTranslation();
  // The tab bar belongs to the top-level screens; detail screens have a back button instead.
  const { pathname } = useLocation();
  const at = TABS.findIndex((t) => t.path === pathname);
  const showTabs = at !== -1;
  return (
    <ToastProvider key={i18n.language /* a new language draws every screen again */}>
      <div className={`app ${showTabs ? '' : 'no-tabs'}`}>
        <main className="screen">
          <ErrorBoundary>
            <Routes>
              <Route path="/" element={<Today />} />
              <Route path="/day/:date" element={<Day />} />
              <Route path="/workouts" element={<Workouts />} />
              <Route path="/workouts/plan/:id" element={<TrainingPlanScreen />} />
              <Route path="/progress/:key" element={<ProgressScreen />} />
              <Route path="/exercises/pick" element={<ExercisePicker />} />
              <Route path="/exercises/:id" element={<ExerciseDetail />} />
              <Route path="/food" element={<Food />} />
              <Route path="/food/plan/:id" element={<DietPlanScreen />} />
              <Route path="/food/pick" element={<FoodPicker />} />
              <Route path="/food/photo" element={<PhotoFoods />} />
              <Route path="/import" element={<ImportShared />} />
              <Route path="/shared" element={<SharedPlanScreen />} />
              <Route path="/tracker" element={<Tracker />} />
              <Route path="/profile" element={<ProfileScreen />} />
              <Route path="/medals" element={<MedalsScreen />} />
              <Route path="/recap" element={<RecapScreen />} />
              <Route path="/settings" element={<SettingsScreen />} />
              <Route path="/privacy" element={<PrivacyPolicy />} />
              <Route path="/terms" element={<TermsOfService />} />
              <Route path="*" element={<Navigate to="/" replace />} />
            </Routes>
          </ErrorBoundary>
          <MedalWatch />
        </main>
        {showTabs && (
          <nav className="tabbar" aria-label={t('app.mainNavigation')} style={{ '--at': at } as CSSProperties}>
            <span className="tab-hump" aria-hidden="true"><svg viewBox="0 0 76 24"><path d="M0 18C12 18 15 13 19 9C24 4 30 0 38 0C46 0 52 4 57 9C61 13 64 18 76 18V24H0Z" /></svg></span>
            {TABS.map((tab) => (
              <NavLink key={tab.path} to={tab.path} end={tab.path === '/'} className="tab">
                {tab.icon}
                <span>{t(tab.label)}</span>
              </NavLink>
            ))}
          </nav>
        )}
      </div>
    </ToastProvider>
  );
};
