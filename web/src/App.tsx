import { Suspense, useEffect } from 'react';
import { BrowserRouter, Routes, Route, Navigate, useLocation } from 'react-router-dom';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { motion } from 'framer-motion';
import { useAuth } from './stores/auth.store';
import { auth as authApi } from './api/client';
import { LoginPage } from './pages/LoginPage';
import { HomePage } from './pages/HomePage';
import { FolderPage } from './pages/FolderPage';
import { FilePage } from './pages/FilePage';
import { StarredPage } from './pages/StarredPage';
import { RecentPage } from './pages/RecentPage';
import { TrashPage } from './pages/TrashPage';
import { ActivityPage } from './pages/ActivityPage';
import { StatsPage } from './pages/StatsPage';
import { AdminPage } from './pages/AdminPage';
import { SettingsPage } from './pages/SettingsPage';
import { SharePage } from './pages/SharePage';
import { ShareViewerPage } from './pages/ShareViewerPage';
import { SystemDashboard } from './pages/SystemDashboard';
import { AppShell } from './components/layout/AppShell';
import { ToastContainer } from './components/ui/Toast';
import { CenterLoader } from './components/ui/Spinner';

const queryClient = new QueryClient({
  defaultOptions: {
    queries: {
      staleTime: 30_000,
      refetchOnWindowFocus: false,
      retry: 1,
    },
  },
});

function ProtectedRoute({ children, adminOnly = false }: { children: React.ReactNode; adminOnly?: boolean }) {
  const user = useAuth((s) => s.user);
  const loading = useAuth((s) => s.loading);
  const location = useLocation();
  if (loading) return <CenterLoader />;
  if (!user) return <Navigate to="/login" state={{ from: location.pathname + location.search }} replace />;
  if (adminOnly && user.role !== 'admin') return <Navigate to="/" replace />;
  return <>{children}</>;
}

function AuthBootstrap({ children }: { children: React.ReactNode }) {
  const setUser = useAuth((s) => s.setUser);
  const setLoading = useAuth((s) => s.setLoading);
  useEffect(() => {
    authApi.me()
      .then((r) => setUser(r.user))
      .catch(() => setUser(null))
      .finally(() => setLoading(false));
  }, [setUser, setLoading]);
  return <>{children}</>;
}

function AppRoutes() {
  const user = useAuth((s) => s.user);
  // When the dashboard is loaded from a subdomain (e.g. api.localhost:5173)
  // we render only the SystemDashboard route, without the AppShell chrome.
  const isSubdomainDashboard = typeof window !== 'undefined' &&
    window.location.hostname.startsWith('api.');
  if (isSubdomainDashboard) {
    return (
      <Routes>
        <Route path="/login" element={user ? <SystemDashboard /> : <LoginPage />} />
        <Route path="*" element={user ? <SystemDashboard /> : <Navigate to="/login" replace />} />
      </Routes>
    );
  }
  return (
    <Routes>
      <Route path="/login" element={user ? <Navigate to="/" replace /> : <LoginPage />} />
      <Route path="/s/:token" element={<ShareViewerPage />} />
      <Route
        element={
          <ProtectedRoute>
            <AppShell />
          </ProtectedRoute>
        }
      >
        <Route path="/" element={<HomePage />} />
        <Route path="/folder/:id" element={<FolderPage />} />
        <Route path="/folder" element={<FolderPage />} />
        <Route path="/file/:id" element={<FilePage />} />
        <Route path="/recent" element={<RecentPage />} />
        <Route path="/starred" element={<StarredPage />} />
        <Route path="/trash" element={<TrashPage />} />
        <Route path="/activity" element={<ActivityPage />} />
        <Route path="/stats" element={<StatsPage />} />
        <Route path="/admin" element={<ProtectedRoute adminOnly><AdminPage /></ProtectedRoute>} />
        <Route path="/settings" element={<SettingsPage />} />
        <Route path="/share/:fileId" element={<SharePage />} />
        <Route path="/system-info" element={<SystemDashboard />} />
      </Route>
      <Route path="*" element={<Navigate to="/" replace />} />
    </Routes>
  );
}

export function App() {
  return (
    <QueryClientProvider client={queryClient}>
      <BrowserRouter>
        <AuthBootstrap>
          <AppRoutes />
          <ToastContainer />
        </AuthBootstrap>
      </BrowserRouter>
    </QueryClientProvider>
  );
}
