import React from 'react';
import { BrowserRouter, Routes, Route, Navigate } from 'react-router-dom';
import { AutomationProvider } from './context/AutomationContext';
import { AppLayout } from './components/layout/AppLayout';
import { Overview } from './pages/Overview';
import { AutomationsPage } from './pages/AutomationsPage';
import { ActivityPage } from './pages/ActivityPage';
import { AssistantPage } from './pages/AssistantPage';
import { InsightsPage } from './pages/InsightsPage';
import { SettingsPage } from './pages/SettingsPage';
import { DevicesPage } from './pages/DevicesPage';
import { LandingPage } from './pages/LandingPage';
import { LoginPage } from './pages/LoginPage';
import { SignupPage } from './pages/SignupPage';
import { AuthProvider } from './context/AuthContext';
import { RequireAuth, PublicOnly } from './components/auth/RouteGuards';

export const App: React.FC = () => {
  return (
    <AuthProvider>
      <BrowserRouter>
        <Routes>
          <Route path="/login" element={<PublicOnly><LoginPage /></PublicOnly>} />
          <Route path="/signup" element={<PublicOnly><SignupPage /></PublicOnly>} />

          {/* Main Dashboard Application Shell */}
          <Route
            path="/"
            element={
              <RequireAuth>
                <AutomationProvider>
                  <AppLayout />
                </AutomationProvider>
              </RequireAuth>
            }
          >
            <Route index element={<Overview />} />
            <Route path="overview" element={<Navigate to="/" replace />} />
            <Route path="automations" element={<AutomationsPage />} />
            <Route path="activity" element={<ActivityPage />} />
            <Route path="assistant" element={<AssistantPage />} />
            <Route path="insights" element={<InsightsPage />} />
            <Route path="devices" element={<DevicesPage />} />
            <Route path="settings" element={<SettingsPage />} />
          </Route>

          {/* Backward compatibility redirects for /app routes */}
          <Route path="/app" element={<Navigate to="/" replace />} />
          <Route path="/app/automations" element={<Navigate to="/automations" replace />} />
          <Route path="/app/activity" element={<Navigate to="/activity" replace />} />
          <Route path="/app/assistant" element={<Navigate to="/assistant" replace />} />
          <Route path="/app/insights" element={<Navigate to="/insights" replace />} />
          <Route path="/app/settings" element={<Navigate to="/settings" replace />} />
          <Route path="/app/templates" element={<Navigate to="/automations" replace />} />

          {/* Optional Landing Page showcase */}
          <Route path="/landing" element={<LandingPage />} />

          {/* Catch-all route */}
          <Route path="*" element={<Navigate to="/" replace />} />
        </Routes>
      </BrowserRouter>
    </AuthProvider>
  );
};

export default App;
