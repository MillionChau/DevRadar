import React from 'react';
import { BrowserRouter, Routes, Route, Navigate } from 'react-router-dom';
import { ThemeProvider } from './context/ThemeContext';
import { AuthProvider } from './context/AuthContext';
import { ToastProvider } from './context/ToastContext';
import { ConfirmProvider } from './context/ConfirmContext';
import { Layout } from './components/layout/Layout';

// Auth Pages (SCR-01, SCR-02, SCR-03)
import { Login } from './pages/auth/Login';
import { Register } from './pages/auth/Register';
import { ForgotPassword } from './pages/auth/ForgotPassword';

// Community Pages (SCR-04, SCR-05, SCR-06, SCR-07)
import { Newsfeed } from './pages/community/Newsfeed';
import { PostDetail } from './pages/community/PostDetail';
import { TechZones } from './pages/community/TechZones';
import { Leaderboard } from './pages/community/Leaderboard';

// Editor Pages (SCR-08, SCR-09)
import { CreatePost } from './pages/editor/CreatePost';
import { EditPost } from './pages/editor/EditPost';

// Analytics & Radar Pages (SCR-10, SCR-11, SCR-12, SCR-13)
import { TechDashboard } from './pages/analytics/TechDashboard';
import { RepoHealth } from './pages/analytics/RepoHealth';
import { TechCompare } from './pages/analytics/TechCompare';
import { AnalyticsReports } from './pages/analytics/AnalyticsReports';
import { ReportDetail } from './pages/analytics/ReportDetail';

// Profile Pages (SCR-14, SCR-15, SCR-16, SCR-17)
import { MyProfile } from './pages/profile/MyProfile';
import { PublicProfile } from './pages/profile/PublicProfile';
import { Bookmarks } from './pages/profile/Bookmarks';
import { Notifications } from './pages/profile/Notifications';

// Admin Pages (3 Phân hệ RBAC)
import { AdminUsers } from './pages/admin/AdminUsers';
import { AdminRoles } from './pages/admin/AdminRoles';
import { AdminFunctions } from './pages/admin/AdminFunctions';
import { AdminActions } from './pages/admin/AdminActions';
import { AdminActivityLogs } from './pages/admin/AdminActivityLogs';
import { AdminServices } from './pages/admin/AdminServices';
import { AdminDashboard } from './pages/admin/AdminDashboard';
import { AdminPosts } from './pages/admin/AdminPosts';
import { AdminReports } from './pages/admin/AdminReports';
import { AdminTechReports } from './pages/admin/AdminTechReports';
import { AdminTechZones } from './pages/admin/AdminTechZones';
import { AdminCrawler } from './pages/admin/AdminCrawler';
import { AdminLogs } from './pages/admin/AdminLogs';

// Error Fallback
import { ErrorState } from './components/common/ErrorState';
// Route Guards (RBAC)
import { ProtectedRoute } from './components/common/RouteGuard';
import { useAuth } from './context/AuthContext';

const AdminIndexRedirect: React.FC = () => {
  const { hasModuleAccess } = useAuth();
  const candidates = [
    { path: '/admin/dashboard', mod: 'SYS_DASHBOARD' },
    { path: '/admin/users', mod: 'USER_LIST' },
    { path: '/admin/roles', mod: 'USER_GROUPS' },
    { path: '/admin/functions', mod: 'USER_FUNCTIONS' },
    { path: '/admin/actions', mod: 'USER_ACTIONS' },
    { path: '/admin/activity-logs', mod: 'USER_ACTIVITY_LOGS' },
    { path: '/admin/services', mod: 'SYS_SERVICES' },
    { path: '/admin/crawler', mod: 'SYS_CRAWLER' },
    { path: '/admin/techzones', mod: 'CONTENT_TECHZONES' },
    { path: '/admin/posts', mod: 'CONTENT_POSTS' },
    { path: '/admin/tech-reports', mod: 'CONTENT_TECH_REPORTS' },
    { path: '/admin/reports', mod: 'CONTENT_USER_REPORTS' },
  ];
  const firstAllowed = candidates.find((c) => hasModuleAccess(c.mod))?.path || '/';
  return <Navigate to={firstAllowed} replace />;
};

export const App: React.FC = () => {
  return (
    <ThemeProvider>
      <AuthProvider>
        <ToastProvider>
          <ConfirmProvider>
            <BrowserRouter>
              <Routes>
          {/* Main App Shell Layout */}
          <Route element={<Layout />}>
            {/* Public / Dynamic RBAC Community & Analytics Routes */}
            <Route element={<ProtectedRoute allowGuest requiredModule="SOCIAL_NEWSFEED" />}>
              <Route path="/" element={<Newsfeed />} />
              <Route path="/trending" element={<Newsfeed />} />
              <Route path="/following" element={<Newsfeed />} />
              <Route path="/relevant" element={<Newsfeed />} />
              <Route path="/posts/:id" element={<PostDetail />} />
              <Route path="/techzones" element={<TechZones />} />
              <Route path="/techzones/:slug" element={<TechZones />} />
              <Route path="/leaderboard" element={<Leaderboard />} />
            </Route>

            <Route element={<ProtectedRoute allowGuest requiredPermission="SOCIAL_ANALYTICS.VIEW" />}>
              <Route path="/dashboard" element={<TechDashboard />} />
              <Route path="/analytics" element={<Navigate to="/dashboard" replace />} />
              <Route path="/analytics/repo-health" element={<RepoHealth />} />
              <Route path="/analytics/reports" element={<AnalyticsReports />} />
              <Route path="/analytics/reports/:id" element={<ReportDetail />} />
              <Route path="/reports/:id" element={<ReportDetail />} />
            </Route>

            <Route element={<ProtectedRoute allowGuest requiredPermission="SOCIAL_ANALYTICS.COMPARE" />}>
              <Route path="/analytics/compare" element={<TechCompare />} />
            </Route>

            <Route element={<ProtectedRoute allowGuest requiredPermission="SOCIAL_PROFILE.VIEW_PROFILE" />}>
              <Route path="/profile/:id" element={<PublicProfile />} />
            </Route>

            {/* Direct Auth Aliases */}
            <Route path="/login" element={<Navigate to="/auth/login" replace />} />
            <Route path="/register" element={<Navigate to="/auth/register" replace />} />
            <Route path="/auth/login" element={<Login />} />
            <Route path="/auth/register" element={<Register />} />
            <Route path="/auth/forgot-password" element={<ForgotPassword />} />

            {/* Authenticated Member / SocialMedia Routes */}
            <Route element={<ProtectedRoute requiredPermission="SOCIAL_POSTS.CREATE" />}>
              <Route path="/editor/new" element={<CreatePost />} />
            </Route>
            <Route element={<ProtectedRoute requiredPermission="SOCIAL_POSTS.UPDATE" />}>
              <Route path="/editor/edit/:id" element={<EditPost />} />
            </Route>
            <Route element={<ProtectedRoute requiredPermission="SOCIAL_INTERACTION.BOOKMARK" />}>
              <Route path="/bookmarks" element={<Bookmarks />} />
            </Route>
            <Route element={<ProtectedRoute requiredPermission="SOCIAL_PROFILE.NOTIFICATIONS" />}>
              <Route path="/notifications" element={<Notifications />} />
            </Route>
            <Route element={<ProtectedRoute allowedRoles={['Member', 'GithubDeveloper', 'Moderator', 'Admin']} />}>
              <Route path="/profile/me" element={<MyProfile />} />
            </Route>

            {/* Dynamic RBAC Admin Routes */}
            <Route element={<ProtectedRoute requiredModule="SYS_DASHBOARD" />}>
              <Route path="/admin/dashboard" element={<AdminDashboard />} />
            </Route>
            <Route element={<ProtectedRoute requiredModule="USER_GROUPS" />}>
              <Route path="/admin/roles" element={<AdminRoles />} />
            </Route>
            <Route element={<ProtectedRoute requiredModule="USER_FUNCTIONS" />}>
              <Route path="/admin/functions" element={<AdminFunctions />} />
            </Route>
            <Route element={<ProtectedRoute requiredModule="USER_ACTIONS" />}>
              <Route path="/admin/actions" element={<AdminActions />} />
            </Route>
            <Route element={<ProtectedRoute requiredModule="USER_LIST" />}>
              <Route path="/admin/users" element={<AdminUsers />} />
            </Route>
            <Route element={<ProtectedRoute requiredModule="USER_ACTIVITY_LOGS" />}>
              <Route path="/admin/activity-logs" element={<AdminActivityLogs />} />
            </Route>
            <Route element={<ProtectedRoute requiredModule="SYS_SERVICES" />}>
              <Route path="/admin/services" element={<AdminServices />} />
              <Route path="/admin/logs" element={<AdminLogs />} />
            </Route>
            <Route element={<ProtectedRoute requiredModule="SYS_CRAWLER" />}>
              <Route path="/admin/crawler" element={<AdminCrawler />} />
            </Route>
            <Route element={<ProtectedRoute requiredModule="CONTENT_TECHZONES" />}>
              <Route path="/admin/techzones" element={<AdminTechZones />} />
            </Route>
            <Route element={<ProtectedRoute requiredModule="CONTENT_POSTS" />}>
              <Route path="/admin/posts" element={<AdminPosts />} />
            </Route>
            <Route element={<ProtectedRoute requiredModule="CONTENT_TECH_REPORTS" />}>
              <Route path="/admin/tech-reports" element={<AdminTechReports />} />
            </Route>
            <Route element={<ProtectedRoute requiredModule="CONTENT_USER_REPORTS" />}>
              <Route path="/admin/reports" element={<AdminReports />} />
            </Route>
            <Route element={<ProtectedRoute allowedRoles={['Member', 'GithubDeveloper', 'Moderator', 'Admin']} />}>
              <Route path="/admin" element={<AdminIndexRedirect />} />
            </Route>

            {/* 404 Catch-All */}
            <Route
              path="*"
              element={
                <div className="py-12">
                  <ErrorState
                    code={404}
                    title="404 - Không tìm thấy trang"
                    message="Đường dẫn bạn yêu cầu không tồn tại hoặc đã được di chuyển."
                  />
                </div>
              }
            />
          </Route>
        </Routes>
      </BrowserRouter>
        </ConfirmProvider>
    </ToastProvider>
  </AuthProvider>
</ThemeProvider>
  );
};

export default App;
