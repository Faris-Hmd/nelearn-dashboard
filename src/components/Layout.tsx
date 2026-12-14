import React, { useState } from 'react';
import { NavLink, Outlet } from 'react-router-dom';
import {
  BookOpen,
  Building2,
  CalendarRange,
  ClipboardList,
  FolderUp,
  Globe,
  GraduationCap,
  Layers,
  LayoutDashboard,
  LogOut,
  Menu,
  ShieldCheck,
  X,
} from 'lucide-react';
import { useAuth } from '../context/AuthContext';
import { NelearnLogo } from './NelearnLogo';

export const Layout: React.FC = () => {
  const { roleInfo, t, toggleLang, signOut } = useAuth();
  const [mobileOpen, setMobileOpen] = useState(false);

  const navItems = [
    { to: '/', label: t('navOverview'), icon: LayoutDashboard, end: true },
    { to: '/courses', label: t('navCourseMaterials'), icon: FolderUp, end: false },
    { to: '/homeworks', label: t('navHomeworks'), icon: ClipboardList, end: false },
    ...(roleInfo?.role === 'admin'
      ? [
          { to: '/admin/courses', label: t('navAdminCourses'), icon: BookOpen, end: false },
          { to: '/admin/semesters', label: t('navAdminSemesters'), icon: CalendarRange, end: false },
          { to: '/admin/batches', label: t('navAdminBatches'), icon: Layers, end: false },
          { to: '/admin/departments', label: t('navAdminDepartments'), icon: Building2, end: false },
          { to: '/admin/students', label: t('navAdminStudents'), icon: GraduationCap, end: false },
          { to: '/admin/doctors', label: t('navAdminDoctors'), icon: ShieldCheck, end: false },
        ]
      : []),
  ];

  const displayName = roleInfo?.title
    ? `${roleInfo.title} ${roleInfo.fullName}`
    : roleInfo?.fullName ?? '';

  const avatarChar = (roleInfo?.fullName || roleInfo?.email || 'N').trim().charAt(0).toUpperCase();

  const SidebarContent = () => (
    <div className="flex flex-col h-full bg-[#1B1B1B] text-white">
      <div className="relative px-4 py-5 border-b-[3px] border-[#D08030] flex items-center justify-center">
        <NelearnLogo size="sm" variant="dark" subtitle={t('portalSubtitle')} />
        <button
          onClick={() => setMobileOpen(false)}
          className="lg:hidden absolute top-3 end-3 p-1.5 rounded-lg hover:bg-white/10"
          aria-label="Close menu"
        >
          <X className="w-5 h-5" />
        </button>
      </div>

      <div className="px-3.5 py-3 border-b border-white/10">
        <div className="rounded-xl bg-white/[0.06] px-3 py-2.5 border border-white/10 flex items-center gap-3">
          <div
            className={`w-9 h-9 rounded-xl flex items-center justify-center text-sm font-extrabold shrink-0 ${
              roleInfo?.role === 'admin'
                ? 'bg-[#D08030]/20 text-[#E59F52] border border-[#D08030]/35'
                : 'bg-[#C46339]/25 text-[#F6ECE4] border border-[#C46339]/40'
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
              {roleInfo?.role === 'admin' ? t('roleAdmin') : t('roleDoctor')}
            </p>
            <p className="text-sm font-extrabold text-white truncate mt-0.5">{displayName}</p>
          </div>
        </div>
      </div>

      <nav className="flex-1 p-3 space-y-1">
        {navItems.map((item) => {
          const Icon = item.icon;
          return (
            <NavLink
              key={item.to}
              to={item.to}
              end={item.end}
              onClick={() => setMobileOpen(false)}
              className={({ isActive }) =>
                `flex items-center gap-3 px-3.5 py-2.5 rounded-xl text-sm font-bold transition-colors ${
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
      </nav>

      <div className="p-3 border-t border-white/10 space-y-1.5">
        <button
          onClick={toggleLang}
          className="w-full flex items-center gap-3 px-3.5 py-2 rounded-xl text-sm font-semibold text-white/80 hover:bg-white/10 hover:text-white transition-colors cursor-pointer"
        >
          <Globe className="w-4 h-4" />
          <span>{t('switchLang')}</span>
        </button>
        <button
          onClick={signOut}
          className="w-full flex items-center gap-3 px-3.5 py-2 rounded-xl text-sm font-semibold text-red-300 hover:bg-red-500/15 transition-colors cursor-pointer"
        >
          <LogOut className="w-4 h-4" />
          <span>{t('signOut')}</span>
        </button>
      </div>
    </div>
  );

  return (
    <div className="min-h-screen flex bg-[#FAF7F2]">
      {/* Desktop Sidebar */}
      <aside className="hidden lg:block w-64 shrink-0 no-print">
        <div className="sticky top-0 h-screen">
          <SidebarContent />
        </div>
      </aside>

      {/* Mobile Drawer */}
      {mobileOpen && (
        <div className="fixed inset-0 z-50 lg:hidden flex no-print">
          <div className="w-72 max-w-[85vw] h-full shadow-2xl">
            <SidebarContent />
          </div>
          <div className="flex-1 bg-black/50" onClick={() => setMobileOpen(false)} />
        </div>
      )}

      {/* Main Content */}
      <div className="flex-1 min-w-0 flex flex-col">
        <header className="lg:hidden bg-[#1B1B1B] text-white px-4 py-3 border-b-[3px] border-[#D08030] flex items-center justify-between no-print">
          <button
            onClick={() => setMobileOpen(true)}
            className="p-2 rounded-lg hover:bg-white/10"
            aria-label="Open menu"
          >
            <Menu className="w-5 h-5" />
          </button>
          <NelearnLogo size="sm" variant="dark" />
          <button
            onClick={toggleLang}
            className="text-xs font-bold px-2.5 py-1 rounded-full bg-white/10"
          >
            {t('switchLang')}
          </button>
        </header>

        <main className="flex-1 p-4 sm:p-6 lg:p-8 max-w-7xl w-full mx-auto">
          <Outlet />
        </main>
      </div>
    </div>
  );
};
