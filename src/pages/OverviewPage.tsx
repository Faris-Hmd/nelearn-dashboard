import React, { useCallback, useState } from 'react';
import { Link } from 'react-router-dom';
import { BookOpen, CalendarClock, ClipboardList, Plus, Users } from 'lucide-react';
import { LoadingBar, LoadingSpinner, SyncStatusBadge } from '../components/LoadingIndicator';
import { useAuth } from '../context/AuthContext';
import { useRealtimeSync } from '../hooks/useRealtimeSync';
import { supabase } from '../lib/supabase';
import type { CourseRow, HomeworkRow } from '../lib/types';

const OVERVIEW_TABLES = [
  { table: 'courses' },
  { table: 'course_doctors' },
  { table: 'homeworks' },
];

export const OverviewPage: React.FC = () => {
  const { isRTL, t } = useAuth();
  const [courses, setCourses] = useState<CourseRow[]>([]);
  const [homeworks, setHomeworks] = useState<HomeworkRow[]>([]);

  const loadOverview = useCallback(async () => {
    const [cRes, hRes] = await Promise.all([
      supabase.from('courses').select('id, code, name, name_ar, description, credit_hours').order('code'),
      supabase
        .from('homeworks')
        .select('*, courses(id, code, name, name_ar)')
        .order('due_at', { ascending: true }),
    ]);
    if (cRes.data) setCourses(cRes.data as CourseRow[]);
    if (hRes.data) setHomeworks(hRes.data as HomeworkRow[]);
  }, []);

  const { loading, refreshing, realtimeStatus, refreshNow } = useRealtimeSync({
    channelKey: 'overview-live',
    tables: OVERVIEW_TABLES,
    onLoad: loadOverview,
  });

  const activeHws = homeworks.filter((h) => h.status === 'published');
  const upcomingHws = activeHws
    .filter((h) => new Date(h.due_at).getTime() >= Date.now())
    .slice(0, 5);

  return (
    <div className="space-y-6">
      <LoadingBar active={loading || refreshing} />

      <div className="flex flex-wrap items-center justify-between gap-3">
        <div>
          <h1 className="text-2xl font-extrabold text-[#1A1A1A]">{t('navOverview')}</h1>
          <p className="text-sm text-[#5F5A54] mt-0.5">{t('portalSubtitle')}</p>
        </div>
        <div className="flex flex-wrap items-center gap-2.5">
          <SyncStatusBadge
            status={realtimeStatus}
            refreshing={refreshing}
            onRefresh={() => void refreshNow()}
          />
          <Link
            to="/homeworks?new=1"
            className="inline-flex items-center gap-2 px-4 py-2.5 rounded-xl bg-[#C46339] hover:bg-[#b0552f] text-white text-sm font-bold shadow-sm transition-colors"
          >
            <Plus className="w-4 h-4" />
            {t('createHomework')}
          </Link>
        </div>
      </div>

      {/* Stat Cards */}
      <div className="grid grid-cols-1 sm:grid-cols-3 gap-4">
        <div className="bg-white rounded-2xl border border-[#E6DDD2] p-5 flex items-center gap-4">
          <div className="w-12 h-12 rounded-xl bg-[#FDF3E4] text-[#D08030] flex items-center justify-center">
            <BookOpen className="w-6 h-6" />
          </div>
          <div>
            <p className="text-xs font-bold text-[#5F5A54]">{t('assignedCourses')}</p>
            {loading ? (
              <div className="h-7 w-12 mt-1 rounded-lg bg-[#E6DDD2]/60 animate-pulse" />
            ) : (
              <p className="text-2xl font-extrabold text-[#1A1A1A]">{courses.length}</p>
            )}
          </div>
        </div>

        <div className="bg-white rounded-2xl border border-[#E6DDD2] p-5 flex items-center gap-4">
          <div className="w-12 h-12 rounded-xl bg-[#F6ECE4] text-[#C46339] flex items-center justify-center">
            <ClipboardList className="w-6 h-6" />
          </div>
          <div>
            <p className="text-xs font-bold text-[#5F5A54]">{t('activeHomeworks')}</p>
            {loading ? (
              <div className="h-7 w-12 mt-1 rounded-lg bg-[#E6DDD2]/60 animate-pulse" />
            ) : (
              <p className="text-2xl font-extrabold text-[#1A1A1A]">{activeHws.length}</p>
            )}
          </div>
        </div>

        <div className="bg-white rounded-2xl border border-[#E6DDD2] p-5 flex items-center gap-4">
          <div className="w-12 h-12 rounded-xl bg-[#E6F7EE] text-[#00A450] flex items-center justify-center">
            <CalendarClock className="w-6 h-6" />
          </div>
          <div>
            <p className="text-xs font-bold text-[#5F5A54]">{t('totalHomeworks')}</p>
            {loading ? (
              <div className="h-7 w-12 mt-1 rounded-lg bg-[#E6DDD2]/60 animate-pulse" />
            ) : (
              <p className="text-2xl font-extrabold text-[#1A1A1A]">{homeworks.length}</p>
            )}
          </div>
        </div>
      </div>

      {/* Assigned Courses */}
      <div className="bg-white rounded-2xl border border-[#E6DDD2] p-5 space-y-4">
        <h2 className="text-lg font-extrabold text-[#1A1A1A]">{t('assignedCourses')}</h2>
        {loading ? (
          <div className="py-8 flex justify-center">
            <LoadingSpinner size="md" label={t('loadingData')} />
          </div>
        ) : courses.length === 0 ? (
          <p className="text-sm text-[#5F5A54] py-4">{t('noCourses')}</p>
        ) : (
          <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-3 gap-3">
            {courses.map((c) => {
              const count = homeworks.filter((h) => h.course_id === c.id).length;
              return (
                <Link
                  key={c.id}
                  to={`/homeworks?courseId=${c.id}`}
                  className="rounded-xl border border-[#E6DDD2] hover:border-[#C46339] bg-[#FAF7F2]/50 p-4 transition-colors block"
                >
                  <div className="flex items-center justify-between gap-2">
                    <span className="text-xs font-extrabold px-2.5 py-0.5 rounded-full bg-[#FDF3E4] text-[#D08030]">
                      {c.code}
                    </span>
                    <span className="text-xs font-bold text-[#5F5A54]">
                      {count} {t('navHomeworks')}
                    </span>
                  </div>
                  <p className="font-extrabold text-[#1A1A1A] mt-2">
                    {isRTL ? c.name_ar || c.name : c.name}
                  </p>
                  {c.description && (
                    <p className="text-xs text-[#5F5A54] mt-1 line-clamp-2">{c.description}</p>
                  )}
                </Link>
              );
            })}
          </div>
        )}
      </div>

      {/* Upcoming Deadlines */}
      <div className="bg-white rounded-2xl border border-[#E6DDD2] p-5 space-y-3">
        <h2 className="text-lg font-extrabold text-[#1A1A1A]">{t('upcomingDeadlines')}</h2>
        {loading ? (
          <div className="py-6 flex justify-center">
            <LoadingSpinner size="sm" label={t('loadingData')} />
          </div>
        ) : upcomingHws.length === 0 ? (
          <p className="text-sm text-[#5F5A54] py-3">{t('noHomeworks')}</p>
        ) : (
          <div className="divide-y divide-[#E6DDD2]">
            {upcomingHws.map((hw) => (
              <Link
                key={hw.id}
                to={`/homeworks/${hw.id}`}
                className="py-3 flex flex-wrap items-center justify-between gap-3 hover:bg-[#FAF7F2]/70 px-2 rounded-lg transition-colors"
              >
                <div className="min-w-0">
                  <div className="flex items-center gap-2">
                    <span className="text-xs font-extrabold text-[#C46339]">
                      {hw.courses?.code}
                    </span>
                    <span className="font-bold text-[#1A1A1A] truncate">
                      {isRTL ? hw.title_ar || hw.title : hw.title}
                    </span>
                    {hw.submission_mode === 'group' && (
                      <span className="inline-flex items-center gap-1 text-[11px] font-bold px-2 py-0.5 rounded-full bg-[#F6ECE4] text-[#C46339]">
                        <Users className="w-3 h-3" />
                        {hw.min_group_size}-{hw.max_group_size}
                      </span>
                    )}
                  </div>
                </div>
                <span className="text-xs font-bold text-[#5F5A54]">
                  {new Date(hw.due_at).toLocaleString(isRTL ? 'ar-EG' : 'en-US', {
                    dateStyle: 'medium',
                    timeStyle: 'short',
                  })}
                </span>
              </Link>
            ))}
          </div>
        )}
      </div>
    </div>
  );
};
