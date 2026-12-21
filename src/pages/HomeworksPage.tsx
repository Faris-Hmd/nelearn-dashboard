import React, { useCallback, useEffect, useMemo, useState } from 'react';
import { Link, useSearchParams } from 'react-router-dom';
import {
  Archive,
  Calendar,
  Copy,
  Edit3,
  FileSpreadsheet,
  FileText,
  FolderOpen,
  Loader2,
  Plus,
  Printer,
  Send,
  Trash2,
  Users,
} from 'lucide-react';
import { LoadingBar, LoadingPanel } from '../components/LoadingIndicator';
import { useAuth } from '../context/AuthContext';
import { HomeworkModal } from '../components/HomeworkModal';
import { useRealtimeSync } from '../hooks/useRealtimeSync';
import { downloadXlsx, openPrintableReport } from '../lib/exportGrades';
import { callEdgeFunction, supabase } from '../lib/supabase';
import type {
  ChapterContentType,
  CourseRow,
  EnrolledStudentRow,
  HomeworkGroupMemberRow,
  HomeworkRow,
  HomeworkStatus,
  HomeworkSubmissionRow,
  StudentGradeRow,
} from '../lib/types';

const HOMEWORKS_TABLES = [
  { table: 'courses' },
  { table: 'course_doctors' },
  { table: 'homeworks' },
  { table: 'homework_submissions' },
];

export const HomeworksPage: React.FC = () => {
  const { isRTL, t } = useAuth();
  const [searchParams, setSearchParams] = useSearchParams();
  const initialCourseId = Number(searchParams.get('courseId') || 0);

  const [courses, setCourses] = useState<CourseRow[]>([]);
  const [homeworks, setHomeworks] = useState<HomeworkRow[]>([]);
  const [subCounts, setSubCounts] = useState<Record<number, number>>({});
  const [deletingId, setDeletingId] = useState<number | null>(null);
  const [publishingId, setPublishingId] = useState<number | null>(null);
  const [exportingFormat, setExportingFormat] = useState<'csv' | 'pdf' | null>(null);

  const [courseFilter, setCourseFilter] = useState<number>(initialCourseId);
  const [categoryFilter, setCategoryFilter] = useState<'all' | ChapterContentType>('all');
  const [statusFilter, setStatusFilter] = useState<'all' | HomeworkStatus>('all');
  const [showArchived, setShowArchived] = useState(false);
  const [modalOpen, setModalOpen] = useState(searchParams.get('new') === '1');
  const [editing, setEditing] = useState<HomeworkRow | null>(null);
  const [duplicateFrom, setDuplicateFrom] = useState<HomeworkRow | null>(null);

  const loadData = useCallback(async () => {
    const [cRes, hRes, sRes] = await Promise.all([
      supabase.from('courses').select('id, code, name, name_ar, description, credit_hours').order('code'),
      supabase.from('homeworks').select('*, courses(id, code, name, name_ar)').order('created_at', { ascending: false }),
      supabase.from('homework_submissions').select('homework_id'),
    ]);
    if (cRes.data) setCourses(cRes.data as CourseRow[]);
    if (hRes.data) setHomeworks(hRes.data as HomeworkRow[]);
    if (sRes.data) {
      const counts: Record<number, number> = {};
      for (const row of sRes.data) {
        const id = (row as { homework_id: number }).homework_id;
        counts[id] = (counts[id] ?? 0) + 1;
      }
      setSubCounts(counts);
    }
  }, []);

  const { loading, refreshing, refreshNow } = useRealtimeSync({
    channelKey: 'homeworks-live',
    tables: HOMEWORKS_TABLES,
    onLoad: loadData,
  });

  useEffect(() => {
    if (searchParams.get('new') === '1') {
      setEditing(null);
      setModalOpen(true);
      searchParams.delete('new');
      setSearchParams(searchParams, { replace: true });
    }
  }, [searchParams, setSearchParams]);

  const archivedCount = useMemo(
    () => homeworks.filter((hw) => Boolean(hw.is_archived)).length,
    [homeworks],
  );

  const filtered = useMemo(() => {
    return homeworks.filter((hw) => {
      if (!showArchived && hw.is_archived) return false;
      if (courseFilter && hw.course_id !== courseFilter) return false;
      if (categoryFilter !== 'all' && (hw.category ?? 'lecture') !== categoryFilter) return false;
      if (statusFilter !== 'all' && hw.status !== statusFilter) return false;
      return true;
    });
  }, [homeworks, showArchived, courseFilter, categoryFilter, statusFilter]);

  async function handlePublishDraft(hw: HomeworkRow) {
    if (new Date(hw.due_at).getTime() <= Date.now()) {
      setDuplicateFrom(null);
      setEditing(hw);
      setModalOpen(true);
      return;
    }
    setPublishingId(hw.id);
    try {
      const { error } = await supabase
        .from('homeworks')
        .update({ status: 'published', is_archived: false })
        .eq('id', hw.id);
      if (error) throw error;
      await callEdgeFunction('homework-notify', {
        action: 'publish_homework',
        homework_id: hw.id,
      }).catch(() => {});
      await refreshNow();
    } finally {
      setPublishingId(null);
    }
  }

  async function handleDelete(hw: HomeworkRow) {
    if (!window.confirm(t('deleteHwConfirm'))) return;
    setDeletingId(hw.id);
    try {
      const { error } = await supabase.from('homeworks').delete().eq('id', hw.id);
      if (error) {
        window.alert(error.message);
        return;
      }
      await refreshNow();
    } finally {
      setDeletingId(null);
    }
  }

  async function buildCourseMatrix(cId: number) {
    const course = courses.find((c) => c.id === cId);
    const courseHws = homeworks
      .filter((h) => h.course_id === cId && (showArchived || !h.is_archived))
      .sort((a, b) => new Date(a.due_at).getTime() - new Date(b.due_at).getTime());

    const { data: targets } = await supabase
      .from('course_targets')
      .select('cohorts(department_id, semester)')
      .eq('course_id', cId);

    const students: EnrolledStudentRow[] = [];
    const seen = new Set<string>();
    for (const tg of (targets ?? []) as unknown as Array<{
      cohorts: { department_id: number; semester: number } | null;
    }>) {
      if (!tg.cohorts) continue;
      const { data: studs } = await supabase
        .from('students')
        .select('student_id, full_name, department_id, semester, status')
        .eq('department_id', tg.cohorts.department_id)
        .eq('semester', tg.cohorts.semester)
        .eq('status', 'active');
      for (const s of (studs ?? []) as EnrolledStudentRow[]) {
        if (!seen.has(s.student_id)) {
          seen.add(s.student_id);
          students.push(s);
        }
      }
    }
    students.sort((a, b) => a.full_name.localeCompare(b.full_name));

    const hwIds = courseHws.map((h) => h.id);
    const [{ data: allSubs }, { data: allMems }, { data: allGrades }] = await Promise.all([
      hwIds.length
        ? supabase.from('homework_submissions').select('*').in('homework_id', hwIds)
        : Promise.resolve({ data: [] }),
      hwIds.length
        ? supabase.from('homework_group_members').select('*').in('homework_id', hwIds)
        : Promise.resolve({ data: [] }),
      supabase.from('student_grades').select('*').eq('course_id', cId).order('graded_at', { ascending: true }),
    ]);

    const subs = (allSubs ?? []) as HomeworkSubmissionRow[];
    const mems = (allMems ?? []) as HomeworkGroupMemberRow[];
    const grades = (allGrades ?? []) as StudentGradeRow[];

    const extraColumns: Array<{ key: string; label: string; rowsByStudent: Map<string, StudentGradeRow> }> = [];
    const extraColMap = new Map<string, { key: string; label: string; rowsByStudent: Map<string, StudentGradeRow> }>();
    for (const g of grades) {
      if (g.homework_id != null && hwIds.includes(g.homework_id)) continue;
      const baseTitle = isRTL ? g.title_ar || g.title : g.title;
      const isDeletedHw = g.homework_id == null && (g.grade_type === 'homework' || g.grade_type === 'lab' || g.grade_type === 'practice');
      const colKey = `${g.grade_type}:${g.homework_id ?? 'none'}:${g.title}:${g.term_label ?? ''}`;
      let col = extraColMap.get(colKey);
      if (!col) {
        const label = isDeletedHw
          ? `${baseTitle} (${isRTL ? 'واجب محذوف' : 'Deleted HW'})`
          : baseTitle;
        col = { key: colKey, label, rowsByStudent: new Map() };
        extraColMap.set(colKey, col);
        extraColumns.push(col);
      }
      col.rowsByStudent.set(g.student_id, g);
    }

    const headers = [
      'Student ID',
      'Full Name',
      ...courseHws.map((h) => (isRTL ? h.title_ar || h.title : h.title)),
      ...extraColumns.map((c) => c.label),
      'Submission %',
      'Total Score',
    ];

    const rows = students.map((st) => {
      let submittedCount = 0;
      let totalScore = 0;
      const cols = courseHws.map((h) => {
        const gradeRow = grades.find((g) => g.homework_id === h.id && g.student_id === st.student_id);
        const mem = mems.find((m) => m.homework_id === h.id && m.student_id === st.student_id);
        const sub =
          h.submission_mode === 'group'
            ? mem
              ? subs.find((s) => s.homework_id === h.id && s.group_id === mem.group_id)
              : undefined
            : subs.find((s) => s.homework_id === h.id && !s.group_id && s.student_id === st.student_id);
        if (sub) submittedCount++;
        if (h.grading_mode === 'score') {
          const eff =
            gradeRow?.score != null
              ? gradeRow.score
              : mem?.score_override != null
                ? mem.score_override
                : sub?.score;
          if (eff != null) {
            totalScore += Number(eff);
            return eff;
          }
          return sub ? 'Submitted' : '—';
        }
        const chk =
          gradeRow?.is_checked != null
            ? gradeRow.is_checked
            : mem?.checked_override != null
              ? mem.checked_override
              : sub?.is_checked;
        if (chk != null) return chk ? '✓' : '!';
        return sub ? 'Submitted' : '—';
      });
      const extraVals = extraColumns.map((c) => {
        const g = c.rowsByStudent.get(st.student_id);
        if (!g) return '—';
        if (g.grading_mode === 'score') {
          if (g.score != null) {
            totalScore += Number(g.score);
            return g.score;
          }
          return '—';
        }
        return g.is_checked == null ? '—' : g.is_checked ? '✓' : '!';
      });
      const pct = courseHws.length > 0 ? Math.round((submittedCount / courseHws.length) * 100) : 0;
      return [st.student_id, st.full_name, ...cols, ...extraVals, `${pct}%`, totalScore];
    });

    return { course, courseHws, headers, rows };
  }

  async function handleExportCourseMatrix(format: 'csv' | 'pdf') {
    if (!courseFilter || exportingFormat) return;
    setExportingFormat(format);
    try {
      const { course, courseHws, headers, rows } = await buildCourseMatrix(courseFilter);
      if (!course) return;
      if (format === 'csv') {
        downloadXlsx({
          filename: `${course.code}_all_homeworks_matrix.xlsx`,
          sheetName: `${course.code}_Grades`,
          headers,
          rows,
          isRTL,
        });
      } else {
        openPrintableReport({
          title: `${course.code} — ${isRTL ? course.name_ar || course.name : course.name}`,
          subtitle: `${courseHws.length} ${t('navHomeworks')}`,
          stats: [
            { label: t('navHomeworks'), value: courseHws.length },
            { label: t('submissionsLabel'), value: rows.length },
          ],
          headers,
          rows,
          isRTL,
        });
      }
    } finally {
      setExportingFormat(null);
    }
  }

  return (
    <div className="space-y-5">
      <LoadingBar active={loading || refreshing || exportingFormat !== null} />

      <div className="flex items-start sm:items-center justify-between gap-3">
        <h1 className="text-xl sm:text-2xl font-extrabold text-[#1A1A1A] min-w-0 flex-1">{t('navHomeworks')}</h1>
        <button
          onClick={() => {
            setEditing(null);
            setModalOpen(true);
          }}
          disabled={courses.length === 0}
          className="inline-flex items-center gap-1.5 px-3.5 h-10 rounded-xl bg-[#C46339] hover:bg-[#b0552f] disabled:opacity-50 text-white text-xs sm:text-sm font-bold shadow-sm cursor-pointer shrink-0 whitespace-nowrap"
        >
          <Plus className="w-4 h-4 shrink-0" />
          {t('createHomework')}
        </button>
      </div>

      {/* Filters */}
      <div className="bg-white rounded-2xl border border-[#E6DDD2] p-4 flex flex-wrap items-end gap-3">
        <div className="w-full sm:w-auto">
          <label className="block text-[11px] font-bold text-[#5F5A54] mb-1">
            {t('courseLabel')}
          </label>
          <select
            value={courseFilter}
            onChange={(e) => setCourseFilter(Number(e.target.value))}
            className="w-full sm:w-auto px-3.5 py-2 rounded-xl border border-[#E6DDD2] bg-[#FAF7F2]/60 text-sm font-bold"
          >
            <option value={0}>{t('allCourses')}</option>
            {courses.map((c) => (
              <option key={c.id} value={c.id}>
                {c.code} — {isRTL ? c.name_ar || c.name : c.name}
              </option>
            ))}
          </select>
        </div>

        <div className="flex flex-wrap gap-1.5">
          {(['all', 'lecture', 'lab', 'practice'] as const).map((ct) => (
            <button
              key={ct}
              onClick={() => setCategoryFilter(ct)}
              className={`px-3 py-1.5 rounded-full text-xs font-bold cursor-pointer transition-colors ${
                categoryFilter === ct
                  ? 'bg-[#C46339] text-white'
                  : 'bg-[#FAF7F2] text-[#5F5A54] hover:bg-[#F6ECE4]'
              }`}
            >
              {ct === 'all'
                ? t('allContentTypes')
                : ct === 'lecture'
                  ? t('chapterTypeLecture')
                  : ct === 'lab'
                    ? t('chapterTypeLab')
                    : t('chapterTypePractice')}
            </button>
          ))}
        </div>

        <div className="flex flex-wrap gap-1.5">
          {(['all', 'published', 'draft', 'closed'] as const).map((st) => (
            <button
              key={st}
              onClick={() => setStatusFilter(st)}
              className={`px-3 py-1.5 rounded-full text-xs font-bold cursor-pointer transition-colors ${
                statusFilter === st
                  ? 'bg-[#1B1B1B] text-white'
                  : 'bg-[#FAF7F2] text-[#5F5A54] hover:bg-[#F6ECE4]'
              }`}
            >
              {st === 'all'
                ? t('statusAll')
                : st === 'published'
                  ? t('statusPublished')
                  : st === 'draft'
                    ? t('statusDraft')
                    : t('statusClosed')}
            </button>
          ))}
          {archivedCount > 0 && (
            <button
              type="button"
              onClick={() => setShowArchived((v) => !v)}
              className={`inline-flex items-center gap-1.5 px-3 py-1.5 rounded-full text-xs font-bold cursor-pointer transition-colors ${
                showArchived
                  ? 'bg-[#1B1B1B] text-white'
                  : 'bg-[#FAF7F2] text-[#5F5A54] hover:bg-[#F6ECE4]'
              }`}
            >
              <Archive className="w-3 h-3" />
              <span>{isRTL ? `المؤرشفة (${archivedCount})` : `Archived (${archivedCount})`}</span>
            </button>
          )}
        </div>

        {courseFilter > 0 && (
          <div className="ms-auto flex items-center gap-2">
            <button
              onClick={() => handleExportCourseMatrix('csv')}
              disabled={exportingFormat !== null}
              className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-xl border border-[#E6DDD2] bg-white text-xs font-bold cursor-pointer disabled:opacity-60"
            >
              {exportingFormat === 'csv' ? (
                <Loader2 className="w-3.5 h-3.5 animate-spin text-[#00A450]" />
              ) : (
                <FileSpreadsheet className="w-3.5 h-3.5 text-[#00A450]" />
              )}
              {exportingFormat === 'csv' ? t('exporting') : t('exportCsv')}
            </button>
            <button
              onClick={() => handleExportCourseMatrix('pdf')}
              disabled={exportingFormat !== null}
              className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-xl bg-[#1B1B1B] text-white text-xs font-bold cursor-pointer disabled:opacity-60"
            >
              {exportingFormat === 'pdf' ? (
                <Loader2 className="w-3.5 h-3.5 animate-spin text-[#E59F52]" />
              ) : (
                <Printer className="w-3.5 h-3.5 text-[#E59F52]" />
              )}
              {exportingFormat === 'pdf' ? t('exporting') : t('exportPdf')}
            </button>
          </div>
        )}
      </div>

      {/* List */}
      {loading ? (
        <LoadingPanel />
      ) : filtered.length === 0 ? (
        <div className="bg-white rounded-2xl border border-[#E6DDD2] p-12 text-center space-y-2">
          <FolderOpen className="w-10 h-10 text-[#5F5A54]/60 mx-auto" />
          <p className="text-sm font-bold text-[#5F5A54]">{t('noHomeworks')}</p>
        </div>
      ) : (
        <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
          {filtered.map((hw) => {
            const count = subCounts[hw.id] ?? 0;
            const pastDue = new Date(hw.due_at).getTime() < Date.now();
            return (
              <div
                key={hw.id}
                className="bg-white rounded-2xl border border-[#E6DDD2] p-5 flex flex-col justify-between gap-4 hover:border-[#D08030] transition-colors"
              >
                <div className="space-y-2.5">
                  <div className="flex flex-wrap items-center justify-between gap-2">
                    <div className="flex items-center gap-2">
                      <span className="text-xs font-extrabold px-2.5 py-0.5 rounded-full bg-[#FDF3E4] text-[#D08030]">
                        {hw.courses?.code}
                      </span>
                      <span
                        className={`text-[11px] font-bold px-2.5 py-0.5 rounded-full ${
                          (hw.category ?? 'lecture') === 'lab'
                            ? 'bg-[#E3F2FD] text-[#1565C0]'
                            : (hw.category ?? 'lecture') === 'practice'
                              ? 'bg-[#E6F7EE] text-[#00A450]'
                              : 'bg-[#F6ECE4] text-[#C46339]'
                        }`}
                      >
                        {(hw.category ?? 'lecture') === 'lab'
                          ? t('chapterTypeLab')
                          : (hw.category ?? 'lecture') === 'practice'
                            ? t('chapterTypePractice')
                            : t('chapterTypeLecture')}
                      </span>
                      <span
                        className={`text-[11px] font-bold px-2.5 py-0.5 rounded-full ${
                          hw.status === 'published'
                            ? 'bg-[#E6F7EE] text-[#00A450]'
                            : hw.status === 'draft'
                              ? 'bg-[#FFF4E0] text-[#8D5500]'
                              : 'bg-[#FDECEC] text-[#C62828]'
                        }`}
                      >
                        {hw.status === 'published'
                          ? t('statusPublished')
                          : hw.status === 'draft'
                            ? t('statusDraft')
                            : t('statusClosed')}
                      </span>
                      {hw.is_archived && (
                        <span className="inline-flex items-center gap-1 text-[11px] font-bold px-2 py-0.5 rounded-full bg-[#FAF7F2] border border-[#E6DDD2] text-[#5F5A54]">
                          <Archive className="w-3 h-3" />
                          {hw.term_label || (isRTL ? 'مؤرشف' : 'Archived')}
                        </span>
                      )}
                      {hw.submission_mode === 'group' && (
                        <span className="inline-flex items-center gap-1 text-[11px] font-bold px-2 py-0.5 rounded-full bg-[#F6ECE4] text-[#C46339]">
                          <Users className="w-3 h-3" />
                          {t('modeGroup')} ({hw.min_group_size}-{hw.max_group_size})
                        </span>
                      )}
                    </div>

                    <div className="flex items-center gap-1">
                      <button
                        onClick={() => {
                          setEditing(null);
                          setDuplicateFrom(hw);
                          setModalOpen(true);
                        }}
                        className="p-1.5 rounded-lg hover:bg-[#F6ECE4] text-[#C46339] cursor-pointer"
                        title={isRTL ? 'نسخ لفصل جديد' : 'Duplicate for new term'}
                      >
                        <Copy className="w-4 h-4" />
                      </button>
                      <button
                        onClick={() => {
                          setDuplicateFrom(null);
                          setEditing(hw);
                          setModalOpen(true);
                        }}
                        className="p-1.5 rounded-lg hover:bg-[#FAF7F2] text-[#5F5A54] cursor-pointer"
                        title={t('editHomework')}
                      >
                        <Edit3 className="w-4 h-4" />
                      </button>
                      <button
                        onClick={() => handleDelete(hw)}
                        disabled={deletingId === hw.id}
                        className="p-1.5 rounded-lg hover:bg-[#FDECEC] text-[#C62828] cursor-pointer disabled:opacity-50"
                        title={t('deleteHw')}
                      >
                        {deletingId === hw.id ? (
                          <Loader2 className="w-4 h-4 animate-spin" />
                        ) : (
                          <Trash2 className="w-4 h-4" />
                        )}
                      </button>
                    </div>
                  </div>

                  <h3 className="text-base font-extrabold text-[#1A1A1A]">
                    {isRTL ? hw.title_ar || hw.title : hw.title}
                  </h3>

                  {hw.description && (
                    <p className="text-xs text-[#5F5A54] line-clamp-2">{hw.description}</p>
                  )}

                  <div className="flex flex-wrap items-center gap-3 text-xs font-semibold text-[#5F5A54] pt-1">
                    <span className={`inline-flex items-center gap-1 ${pastDue ? 'text-[#C62828]' : ''}`}>
                      <Calendar className="w-3.5 h-3.5" />
                      {new Date(hw.due_at).toLocaleString(isRTL ? 'ar-EG' : 'en-US', {
                        dateStyle: 'medium',
                        timeStyle: 'short',
                      })}
                    </span>
                    <span className="inline-flex items-center gap-1">
                      <FileText className="w-3.5 h-3.5" />
                      {hw.allowed_extensions.join(', ').toUpperCase()} · ≤ {hw.max_size_mb} MB
                    </span>
                  </div>
                </div>

                <div className="pt-3 border-t border-[#E6DDD2] flex items-center justify-between gap-3">
                  <span className="text-xs font-extrabold text-[#1A1A1A]">
                    {count} {hw.submission_mode === 'group' ? t('teamsLabel') : t('submissionsLabel')}
                  </span>
                  <div className="flex items-center gap-2">
                    {hw.status === 'draft' && (
                      <button
                        type="button"
                        disabled={publishingId === hw.id}
                        onClick={() => void handlePublishDraft(hw)}
                        className="inline-flex items-center gap-1.5 px-3 py-2 rounded-xl bg-[#C46339] hover:bg-[#b0552f] disabled:opacity-60 text-white text-xs font-bold cursor-pointer transition-colors"
                      >
                        {publishingId === hw.id ? (
                          <Loader2 className="w-3.5 h-3.5 animate-spin" />
                        ) : (
                          <Send className="w-3.5 h-3.5" />
                        )}
                        <span>{isRTL ? 'نشر' : 'Publish'}</span>
                      </button>
                    )}
                    <Link
                      to={`/homeworks/${hw.id}`}
                      className="px-3.5 py-2 rounded-xl bg-[#1B1B1B] hover:bg-[#333] text-white text-xs font-bold transition-colors"
                    >
                      {t('openGrading')}
                    </Link>
                  </div>
                </div>
              </div>
            );
          })}
        </div>
      )}

      <HomeworkModal
        open={modalOpen}
        courses={courses}
        initialCourseId={courseFilter || undefined}
        editing={editing}
        duplicateFrom={duplicateFrom}
        onClose={() => {
          setModalOpen(false);
          setDuplicateFrom(null);
        }}
        onSaved={() => void refreshNow()}
      />
    </div>
  );
};
