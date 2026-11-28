import React from 'react';
import { BrowserRouter, Navigate, Route, Routes } from 'react-router-dom';
import { MotionConfig } from 'framer-motion';
import { AppProvider } from './app/AppContext';
import { ErrorBoundary } from './components/shared/ErrorBoundary';
import { AppShell } from './components/layout/AppShell';
import { LandingPage } from './features/landing/LandingPage';
import { CommandOverviewPage } from './features/dashboard/CommandOverviewPage';
import { DataRunsPage } from './features/data-runs/DataRunsPage';
import { StationOperationsPage } from './features/station-operations/StationOperationsPage';
import { TripRiskPage } from './features/task-a/TripRiskPage';
import { DemandForecastPage } from './features/task-b/DemandForecastPage';
import { SheddingOptimizationPage } from './features/task-c/SheddingOptimizationPage';
import { FeederExplorerPage } from './features/feeder-explorer/FeederExplorerPage';
import { ModelIntelligencePage } from './features/model-intelligence/ModelIntelligencePage';
import { ReportsExportsPage } from './features/reports/ReportsExportsPage';
import { SettingsPage } from './features/settings/SettingsPage';

const WorkspaceRoute: React.FC<{ children: React.ReactNode }> = ({ children }) => (
  <AppShell>{children}</AppShell>
);

export const App: React.FC = () => {
  return (
    <ErrorBoundary>
      <MotionConfig reducedMotion="user">
        <AppProvider>
          <BrowserRouter>
            <Routes>
              {/* Flagship SaaS Brand Landing Page */}
              <Route path="/" element={<LandingPage />} />

              {/* SaaS Application Workspaces */}
              <Route
                path="/workspace"
                element={
                  <WorkspaceRoute>
                    <CommandOverviewPage />
                  </WorkspaceRoute>
                }
              />
              <Route path="/dashboard" element={<Navigate to="/workspace" replace />} />
              <Route
                path="/data-runs"
                element={
                  <WorkspaceRoute>
                    <DataRunsPage />
                  </WorkspaceRoute>
                }
              />
              <Route
                path="/stations"
                element={
                  <WorkspaceRoute>
                    <StationOperationsPage />
                  </WorkspaceRoute>
                }
              />
              <Route
                path="/task-a"
                element={
                  <WorkspaceRoute>
                    <TripRiskPage />
                  </WorkspaceRoute>
                }
              />
              <Route
                path="/task-b"
                element={
                  <WorkspaceRoute>
                    <DemandForecastPage />
                  </WorkspaceRoute>
                }
              />
              <Route
                path="/task-c"
                element={
                  <WorkspaceRoute>
                    <SheddingOptimizationPage />
                  </WorkspaceRoute>
                }
              />
              <Route
                path="/feeders"
                element={
                  <WorkspaceRoute>
                    <FeederExplorerPage />
                  </WorkspaceRoute>
                }
              />
              <Route
                path="/models"
                element={
                  <WorkspaceRoute>
                    <ModelIntelligencePage />
                  </WorkspaceRoute>
                }
              />
              <Route
                path="/reports"
                element={
                  <WorkspaceRoute>
                    <ReportsExportsPage />
                  </WorkspaceRoute>
                }
              />
              <Route
                path="/settings"
                element={
                  <WorkspaceRoute>
                    <SettingsPage />
                  </WorkspaceRoute>
                }
              />
              <Route path="*" element={<Navigate to="/" replace />} />
            </Routes>
          </BrowserRouter>
        </AppProvider>
      </MotionConfig>
    </ErrorBoundary>
  );
};

export default App;
