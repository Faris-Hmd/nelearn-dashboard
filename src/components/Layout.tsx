import React, { useState } from 'react';
import { Link, NavLink, Outlet } from 'react-router-dom';
import {
  Award,
  BookOpen,
  Building2,
  CalendarDays,
  ClipboardList,
  DoorOpen,
  FolderUp,
  Globe,
  GraduationCap,
  LayoutDashboard,
  LogOut,
  Menu,
  PanelLeftClose,
  PanelLeftOpen,
  Settings,
  ShieldCheck,
  Users,
  X,
} from 'lucide-react';
import { useAuth } from '../context/AuthContext';
import { NelearnLogo } from './NelearnLogo';

export const Layout: React.FC = () => {
  const { roleInfo, isRTL, t, toggleLang, signOut } = useAuth();
  const [mobileOpen, setMobileOpen] = useState(false);
  const [sidebarCollapsed, setSidebarCollapsed] = useState(false);

  const roleLabel =
    roleInfo?.role === 'admin'
      ? t('roleAdmin')
      : roleInfo?.role === 'cohort_leader'
        ? isRTL
          ? 'قائد الدفعة'
          : 'Cohort Leader'
        : t('roleDoctor');

  const navSections = [
    ...(roleInfo?.role === 'admin'
      ? [
          {
            id: 'overview',
            label: isRTL ? 'الرئيسية' : 'General',
            items: [
              { to: '/', label: t('navOverview'), icon: LayoutDashboard, end: true },
            ],
          },
          {
            id: 'academic',
            label: isRTL ? 'الإعداد الأكاديمي' : 'Academic Setup',
            items: [
              { to: '/admin/departments', label: t('navAdminDepartments'), icon: Building2, end: false },
              { to: '/admin/cohorts', label: t('navAdminCohorts'), icon: Users, end: false },
              { to: '/admin/doctors', label: t('navAdminDoctors'), icon: ShieldCheck, end: false },
              { to: '/admin/courses', label: t('navAdminCourses'), icon: BookOpen, end: false },
            ],
          },
          {
            id: 'students',
            label: isRTL ? 'الطلاب' : 'Students',
            items: [
              { to: '/admin/students', label: t('navAdminStudents'), icon: GraduationCap, end: false },
              { to: '/admin/graduates', label: t('navAdminGraduates'), icon: Award, end: false },
            ],
          },
          {
            id: 'timetable',
            label: isRTL ? 'الجدول والقاعات' : 'Timetable & Facilities',
            items: [
              { to: '/admin/rooms', label: t('navAdminRooms'), icon: DoorOpen, end: false },
              { to: '/admin/timetable-settings', label: t('navAdminTimetableSettings'), icon: Settings, end: false },
              { to: '/admin/timetable', label: t('navAdminTimetable'), icon: CalendarDays, end: false },
            ],
          },
          {
            id: 'teaching',
            label: isRTL ? 'التدريس' : 'Teaching',
            items: [
              { to: '/courses', label: t('navCourseMaterials'), icon: FolderUp, end: false },
              { to: '/homeworks', label: t('navHomeworks'), icon: ClipboardList, end: false },
            ],
          },
        ]
      : roleInfo?.role === 'cohort_leader'
        ? [
            {
              id: 'leader',
              label: isRTL ? 'إدارة الدفعة' : 'My Cohort',
              items: [
                { to: '/', label: t('navOverview'), icon: LayoutDashboard, end: true },
                { to: '/leader/students', label: isRTL ? 'طلاب الدفعة' : 'Cohort Students', icon: GraduationCap, end: false },
                { to: '/leader/timetable', label: isRTL ? 'الجدول' : 'Timetable', icon: CalendarDays, end: false },
                { to: '/courses', label: t('navCourseMaterials'), icon: FolderUp, end: false },
                { to: '/homeworks', label: t('navHomeworks'), icon: ClipboardList, end: false },
              ],
            },
          ]
        : [
          {
            id: 'teaching',
            label: isRTL ? 'التدريس' : 'Teaching',
            items: [
              { to: '/', label: t('navOverview'), icon: LayoutDashboard, end: true },
              { to: '/courses', label: t('navCourseMaterials'), icon: FolderUp, end: false },
              { to: '/homeworks', label: t('navHomeworks'), icon: ClipboardList, end: false },
            ],
          },
        ]),
  ];

  const displayName = roleInfo?.title
    ? `${roleInfo.title} ${roleInfo.fullName}`
    : roleInfo?.fullName ?? '';

  const avatarChar = (roleInfo?.fullName || roleInfo?.email || 'N').trim().charAt(0).toUpperCase();

  const SidebarNav = () => (
    <nav className="flex-1 overflow-y-auto p-3 space-y-3">
      {navSections.map((section, idx) => (
        <div
          key={section.id}
          className={idx > 0 ? 'pt-2.5 border-t border-white/10 space-y-1' : 'space-y-1'}
        >
          <p className="px-3.5 pb-0.5 text-[10px] font-extrabold uppercase tracking-wider text-white/40">
            {section.label}
          </p>
          {section.items.map((item) => {
            const Icon = item.icon;
            return (
              <NavLink
                key={item.to}
                to={item.to}
                end={item.end}
                onClick={() => setMobileOpen(false)}
                className={({ isActive }) =>
                  `flex items-center gap-3 px-3.5 py-2 rounded-xl text-sm font-bold transition-colors ${
                    isActive
                      ? 'bg-[#C46339] text-white shadow-sm'
                      : 'text-white/75 hover:bg-white/10 hover:text-white'
                  }`
                }
              >
                <Icon className="w-4 h-4 shrink-0" />
                <span>{item.label}</span>
              </NavLink>
            );
          })}
        </div>
      ))}
    </nav>
  );

  return (
    <div className="min-h-screen flex flex-col bg-[#FAF7F2]">
      {/* Universal Sticky Top Navbar */}
      <header className="sticky top-0 z-40 h-[60px] bg-[#1B1B1B] text-white px-3 sm:px-5 border-b-[3px] border-[#D08030] flex items-center justify-between gap-3 no-print">
        <div className="flex items-center gap-2.5 min-w-0">
          <button
            onClick={() => setMobileOpen(true)}
            className="lg:hidden p-2 rounded-lg hover:bg-white/10 cursor-pointer"
            aria-label="Open menu"
          >
            <Menu className="w-5 h-5" />
          </button>
          <button
            onClick={() => setSidebarCollapsed((v) => !v)}
            className="hidden lg:inline-flex p-2 rounded-lg hover:bg-white/10 cursor-pointer"
            title={sidebarCollapsed ? (isRTL ? 'إظهار القائمة' : 'Expand sidebar') : (isRTL ? 'طي القائمة' : 'Collapse sidebar')}
            aria-label="Toggle sidebar"
          >
            {sidebarCollapsed ? <PanelLeftOpen className="w-5 h-5" /> : <PanelLeftClose className="w-5 h-5" />}
          </button>
          <NelearnLogo size="sm" variant="dark" />
        </div>

        <div className="flex items-center gap-3 sm:gap-4 shrink-0">
          <Link
            to="/profile"
            className="flex items-center gap-2 rounded-xl px-1.5 py-1 hover:bg-white/10 transition-colors"
            title={isRTL ? 'الملف الشخصي' : 'My Profile'}
          >
            <div
              className={`w-7 h-7 rounded-full flex items-center justify-center text-xs font-extrabold shrink-0 ${
                roleInfo?.role === 'admin'
                  ? 'bg-[#D08030]/20 text-[#E59F52]'
                  : 'bg-[#C46339]/25 text-[#F6ECE4]'
              }`}
            >
              {avatarChar}
            </div>
            <div className="hidden sm:block leading-tight min-w-0">
              <p className="text-xs font-extrabold text-white truncate max-w-[140px]">{displayName}</p>
              <p
                className={`text-[10px] font-bold truncate ${
                  roleInfo?.role === 'admin' ? 'text-[#E59F52]' : 'text-[#F0A382]'
                }`}
              >
                {roleLabel}
              </p>
            </div>
          </Link>

          <span className="h-5 w-px bg-white/15 hidden sm:inline-block" />

          <button
            onClick={toggleLang}
            className="inline-flex items-center gap-1.5 text-xs font-bold text-white/80 hover:text-white transition-colors cursor-pointer"
            title={t('switchLang')}
          >
            <Globe className="w-4 h-4" />
            <span className="hidden sm:inline">{t('switchLang')}</span>
          </button>

          <button
            onClick={signOut}
            className="inline-flex items-center gap-1.5 text-xs font-bold text-red-300 hover:text-red-200 transition-colors cursor-pointer"
            title={t('signOut')}
          >
            <LogOut className="w-4 h-4" />
            <span className="hidden md:inline">{t('signOut')}</span>
          </button>
        </div>
      </header>

      <div className="flex flex-1 min-w-0">
        {/* Desktop Sidebar */}
        {!sidebarCollapsed && (
          <aside className="hidden lg:block w-64 shrink-0 no-print">
            <div className="sticky top-[60px] h-[calc(100vh-60px)] flex flex-col bg-[#1B1B1B] text-white">
              <SidebarNav />
            </div>
          </aside>
        )}

        {/* Mobile Drawer */}
        <div
          className={`fixed inset-0 z-50 lg:hidden flex overflow-hidden no-print transition-opacity duration-200 ${
            mobileOpen ? 'opacity-100 pointer-events-auto' : 'opacity-0 pointer-events-none'
          }`}
          aria-hidden={!mobileOpen}
        >
          <div
            className="absolute inset-0 bg-black/50"
            onClick={() => setMobileOpen(false)}
          />
          <div
            className={`relative z-10 w-72 max-w-[85vw] h-full flex flex-col bg-[#1B1B1B] text-white transition-transform duration-200 ease-out ${
              mobileOpen
                ? 'translate-x-0 shadow-2xl'
                : isRTL
                  ? 'translate-x-full'
                  : '-translate-x-full'
            }`}
          >
            <div className="h-[60px] shrink-0 px-4 border-b-[3px] border-[#D08030] flex items-center justify-between">
              <NelearnLogo size="sm" variant="dark" />
              <button
                onClick={() => setMobileOpen(false)}
                className="p-1.5 rounded-lg hover:bg-white/10 cursor-pointer"
                aria-label="Close menu"
              >
                <X className="w-5 h-5" />
              </button>
            </div>

            <div className="px-4 py-3 border-b border-white/10 flex items-center gap-3">
              <Link
                to="/profile"
                onClick={() => setMobileOpen(false)}
                className="flex items-center gap-3 min-w-0 flex-1"
              >
                <div
                  className={`w-9 h-9 rounded-full flex items-center justify-center text-sm font-extrabold shrink-0 ${
                    roleInfo?.role === 'admin'
                      ? 'bg-[#D08030]/20 text-[#E59F52]'
                      : 'bg-[#C46339]/25 text-[#F6ECE4]'
                  }`}
                >
                  {avatarChar}
                </div>
                <div className="min-w-0 flex-1 leading-tight">
                  <p
                    className={`text-[11px] font-bold truncate ${
                      roleInfo?.role === 'admin' ? 'text-[#E59F52]' : 'text-[#F0A382]'
                    }`}
                  >
                    {roleLabel}
                  </p>
                  <p className="text-sm font-extrabold text-white truncate mt-0.5">{displayName}</p>
                </div>
              </Link>
              <button
                onClick={() => {
                  setMobileOpen(false);
                  void signOut();
                }}
                className="p-2 rounded-lg text-red-300 hover:bg-red-500/15 hover:text-red-200 transition-colors cursor-pointer shrink-0"
                title={t('signOut')}
                aria-label={t('signOut')}
              >
                <LogOut className="w-4 h-4" />
              </button>
            </div>

            <SidebarNav />
          </div>
        </div>

        {/* Main Content */}
        <main
          className={`flex-1 min-w-0 p-4 sm:p-6 w-full mx-auto ${
            sidebarCollapsed ? 'lg:p-4 max-w-full' : 'lg:p-8 max-w-7xl'
          }`}
        >
          <Outlet />
        </main>
      </div>
    </div>
  );
};
