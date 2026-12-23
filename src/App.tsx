import React from 'react';
import { ThemeProvider } from './context/ThemeContext';
import { ToastProvider } from './context/ToastContext';
import { AppProvider, useApp } from './context/AppContext';
import { LoginPage } from './components/LoginPage';
import { AppShell } from './components/AppShell';
import { DashboardPage } from './pages/DashboardPage';
import { ScheduledAssessmentsPage } from './pages/ScheduledAssessmentsPage';
import { GroupAssessmentsPage } from './pages/GroupAssessmentsPage';
import { AssessmentsPage } from './pages/AssessmentsPage';
import { AssessmentStandardsPage } from './pages/AssessmentStandardsPage';
import { AssessmentGroupsPage } from './pages/AssessmentGroupsPage';
import { QuestionsPage } from './pages/QuestionsPage';
import { QuestionGroupsPage } from './pages/QuestionGroupsPage';
import { AnswerOptionsPage } from './pages/AnswerOptionsPage';
import { EmployeesPage } from './pages/EmployeesPage';
import { ActivityLogsPage } from './pages/ActivityLogsPage';
import { ConfigurationPage } from './pages/ConfigurationPage';

function hasLikelyActiveSession(): boolean {
  try {
    if (window.location.pathname === '/login') return false;
    for (let i = 0; i < window.localStorage.length; i += 1) {
      const key = window.localStorage.key(i);
      if (key && key.startsWith('sb-') && key.endsWith('-auth-token')) {
        const raw = window.localStorage.getItem(key);
        if (raw && raw !== 'null' && raw !== '{}') return true;
      }
    }
    return false;
  } catch {
    return false;
  }
}

function readSidebarExpanded(): boolean {
  try {
    return window.localStorage.getItem('portal_penilaian_sidebar_expanded') === 'true';
  } catch {
    return false;
  }
}

const LoginLoadingSkeleton: React.FC = () => (
  <div
    role="status"
    aria-label="Memuat Portal Penilaian"
    className="min-h-screen w-full flex flex-col items-center justify-center px-4 py-12 bg-gradient-to-b from-[#fffcee] via-[#fbfbf7] to-[#f9fafb] dark:from-[#21180b] dark:via-slate-950 dark:to-slate-950 transition-colors"
  >
    <div className="flex w-full max-w-[440px] flex-col items-center">
      {/* Logo Badge */}
      <div className="flex h-[76px] w-[76px] items-center justify-center rounded-[20px] bg-[#fcfaf2] dark:bg-slate-900 shadow-[0_12px_28px_-4px_rgba(240,185,40,0.42),0_4px_12px_rgba(245,200,70,0.28)] dark:shadow-[0_12px_30px_rgba(240,158,15,0.22),0_4px_12px_rgba(0,0,0,0.5)] overflow-hidden">
        <img
          src="/logo.png"
          alt="Portal Penilaian"
          className="h-[74px] w-[74px] object-contain animate-pulse"
        />
      </div>

      {/* Heading & Subtitle Shimmer */}
      <div className="mt-5 h-[32px] w-48 animate-pulse rounded-lg bg-slate-200/75 dark:bg-slate-800" />
      <div className="mt-2.5 h-4 w-52 animate-pulse rounded-md bg-slate-200/55 dark:bg-slate-800/70" />

      {/* Login Card Shimmer */}
      <div className="mt-8 w-full rounded-[22px] border border-slate-100/90 dark:border-slate-800 bg-white dark:bg-slate-900 p-7 sm:p-8 shadow-[0_8px_32px_rgba(15,23,42,0.04)] dark:shadow-[0_12px_36px_rgba(0,0,0,0.45)] space-y-5">
        <div>
          <div className="mb-2 h-4 w-24 animate-pulse rounded bg-slate-200/75 dark:bg-slate-800" />
          <div className="h-[46px] w-full animate-pulse rounded-xl bg-slate-100 dark:bg-slate-800/80" />
        </div>

        <div>
          <div className="mb-2 h-4 w-20 animate-pulse rounded bg-slate-200/75 dark:bg-slate-800" />
          <div className="h-[46px] w-full animate-pulse rounded-xl bg-slate-100 dark:bg-slate-800/80" />
        </div>

        <div className="flex items-center gap-2.5">
          <div className="h-4 w-4 animate-pulse rounded bg-slate-200/80 dark:bg-slate-800" />
          <div className="h-3.5 w-20 animate-pulse rounded bg-slate-200/60 dark:bg-slate-800/70" />
        </div>

        <div className="h-[44px] w-full animate-pulse rounded-xl bg-orange-200/75 dark:bg-orange-950/70" />
      </div>
    </div>
  </div>
);

const AppLoadingSkeleton: React.FC = () => {
  const expanded = readSidebarExpanded();

  return (
    <div
      role="status"
      aria-label="Memuat halaman Portal Penilaian"
      className="min-h-screen bg-slate-50 dark:bg-slate-950 flex flex-col"
    >
      {/* Top Bar Shimmer */}
      <header className="sticky top-0 z-40 flex h-16 w-full items-center justify-between border-b border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 pr-4 sm:pr-6">
        <div className="flex items-center min-w-0">
          <div className="hidden md:flex w-[72px] items-center justify-center shrink-0">
            <div className="h-5 w-5 animate-pulse rounded bg-slate-200/80 dark:bg-slate-800" />
          </div>
          <div className="flex items-center gap-2.5 pl-4 md:pl-1">
            <div className="h-8 w-8 animate-pulse rounded-lg bg-slate-200/70 dark:bg-slate-800" />
            <div className="h-5 w-32 animate-pulse rounded-md bg-slate-200/80 dark:bg-slate-800" />
          </div>
        </div>
        <div className="h-9 w-9 animate-pulse rounded-full bg-orange-100/80 dark:bg-orange-950/60 border border-orange-200/60 dark:border-orange-900/50" />
      </header>

      {/* Body: Sidebar + Main Content */}
      <div className="flex flex-1 min-w-0">
        {/* Desktop Sidebar Shimmer */}
        <aside
          className={`hidden md:flex flex-col border-r border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 shrink-0 ${
            expanded ? 'w-[256px] px-3 py-4' : 'w-[72px] px-2 py-4'
          }`}
        >
          <div className="space-y-2">
            {Array.from({ length: 5 }).map((_, idx) => (
              <div
                key={idx}
                className={
                  expanded
                    ? `flex items-center gap-3 rounded-lg px-3 py-2.5 ${
                        idx === 0 ? 'bg-slate-100/90 dark:bg-slate-800/80' : ''
                      }`
                    : 'flex justify-center'
                }
              >
                <div
                  className={
                    expanded
                      ? 'h-[18px] w-[18px] animate-pulse rounded bg-slate-200/80 dark:bg-slate-700 shrink-0'
                      : `h-11 w-11 animate-pulse rounded-xl ${
                          idx === 0
                            ? 'bg-slate-200/70 dark:bg-slate-800'
                            : 'bg-slate-100 dark:bg-slate-800/50'
                        }`
                  }
                />
                {expanded && (
                  <div className="h-3.5 flex-1 max-w-[140px] animate-pulse rounded bg-slate-200/70 dark:bg-slate-800" />
                )}
              </div>
            ))}
          </div>
        </aside>

        {/* Main Content Shimmer */}
        <main className="flex-1 w-full p-4 sm:p-6 lg:p-8 flex flex-col gap-6 min-w-0">
          {/* Page Header Row */}
          <div className="flex flex-col gap-4 sm:flex-row sm:items-center sm:justify-between">
            <div className="space-y-2.5 flex-1 min-w-0">
              <div className="h-8 w-56 max-w-full animate-pulse rounded-lg bg-slate-200/70 dark:bg-slate-800" />
              <div className="h-3.5 w-full max-w-[480px] animate-pulse rounded-md bg-slate-200/45 dark:bg-slate-800/60" />
              <div className="h-3.5 w-44 animate-pulse rounded-md bg-slate-200/45 dark:bg-slate-800/60" />
            </div>
            <div className="h-9 w-36 animate-pulse rounded-lg bg-orange-200/75 dark:bg-orange-950/70 shrink-0" />
          </div>

          {/* Large Rounded Content Card */}
          <div className="flex-1 min-h-[460px] rounded-2xl border border-slate-200/80 dark:border-slate-800 bg-white dark:bg-slate-900 p-5 sm:p-6 space-y-5">
            {/* Inner Card Toolbar */}
            <div className="flex flex-wrap items-center justify-between gap-3 pb-4 border-b border-slate-100 dark:border-slate-800">
              <div className="h-5 w-40 animate-pulse rounded-md bg-slate-200/65 dark:bg-slate-800" />
              <div className="flex items-center gap-2.5">
                <div className="h-9 w-52 animate-pulse rounded-lg bg-slate-100 dark:bg-slate-800/70" />
                <div className="h-9 w-24 animate-pulse rounded-lg bg-slate-100 dark:bg-slate-800/70" />
              </div>
            </div>

            {/* Inner Rows Shimmer */}
            <div className="space-y-3">
              <div className="h-8 w-full animate-pulse rounded-lg bg-slate-100/80 dark:bg-slate-800/50" />
              {Array.from({ length: 6 }).map((_, idx) => (
                <div
                  key={idx}
                  className="h-12 w-full animate-pulse rounded-lg bg-slate-100/60 dark:bg-slate-800/40"
                />
              ))}
            </div>
          </div>
        </main>
      </div>
    </div>
  );
};

const MainRouter: React.FC = () => {
  const { currentUser, isLoading, activeMenu, canAccessMenu } = useApp();

  if (isLoading) {
    return hasLikelyActiveSession() ? (
      <AppLoadingSkeleton />
    ) : (
      <LoginLoadingSkeleton />
    );
  }

  if (!currentUser) {
    return <LoginPage />;
  }

  const renderPage = () => {
    if (!canAccessMenu(activeMenu)) {
      return <DashboardPage />;
    }

    switch (activeMenu) {
      case 'dashboard':
        return <DashboardPage />;
      case 'employees':
        return <EmployeesPage />;
      case 'my-assessments':
        return <ScheduledAssessmentsPage key="my-assessments" viewMode="tasks" />;
      case 'scheduled-assessments':
        return <ScheduledAssessmentsPage key="scheduled-assessments" viewMode="scheduled" />;
      case 'group-assessments':
        return <GroupAssessmentsPage />;
      case 'assessments':
        return <AssessmentsPage />;
      case 'assessment-standards':
        return <AssessmentStandardsPage />;
      case 'assessment-groups':
        return <AssessmentGroupsPage />;
      case 'questions':
        return <QuestionsPage />;
      case 'question-groups':
        return <QuestionGroupsPage />;
      case 'answer-options':
        return <AnswerOptionsPage />;
      case 'activity-logs':
        return <ActivityLogsPage />;
      case 'configuration':
        return <ConfigurationPage />;
      default:
        return <DashboardPage />;
    }
  };

  return <AppShell>{renderPage()}</AppShell>;
};

export default function App() {
  return (
    <ThemeProvider>
      <ToastProvider>
        <AppProvider>
          <MainRouter />
        </AppProvider>
      </ToastProvider>
    </ThemeProvider>
  );
}
