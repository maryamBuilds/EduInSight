import { Routes, Route, Navigate, Outlet, Link, useNavigate } from 'react-router-dom'
import {
  AuthLayout,
  MinimalLayout,
  StudentLayout,
  TeacherLayout,
  AdminLayout,
} from '@/components'
import { useAuth } from '@/context/AuthContext'
import type { UserRole } from '@/lib/types'
import { Loader2 } from 'lucide-react'
import Landing from '@/pages/Landing'
import Login from '@/pages/Login'
import Register from '@/pages/Register'
import ForgotPassword from '@/pages/ForgotPassword'
import ResetPassword from '@/pages/ResetPassword'
import ActivateTeacher from '@/pages/ActivateTeacher'
import SubmitFeedback from '@/pages/SubmitFeedback'
import StudentDashboard from '@/pages/student/StudentDashboard'
import MyFeedback from '@/pages/student/MyFeedback'
import FeedbackDetail from '@/pages/student/FeedbackDetail'
import UniversityUpdates from '@/pages/student/UniversityUpdates'
import StudentNotifications from '@/pages/student/StudentNotifications'
import StudentProfile from '@/pages/student/StudentProfile'
import TeacherDashboard from '@/pages/teacher/TeacherDashboard'
import AdminDashboard from '@/pages/admin/AdminDashboard'
import TeacherConcerns from '@/pages/admin/TeacherConcerns'
import Teachers from '@/pages/admin/Teachers'

// ---------------------------------------------------------------------------
// Helpers
// ---------------------------------------------------------------------------

/** Map each role to its dashboard root path. */
const ROLE_HOME: Record<UserRole, string> = {
  student: '/student',
  teacher: '/teacher',
  admin: '/admin',
}

/**
 * Full-screen loading spinner shown while the initial session is being
 * restored and the user's profile is being fetched.
 */
function AuthLoader() {
  return (
    <div className="flex min-h-screen items-center justify-center bg-ivory">
      <div className="flex flex-col items-center gap-4 text-navy">
        <Loader2 className="h-8 w-8 animate-spin" aria-hidden="true" />
        <p className="text-sm text-muted">Loading EduInSight…</p>
      </div>
    </div>
  )
}

// ---------------------------------------------------------------------------
// ProtectedRoute — requires authentication + active profile
// ---------------------------------------------------------------------------

function ProtectedRoute({ children }: { children: React.ReactNode }) {
  const { user, profile, loading } = useAuth()

  if (loading) return <AuthLoader />

  if (!user || !profile) {
    return <Navigate to="/login" replace />
  }

  if (!profile.is_active) {
    return <Navigate to="/unauthorized" replace />
  }

  return <>{children}</>
}

/**
 * Wrapper that nests a ProtectedRoute around a layout Outlet.
 */
function ProtectedLayout() {
  return (
    <ProtectedRoute>
      <Outlet />
    </ProtectedRoute>
  )
}

// ---------------------------------------------------------------------------
// RoleGuard — restricts a route group to a specific role
// ---------------------------------------------------------------------------

function RoleGuard({ allowedRole }: { allowedRole: UserRole }) {
  const { profile } = useAuth()

  if (!profile) return null // Should not happen inside ProtectedRoute

  if (profile.role !== allowedRole) {
    return <Navigate to="/unauthorized" replace />
  }

  return <Outlet />
}

// ---------------------------------------------------------------------------
// RedirectIfAuth — sends authenticated users to their dashboard
// ---------------------------------------------------------------------------

function RedirectIfAuth() {
  const { profile, loading } = useAuth()

  if (loading) return <AuthLoader />

  if (profile) {
    return <Navigate to={ROLE_HOME[profile.role]} replace />
  }

  return <Outlet />
}

// ---------------------------------------------------------------------------
// SmartRoot — "/" redirects to the user's role dashboard or shows the landing page
// ---------------------------------------------------------------------------

function SmartRoot() {
  const { profile, loading } = useAuth()

  if (loading) return <AuthLoader />

  if (profile) {
    return <Navigate to={ROLE_HOME[profile.role]} replace />
  }

  return <Landing />
}

// ---------------------------------------------------------------------------
// Unauthorised page content
// ---------------------------------------------------------------------------

function UnauthorizedPage() {
  const { profile, logout } = useAuth()
  const navigate = useNavigate()

  const handleLogout = async () => {
    await logout()
    navigate('/login', { replace: true })
  }

  return (
    <div>
      <h2 className="mb-3 text-2xl font-bold text-navy">Unauthorised Access</h2>
      <p className="mb-6 text-muted">
        {profile
          ? `Your account role (${profile.role}) does not have access to this page.`
          : 'You do not have permission to view this page.'}
      </p>
      <div className="flex items-center justify-center gap-3">
        {profile && (
          <button
            onClick={() => navigate(ROLE_HOME[profile.role], { replace: true })}
            className="rounded-[9px] bg-teal px-6 py-3 font-bold text-white shadow-[0_8px_20px_rgba(42,157,143,0.22)] transition-all hover:-translate-y-px hover:bg-teal-dark"
          >
            Go to Dashboard
          </button>
        )}
        <button
          onClick={handleLogout}
          className="rounded-[9px] border border-border bg-white px-6 py-3 font-semibold text-text transition-colors hover:bg-gray-50"
        >
          Sign Out
        </button>
      </div>
    </div>
  )
}

// ---------------------------------------------------------------------------
// Not found page: explains the problem and offers a way back
// ---------------------------------------------------------------------------

function NotFoundPage() {
  return (
    <div>
      <h2 className="mb-3 text-2xl font-bold text-navy">Page not found</h2>
      <p className="mb-6 text-muted">
        This link may be old or mistyped. Go back to EduInSight to continue.
      </p>
      <Link
        to="/"
        className="inline-flex rounded-[9px] bg-teal px-6 py-3 font-bold text-white shadow-[0_8px_20px_rgba(42,157,143,0.22)] transition-all hover:-translate-y-px hover:bg-teal-dark"
      >
        Go to home
      </Link>
    </div>
  )
}

// ---------------------------------------------------------------------------
// App — route tree
// ---------------------------------------------------------------------------

export default function App() {
  return (
    <Routes>
      {/* ── Root: redirect to role dashboard or show the public landing page ── */}
      <Route path="/" element={<SmartRoot />} />

      {/* ── Public auth routes (redirect if already logged in) ── */}
      <Route element={<RedirectIfAuth />}>
        <Route element={<AuthLayout />}>
          <Route path="/login" element={<Login />} />
          <Route path="/register" element={<Register />} />
          <Route path="/forgot-password" element={<ForgotPassword />} />
          <Route path="/activate-teacher" element={<ActivateTeacher />} />
        </Route>
      </Route>

      {/* Recovery must remain reachable while Supabase has signed the user in. */}
      <Route element={<AuthLayout />}>
        <Route path="/reset-password" element={<ResetPassword />} />
      </Route>

      {/* ── Minimal routes (no sidebar) ── */}
      <Route element={<MinimalLayout />}>
        <Route path="/unauthorized" element={<UnauthorizedPage />} />
        <Route path="*" element={<NotFoundPage />} />
      </Route>

      {/* ── Student routes ── */}
      <Route element={<ProtectedLayout />}>
        <Route element={<RoleGuard allowedRole="student" />}>
          <Route element={<StudentLayout />}>
            <Route path="/student" element={<StudentDashboard />} />
            <Route path="/student/submit" element={<SubmitFeedback />} />
            <Route path="/student/feedback" element={<MyFeedback />} />
            <Route path="/student/feedback/:id" element={<FeedbackDetail />} />
            <Route path="/student/updates" element={<UniversityUpdates />} />
            <Route path="/student/notifications" element={<StudentNotifications />} />
            <Route path="/student/profile" element={<StudentProfile />} />
          </Route>
        </Route>
      </Route>

      {/* ── Teacher routes ── */}
      <Route element={<ProtectedLayout />}>
        <Route element={<RoleGuard allowedRole="teacher" />}>
          <Route element={<TeacherLayout />}>
            <Route path="/teacher" element={<TeacherDashboard view="overview" />} />
            <Route path="/teacher/insights" element={<TeacherDashboard view="insights" />} />
            <Route path="/teacher/feedback" element={<TeacherDashboard view="feedback" />} />
            <Route path="/teacher/actions" element={<TeacherDashboard view="actions" />} />
            <Route path="/teacher/reports" element={<TeacherDashboard view="reports" />} />
            <Route path="/teacher/profile" element={<StudentProfile />} />
          </Route>
        </Route>
      </Route>

      {/* ── Admin routes ── */}
      <Route element={<ProtectedLayout />}>
        <Route element={<RoleGuard allowedRole="admin" />}>
          <Route element={<AdminLayout />}>
            <Route path="/admin" element={<AdminDashboard view="overview" />} />
            <Route path="/admin/issues" element={<AdminDashboard view="issues" />} />
            <Route path="/admin/teachers" element={<Teachers />} />
            <Route path="/admin/concerns" element={<TeacherConcerns />} />
            <Route path="/admin/departments" element={<AdminDashboard view="departments" />} />
            <Route path="/admin/actions" element={<AdminDashboard view="actions" />} />
            <Route path="/admin/updates" element={<AdminDashboard view="updates" />} />
            <Route path="/admin/reports" element={<AdminDashboard view="reports" />} />
            <Route path="/admin/profile" element={<StudentProfile />} />
          </Route>
        </Route>
      </Route>
    </Routes>
  )
}
