import React from 'react';
import { ToastProvider } from './context/ToastContext';
import { AppProvider, useApp } from './context/AppContext';
import { LoginPage } from './components/LoginPage';
import { AppShell } from './components/AppShell';
import { TableSkeleton } from './components/UIPrimitives';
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

const MainRouter: React.FC = () => {
  const { currentUser, isLoading, activeMenu, canAccessMenu } = useApp();

  if (isLoading) {
    return (
      <div className="min-h-screen bg-slate-50 flex items-center justify-center p-6">
        <div className="w-full max-w-2xl space-y-4">
          <div className="h-10 w-48 animate-pulse rounded-lg bg-slate-200" />
          <TableSkeleton rows={6} />
        </div>
      </div>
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
      case 'scheduled-assessments':
        return <ScheduledAssessmentsPage />;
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
    <ToastProvider>
      <AppProvider>
        <MainRouter />
      </AppProvider>
    </ToastProvider>
  );
}
