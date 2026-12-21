import React, { Suspense, lazy } from 'react';
import { BrowserRouter, Navigate, Route, Routes } from 'react-router-dom';
import { AuthProvider, useAuth } from './context/AuthContext';
import { Layout } from './components/Layout';
import { LoginPage } from './pages/LoginPage';

const OverviewPage = lazy(() => import('./pages/OverviewPage').then((m) => ({ default: m.OverviewPage })));
const CourseMaterialsPage = lazy(() => import('./pages/CourseMaterialsPage').then((m) => ({ default: m.CourseMaterialsPage })));
const HomeworksPage = lazy(() => import('./pages/HomeworksPage').then((m) => ({ default: m.HomeworksPage })));
const HomeworkDetailPage = lazy(() => import('./pages/HomeworkDetailPage').then((m) => ({ default: m.HomeworkDetailPage })));
const AdminDoctorsPage = lazy(() => import('./pages/AdminDoctorsPage').then((m) => ({ default: m.AdminDoctorsPage })));
const AdminCoursesPage = lazy(() => import('./pages/AdminCoursesPage').then((m) => ({ default: m.AdminCoursesPage })));
const AdminDepartmentsPage = lazy(() => import('./pages/AdminDepartmentsPage').then((m) => ({ default: m.AdminDepartmentsPage })));
const AdminStudentsPage = lazy(() => import('./pages/AdminStudentsPage').then((m) => ({ default: m.AdminStudentsPage })));
const AdminGraduatesPage = lazy(() => import('./pages/AdminGraduatesPage').then((m) => ({ default: m.AdminGraduatesPage })));
const AdminRoomsPage = lazy(() => import('./pages/AdminRoomsPage').then((m) => ({ default: m.AdminRoomsPage })));
const AdminCohortsPage = lazy(() => import('./pages/AdminCohortsPage').then((m) => ({ default: m.AdminCohortsPage })));
const AdminTimetablePage = lazy(() => import('./pages/AdminTimetablePage').then((m) => ({ default: m.AdminTimetablePage })));
const AdminTimetableSettingsPage = lazy(() =>
  import('./pages/AdminTimetableSettingsPage').then((m) => ({ default: m.AdminTimetableSettingsPage })),
);
const LeaderStudentsPage = lazy(() =>
  import('./pages/LeaderStudentsPage').then((m) => ({ default: m.LeaderStudentsPage })),
);
const LeaderTimetablePage = lazy(() =>
  import('./pages/LeaderTimetablePage').then((m) => ({ default: m.LeaderTimetablePage })),
);
const ProfilePage = lazy(() =>
  import('./pages/ProfilePage').then((m) => ({ default: m.ProfilePage })),
);

const PageSpinner = () => (
  <div className="py-16 flex items-center justify-center">
    <div className="w-8 h-8 rounded-full border-4 border-[#E6DDD2] border-t-[#C46339] animate-spin" />
  </div>
);

const AppRoutes: React.FC = () => {
  const { loading, roleInfo } = useAuth();

  if (loading) {
    return (
      <div className="min-h-screen flex items-center justify-center bg-[#FAF7F2]">
        <div className="w-10 h-10 rounded-full border-4 border-[#E6DDD2] border-t-[#C46339] animate-spin" />
      </div>
    );
  }

  if (!roleInfo) {
    return <LoginPage />;
  }

  return (
    <Suspense fallback={<PageSpinner />}>
      <Routes>
        <Route element={<Layout />}>
          <Route path="/" element={<OverviewPage />} />
          <Route path="/courses" element={<CourseMaterialsPage />} />
          <Route path="/homeworks" element={<HomeworksPage />} />
          <Route path="/homeworks/:id" element={<HomeworkDetailPage />} />
          <Route path="/admin/doctors" element={<AdminDoctorsPage />} />
          <Route path="/admin/courses" element={<AdminCoursesPage />} />
          <Route path="/admin/departments" element={<AdminDepartmentsPage />} />
          <Route path="/admin/students" element={<AdminStudentsPage />} />
          <Route path="/admin/graduates" element={<AdminGraduatesPage />} />
          <Route path="/admin/rooms" element={<AdminRoomsPage />} />
          <Route path="/admin/cohorts" element={<AdminCohortsPage />} />
          <Route path="/admin/timetable" element={<AdminTimetablePage />} />
          <Route path="/admin/timetable-settings" element={<AdminTimetableSettingsPage />} />
          <Route path="/leader/students" element={<LeaderStudentsPage />} />
          <Route path="/leader/timetable" element={<LeaderTimetablePage />} />
          <Route path="/profile" element={<ProfilePage />} />
          <Route path="*" element={<Navigate to="/" replace />} />
        </Route>
      </Routes>
    </Suspense>
  );
};

export default function App() {
  return (
    <BrowserRouter>
      <AuthProvider>
        <AppRoutes />
      </AuthProvider>
    </BrowserRouter>
  );
}
