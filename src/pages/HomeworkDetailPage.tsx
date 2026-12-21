import React, { useCallback, useEffect, useMemo, useState } from 'react';
import { Link, useParams } from 'react-router-dom';
import {
  ArrowLeft,
  ArrowRight,
  Bell,
  Check,
  CheckCircle2,
  Download,
  ExternalLink,
  FileSpreadsheet,
  Loader2,
  Lock,
  Printer,
  Search,
  Unlock,
  Users,
  Wand2,
} from 'lucide-react';
import {
  LoadingBar,
  LoadingPanel,
  LoadingSpinner,
} from '../components/LoadingIndicator';
import { useAuth } from '../context/AuthContext';
import { useRealtimeSync, type RealtimeTableWatch } from '../hooks/useRealtimeSync';
import { downloadXlsx, openPrintableReport } from '../lib/exportGrades';
import { formatBytes } from '../lib/i18n';
import { callEdgeFunction, getPublicPromptUrl, supabase } from '../lib/supabase';
import type {
  EnrolledStudentRow,
  HomeworkGroupMemberRow,
  HomeworkGroupRow,
  HomeworkRow,
  HomeworkSubmissionRow,
} from '../lib/types';

type FilterMode = 'all' | 'submitted' | 'missing' | 'late' | 'ungraded' | 'graded' | 'no_team';

interface GradingTargetItem {
  key: string;
  kind: 'student' | 'group' | 'unassigned';
  student?: EnrolledStudentRow;
  group?: HomeworkGroupRow;
  members: Array<HomeworkGroupMemberRow & { full_name: string }>;
  submission: HomeworkSubmissionRow | null;
}

export const HomeworkDetailPage: React.FC = () => {
  const { id } = useParams<{ id: string }>();
  const hwId = Number(id);
  const { isRTL, t } = useAuth();

  const [hw, setHw] = useState<HomeworkRow | null>(null);
  const [students, setStudents] = useState<EnrolledStudentRow[]>([]);
  const [groups, setGroups] = useState<HomeworkGroupRow[]>([]);
  const [members, setMembers] = useState<HomeworkGroupMemberRow[]>([]);
  const [submissions, setSubmissions] = useState<HomeworkSubmissionRow[]>([]);

  const [filter, setFilter] = useState<FilterMode>('all');
  const [search, setSearch] = useState('');
  const [selectedKey, setSelectedKey] = useState<string | null>(null);

  // Grading inspector state
  const [scoreInput, setScoreInput] = useState('');
  const [checkedInput, setCheckedInput] = useState<boolean>(true);
  const [feedbackInput, setFeedbackInput] = useState('');
  const [memberOverrides, setMemberOverrides] = useState<
    Record<string, { score: string; checked: '' | 'yes' | 'no'; feedback: string }>
  >({});

  // Preview state
  const [previewUrl, setPreviewUrl] = useState<string | null>(null);
  const [previewMime, setPreviewMime] = useState<string>('');
  const [previewErr, setPreviewErr] = useState<string | null>(null);
  const [previewLoading, setPreviewLoading] = useState(false);

  const [busyAction, setBusyAction] = useState(false);
  const [busyReminder, setBusyReminder] = useState(false);
  const [busyLockGroupId, setBusyLockGroupId] = useState<number | null>(null);
  const [toast, setToast] = useState<string | null>(null);

  function showToast(msg: string) {
    setToast(msg);
    setTimeout(() => setToast(null), 3000);
  }

  const loadAll = useCallback(async () => {
    if (!hwId) return;
    const { data: hwData } = await supabase
      .from('homeworks')
      .select('*, courses(id, code, name, name_ar)')
      .eq('id', hwId)
      .maybeSingle();

    const hwRow = (hwData as HomeworkRow) ?? null;
    setHw(hwRow);

    if (!hwRow) {
      return;
    }

    const [targetsRes, grpRes, memRes, subRes] = await Promise.all([
      supabase.from('course_targets').select('cohorts(department_id, semester)').eq('course_id', hwRow.course_id),
      supabase.from('homework_groups').select('*').eq('homework_id', hwId).order('id'),
      supabase.from('homework_group_members').select('*').eq('homework_id', hwId),
      supabase.from('homework_submissions').select('*').eq('homework_id', hwId),
    ]);

    const targets = (targetsRes.data ?? []) as unknown as Array<{
      cohorts: { department_id: number; semester: number } | null;
    }>;
    const enrolledAcc: EnrolledStudentRow[] = [];
    const seen = new Set<string>();
    const subsList = (subRes.data ?? []) as HomeworkSubmissionRow[];
    const memList = (memRes.data ?? []) as HomeworkGroupMemberRow[];

    if (!hwRow.is_archived) {
      for (const tg of targets) {
        if (!tg.cohorts) continue;
        const { data: studs } = await supabase
          .from('students')
          .select('student_id, full_name, department_id, semester, status')
          .eq('department_id', tg.cohorts.department_id)
          .eq('semester', tg.cohorts.semester)
          .eq('status', 'active')
          .order('full_name');
        for (const s of (studs ?? []) as EnrolledStudentRow[]) {
          if (!seen.has(s.student_id)) {
            seen.add(s.student_id);
            enrolledAcc.push(s);
          }
        }
      }
    }

    const extraIds = Array.from(
      new Set([
        ...subsList.map((s) => s.student_id),
        ...memList.map((m) => m.student_id),
      ]),
    ).filter((id) => !seen.has(id));

    if (extraIds.length > 0) {
      const { data: extraStuds } = await supabase
        .from('students')
        .select('student_id, full_name, department_id, semester, status')
        .in('student_id', extraIds);
      for (const s of (extraStuds ?? []) as EnrolledStudentRow[]) {
        if (!seen.has(s.student_id)) {
          seen.add(s.student_id);
          enrolledAcc.push(s);
        }
      }
    }

    enrolledAcc.sort((a, b) => a.full_name.localeCompare(b.full_name));

    setStudents(enrolledAcc);
    setGroups((grpRes.data ?? []) as HomeworkGroupRow[]);
    setMembers(memList);
    setSubmissions(subsList);
  }, [hwId]);

  const realtimeTables = useMemo<RealtimeTableWatch[]>(
    () => [
      {
        table: 'homeworks',
        shouldRefresh: (p) =>
          p.eventType === 'DELETE' || Number((p.new as Record<string, unknown>)?.id) === hwId,
      },
      {
        table: 'homework_submissions',
        shouldRefresh: (p) =>
          p.eventType === 'DELETE' ||
          Number((p.new as Record<string, unknown>)?.homework_id) === hwId,
      },
      {
        table: 'homework_groups',
        shouldRefresh: (p) =>
          p.eventType === 'DELETE' ||
          Number((p.new as Record<string, unknown>)?.homework_id) === hwId,
      },
      {
        table: 'homework_group_members',
        shouldRefresh: (p) =>
          p.eventType === 'DELETE' ||
          Number((p.new as Record<string, unknown>)?.homework_id) === hwId,
      },
    ],
    [hwId],
  );

  const { loading, refreshing, refreshNow } = useRealtimeSync({
    channelKey: `hw-detail-${hwId}`,
    tables: realtimeTables,
    onLoad: loadAll,
    enabled: hwId > 0,
  });

  const studentById = useMemo(() => {
    const m = new Map<string, EnrolledStudentRow>();
    for (const s of students) m.set(s.student_id, s);
    return m;
  }, [students]);

  const items = useMemo<GradingTargetItem[]>(() => {
    if (!hw) return [];
    if (hw.submission_mode === 'individual') {
      const subByStudent = new Map<string, HomeworkSubmissionRow>();
      for (const s of submissions) {
        if (!s.group_id) subByStudent.set(s.student_id, s);
      }
      return students.map((st) => ({
        key: `s:${st.student_id}`,
        kind: 'student',
        student: st,
        members: [],
        submission: subByStudent.get(st.student_id) ?? null,
      }));
    }

    // Group project
    const subByGroup = new Map<number, HomeworkSubmissionRow>();
    for (const s of submissions) {
      if (s.group_id) subByGroup.set(s.group_id, s);
    }
    const membersByGroup = new Map<number, Array<HomeworkGroupMemberRow & { full_name: string }>>();
    const assignedStudents = new Set<string>();
    for (const m of members) {
      assignedStudents.add(m.student_id);
      const arr = membersByGroup.get(m.group_id) ?? [];
      arr.push({
        ...m,
        full_name: studentById.get(m.student_id)?.full_name ?? m.student_id,
      });
      membersByGroup.set(m.group_id, arr);
    }

    const list: GradingTargetItem[] = groups.map((g) => ({
      key: `g:${g.id}`,
      kind: 'group',
      group: g,
      members: membersByGroup.get(g.id) ?? [],
      submission: subByGroup.get(g.id) ?? null,
    }));

    for (const st of students) {
      if (!assignedStudents.has(st.student_id)) {
        list.push({
          key: `u:${st.student_id}`,
          kind: 'unassigned',
          student: st,
          members: [],
          submission: null,
        });
      }
    }
    return list;
  }, [hw, students, groups, members, submissions, studentById]);

  const filteredItems = useMemo(() => {
    const q = search.trim().toLowerCase();
    return items.filter((item) => {
      if (filter === 'submitted' && !item.submission) return false;
      if (filter === 'missing' && (item.submission || item.kind === 'unassigned')) return false;
      if (filter === 'late' && !item.submission?.is_late) return false;
      if (filter === 'ungraded' && (!item.submission || item.submission.status === 'graded')) return false;
      if (filter === 'graded' && item.submission?.status !== 'graded') return false;
      if (filter === 'no_team' && item.kind !== 'unassigned') return false;

      if (!q) return true;
      if (item.student) {
        return (
          item.student.full_name.toLowerCase().includes(q) ||
          item.student.student_id.toLowerCase().includes(q)
        );
      }
      if (item.group) {
        return (
          item.group.name.toLowerCase().includes(q) ||
          item.group.join_code.toLowerCase().includes(q) ||
          item.members.some(
            (m) =>
              m.full_name.toLowerCase().includes(q) ||
              m.student_id.toLowerCase().includes(q),
          )
        );
      }
      return true;
    });
  }, [items, filter, search]);

  useEffect(() => {
    if (!selectedKey && filteredItems.length > 0) {
      setSelectedKey(filteredItems[0].key);
    }
  }, [filteredItems, selectedKey]);

  const selectedItem = useMemo(
    () => items.find((i) => i.key === selectedKey) ?? null,
    [items, selectedKey],
  );

  // Sync inspector inputs & fetch preview URL when selectedItem changes
  useEffect(() => {
    let cancelled = false;
    let createdBlobUrl: string | null = null;
    setPreviewUrl(null);
    setPreviewMime('');
    setPreviewErr(null);

    if (!selectedItem) return;
    const sub = selectedItem.submission;
    setScoreInput(sub?.score != null ? String(sub.score) : '');
    setCheckedInput(sub?.is_checked ?? true);
    setFeedbackInput(sub?.feedback ?? '');

    const ovMap: Record<string, { score: string; checked: '' | 'yes' | 'no'; feedback: string }> = {};
    for (const m of selectedItem.members) {
      ovMap[m.student_id] = {
        score: m.score_override != null ? String(m.score_override) : '',
        checked:
          m.checked_override == null ? '' : m.checked_override ? 'yes' : 'no',
        feedback: m.feedback_override ?? '',
      };
    }
    setMemberOverrides(ovMap);

    if (sub) {
      const expired =
        sub.file_expires_at && new Date(sub.file_expires_at).getTime() < Date.now();
      if (expired) {
        setPreviewErr(t('fileExpired'));
      } else {
        setPreviewLoading(true);
        callEdgeFunction<{ url: string; auth_required?: boolean; mime_type: string }>('homework-upload', {
          action: 'submission_download_url',
          submission_id: sub.id,
        })
          .then(async (res) => {
            if (cancelled) return;
            const mime = res.mime_type || sub.mime_type || '';
            setPreviewMime(mime);
            if (!res.auth_required) {
              setPreviewUrl(res.url);
              return;
            }
            const { data: sess } = await supabase.auth.getSession();
            const fileRes = await fetch(res.url, {
              headers: sess.session?.access_token
                ? { Authorization: `Bearer ${sess.session.access_token}` }
                : {},
            });
            if (!fileRes.ok) throw new Error(`File load failed (${fileRes.status})`);
            const blob = await fileRes.blob();
            if (cancelled) return;
            createdBlobUrl = URL.createObjectURL(blob);
            setPreviewUrl(createdBlobUrl);
          })
          .catch((e) => {
            if (!cancelled) setPreviewErr(e instanceof Error ? e.message : 'Preview error');
          })
          .finally(() => {
            if (!cancelled) setPreviewLoading(false);
          });
      }
    }

    return () => {
      cancelled = true;
      if (createdBlobUrl) URL.revokeObjectURL(createdBlobUrl);
    };
  }, [selectedItem?.key, selectedItem?.submission?.id]);

  // Stats
  const stats = useMemo(() => {
    const totalEntities =
      hw?.submission_mode === 'group' ? groups.length : students.length;
    const subCount = submissions.length;
    const lateCount = submissions.filter((s) => s.is_late).length;
    const gradedSubs = submissions.filter((s) => s.status === 'graded');
    const scores = gradedSubs
      .map((s) => s.score)
      .filter((x): x is number => x != null);
    const avg =
      scores.length > 0
        ? (scores.reduce((a, b) => a + b, 0) / scores.length).toFixed(1)
        : '—';
    return {
      totalEntities,
      subCount,
      missingCount: Math.max(0, totalEntities - subCount),
      lateCount,
      gradedCount: gradedSubs.length,
      avg,
      unassignedCount: items.filter((i) => i.kind === 'unassigned').length,
    };
  }, [hw, groups.length, students.length, submissions, items]);

  async function saveCurrentGrade(advanceNext: boolean) {
    if (!hw || !selectedItem?.submission) return;
    setBusyAction(true);
    try {
      const { data: userData } = await supabase.auth.getUser();
      const graderId = userData.user?.id ?? null;

      const parsedScore =
        hw.grading_mode === 'score' && scoreInput.trim() !== ''
          ? Number(scoreInput)
          : null;

      const { error: upErr } = await supabase
        .from('homework_submissions')
        .update({
          status: 'graded',
          score: parsedScore,
          is_checked: hw.grading_mode === 'check' ? checkedInput : null,
          feedback: feedbackInput.trim() || null,
          graded_by: graderId,
          graded_at: new Date().toISOString(),
        })
        .eq('id', selectedItem.submission.id);

      if (upErr) throw upErr;

      // Save individual member overrides if group project
      const gradedAt = new Date().toISOString();
      const gradeType =
        hw.category === 'lab' || hw.category === 'practice' ? hw.category : 'homework';
      const gradeRows: Array<Record<string, unknown>> = [];

      if (selectedItem.kind === 'group') {
        for (const m of selectedItem.members) {
          const ov = memberOverrides[m.student_id];
          const ovScore =
            ov && hw.grading_mode === 'score' && ov.score.trim() !== ''
              ? Number(ov.score)
              : null;
          const ovChecked =
            ov && hw.grading_mode === 'check' && ov.checked !== ''
              ? ov.checked === 'yes'
              : null;
          const ovFeedback = ov ? ov.feedback.trim() || null : null;

          if (ov) {
            await supabase
              .from('homework_group_members')
              .update({
                score_override: ovScore,
                checked_override: ovChecked,
                feedback_override: ovFeedback,
              })
              .eq('group_id', m.group_id)
              .eq('student_id', m.student_id);
          }

          gradeRows.push({
            student_id: m.student_id,
            course_id: hw.course_id,
            homework_id: hw.id,
            grade_type: gradeType,
            grading_mode: hw.grading_mode,
            title: hw.title,
            title_ar: hw.title_ar ?? null,
            term_label: hw.term_label ?? null,
            max_score: hw.max_score ?? null,
            score: hw.grading_mode === 'score' ? (ovScore ?? parsedScore) : null,
            is_checked: hw.grading_mode === 'check' ? (ovChecked ?? checkedInput) : null,
            feedback: ovFeedback ?? (feedbackInput.trim() || null),
            graded_by: graderId,
            graded_at: gradedAt,
          });
        }
      } else {
        gradeRows.push({
          student_id: selectedItem.submission.student_id,
          course_id: hw.course_id,
          homework_id: hw.id,
          grade_type: gradeType,
          grading_mode: hw.grading_mode,
          title: hw.title,
          title_ar: hw.title_ar ?? null,
          term_label: hw.term_label ?? null,
          max_score: hw.max_score ?? null,
          score: parsedScore,
          is_checked: hw.grading_mode === 'check' ? checkedInput : null,
          feedback: feedbackInput.trim() || null,
          graded_by: graderId,
          graded_at: gradedAt,
        });
      }

      if (gradeRows.length > 0) {
        const { error: gradeErr } = await supabase
          .from('student_grades')
          .upsert(gradeRows, { onConflict: 'homework_id,student_id' });
        if (gradeErr) throw gradeErr;
      }

      // Send notification to graded student / group
      await callEdgeFunction('homework-notify', {
        action: 'notify_graded',
        homework_id: hw.id,
        group_id: selectedItem.group?.id ?? null,
        student_id: selectedItem.group ? null : selectedItem.submission.student_id,
      }).catch(() => {});

      showToast(t('gradeSaved'));
      await refreshNow();

      if (advanceNext) {
        const curIdx = filteredItems.findIndex((i) => i.key === selectedItem.key);
        const nextUngraded = filteredItems.find(
          (i, idx) => idx > curIdx && i.submission && i.submission.status !== 'graded',
        );
        const fallbackNext = filteredItems[curIdx + 1];
        if (nextUngraded) setSelectedKey(nextUngraded.key);
        else if (fallbackNext) setSelectedKey(fallbackNext.key);
      }
    } finally {
      setBusyAction(false);
    }
  }

  async function handleBulkMarkChecked() {
    if (!hw) return;
    const ungradedIds = submissions
      .filter((s) => s.status !== 'graded')
      .map((s) => s.id);
    if (ungradedIds.length === 0) return;

    setBusyAction(true);
    try {
      const { data: userData } = await supabase.auth.getUser();
      const graderId = userData.user?.id ?? null;
      const gradedAt = new Date().toISOString();
      const ungradedSubs = submissions.filter((s) => s.status !== 'graded');

      await supabase
        .from('homework_submissions')
        .update({
          status: 'graded',
          is_checked: true,
          score: hw.grading_mode === 'score' ? hw.max_score : null,
          graded_by: graderId,
          graded_at: gradedAt,
        })
        .in('id', ungradedIds);

      const gradeType =
        hw.category === 'lab' || hw.category === 'practice' ? hw.category : 'homework';
      const gradeRows: Array<Record<string, unknown>> = [];
      for (const s of ungradedSubs) {
        if (s.group_id) {
          const grpMembers = members.filter((m) => m.group_id === s.group_id);
          for (const m of grpMembers) {
            gradeRows.push({
              student_id: m.student_id,
              course_id: hw.course_id,
              homework_id: hw.id,
              grade_type: gradeType,
              grading_mode: hw.grading_mode,
              title: hw.title,
              title_ar: hw.title_ar ?? null,
              term_label: hw.term_label ?? null,
              max_score: hw.max_score ?? null,
              score: hw.grading_mode === 'score' ? (m.score_override ?? hw.max_score) : null,
              is_checked: hw.grading_mode === 'check' ? (m.checked_override ?? true) : null,
              feedback: m.feedback_override ?? s.feedback ?? null,
              graded_by: graderId,
              graded_at: gradedAt,
            });
          }
        } else {
          gradeRows.push({
            student_id: s.student_id,
            course_id: hw.course_id,
            homework_id: hw.id,
            grade_type: gradeType,
            grading_mode: hw.grading_mode,
            title: hw.title,
            title_ar: hw.title_ar ?? null,
            term_label: hw.term_label ?? null,
            max_score: hw.max_score ?? null,
            score: hw.grading_mode === 'score' ? hw.max_score : null,
            is_checked: true,
            feedback: s.feedback ?? null,
            graded_by: graderId,
            graded_at: gradedAt,
          });
        }
      }
      if (gradeRows.length > 0) {
        const { error: gradeErr } = await supabase
          .from('student_grades')
          .upsert(gradeRows, { onConflict: 'homework_id,student_id' });
        if (gradeErr) throw gradeErr;
      }

      await refreshNow();
      showToast(t('gradeSaved'));
    } finally {
      setBusyAction(false);
    }
  }

  async function handleAutoGroup() {
    if (!hw) return;
    setBusyAction(true);
    try {
      const { data, error } = await supabase.rpc('auto_group_homework_students', {
        p_homework_id: hw.id,
      });
      if (error) throw error;
      await refreshNow();
      showToast(`${data ?? 0} teams created`);
    } finally {
      setBusyAction(false);
    }
  }

  async function handleToggleGroupLock(grp: HomeworkGroupRow) {
    setBusyLockGroupId(grp.id);
    try {
      await supabase
        .from('homework_groups')
        .update({ is_locked: !grp.is_locked })
        .eq('id', grp.id);
      await refreshNow();
    } finally {
      setBusyLockGroupId(null);
    }
  }

  function buildExportRows(): { headers: string[]; rows: Array<Array<string | number>> } {
    if (!hw) return { headers: [], rows: [] };
    const groupById = new Map<number, HomeworkGroupRow>();
    for (const g of groups) groupById.set(g.id, g);
    const memByStudent = new Map<string, HomeworkGroupMemberRow>();
    for (const m of members) memByStudent.set(m.student_id, m);

    const subByStudent = new Map<string, HomeworkSubmissionRow>();
    const subByGroup = new Map<number, HomeworkSubmissionRow>();
    for (const s of submissions) {
      if (s.group_id) subByGroup.set(s.group_id, s);
      else subByStudent.set(s.student_id, s);
    }

    const headers = [
      'Student ID',
      'Full Name',
      ...(hw.submission_mode === 'group' ? ['Team'] : []),
      'Status',
      'Submitted At',
      'Late',
      hw.grading_mode === 'score' ? `Score (/${hw.max_score ?? ''})` : 'Check',
      'Feedback',
    ];

    const rows = students.map((st) => {
      const mem = memByStudent.get(st.student_id);
      const grp = mem ? groupById.get(mem.group_id) : undefined;
      const sub =
        hw.submission_mode === 'group'
          ? grp
            ? subByGroup.get(grp.id)
            : undefined
          : subByStudent.get(st.student_id);

      const effScore = mem?.score_override != null ? mem.score_override : sub?.score;
      const effCheck =
        mem?.checked_override != null ? mem.checked_override : sub?.is_checked;
      const effFeedback = mem?.feedback_override ?? sub?.feedback ?? '';

      const statusText = !sub
        ? 'Missing'
        : sub.status === 'graded'
          ? 'Graded'
          : 'Submitted';

      const gradeVal =
        hw.grading_mode === 'score'
          ? effScore != null
            ? effScore
            : ''
          : effCheck == null
            ? ''
            : effCheck
              ? '✓'
              : 'Needs Revision';

      return [
        st.student_id,
        st.full_name,
        ...(hw.submission_mode === 'group' ? [grp?.name ?? 'No Team'] : []),
        statusText,
        sub ? new Date(sub.submitted_at).toLocaleString() : '',
        sub ? (sub.is_late ? 'Yes' : 'No') : '',
        gradeVal,
        effFeedback,
      ];
    });

    return { headers, rows };
  }

  function handleExportCsv() {
    if (!hw) return;
    const { headers, rows } = buildExportRows();
    const safeCode = hw.courses?.code || 'course';
    downloadXlsx({
      filename: `${safeCode}_hw_${hw.id}_grades.xlsx`,
      sheetName: `${safeCode}_HW${hw.id}`,
      headers,
      rows,
      isRTL,
    });
  }

  function handleExportPdf() {
    if (!hw) return;
    const { headers, rows } = buildExportRows();
    const hwTitle = isRTL ? hw.title_ar || hw.title : hw.title;
    const courseName = isRTL ? hw.courses?.name_ar || hw.courses?.name : hw.courses?.name;
    openPrintableReport({
      title: `${hw.courses?.code ?? ''} — ${hwTitle}`,
      subtitle: `${courseName ?? ''} · ${t('dueLabel')}: ${new Date(hw.due_at).toLocaleString()}`,
      stats: [
        { label: t('submittedCount'), value: `${stats.subCount}/${stats.totalEntities}` },
        { label: t('missingCount'), value: stats.missingCount },
        { label: t('lateCount'), value: stats.lateCount },
        { label: t('avgScore'), value: stats.avg },
      ],
      headers,
      rows,
      isRTL,
    });
  }

  if (loading) {
    return <LoadingPanel />;
  }
  if (!hw) {
    return <div className="p-8 text-center text-sm text-[#C62828]">Homework not found</div>;
  }

  const promptUrl = getPublicPromptUrl(hw.attachment_r2_key);
  const isPdfPreview = previewMime.includes('pdf') || selectedItem?.submission?.original_filename.toLowerCase().endsWith('.pdf');
  const isImgPreview = previewMime.startsWith('image/');

  return (
    <div className="space-y-4">
      <LoadingBar active={loading || refreshing || busyAction || busyReminder} />

      {toast && (
        <div className="fixed bottom-5 end-5 z-50 bg-[#1B1B1B] text-white border-b-2 border-[#00A450] px-4 py-2.5 rounded-xl text-xs font-extrabold shadow-lg">
          {toast}
        </div>
      )}

      {/* Top Navigation & Exports */}
      <div className="flex flex-wrap items-center justify-between gap-3">
        <Link
          to="/homeworks"
          className="inline-flex items-center gap-1.5 text-sm font-bold text-[#C46339] hover:underline"
        >
          {isRTL ? <ArrowRight className="w-4 h-4" /> : <ArrowLeft className="w-4 h-4" />}
          {t('backToList')}
        </Link>

        <div className="flex flex-wrap items-center gap-2">
          {hw.submission_mode === 'group' && stats.unassignedCount > 0 && (
            <button
              onClick={handleAutoGroup}
              disabled={busyAction}
              className="inline-flex items-center gap-1.5 px-3 py-2 rounded-xl bg-[#FDF3E4] border border-[#D08030] text-xs font-extrabold text-[#1A1A1A] cursor-pointer disabled:opacity-60"
            >
              {busyAction ? (
                <Loader2 className="w-3.5 h-3.5 animate-spin text-[#D08030]" />
              ) : (
                <Wand2 className="w-3.5 h-3.5 text-[#D08030]" />
              )}
              {t('autoGroupBtn')} ({stats.unassignedCount})
            </button>
          )}

          {hw.grading_mode === 'check' && (
            <button
              onClick={handleBulkMarkChecked}
              disabled={busyAction}
              className="inline-flex items-center gap-1.5 px-3 py-2 rounded-xl bg-[#E6F7EE] border border-[#00A450]/40 text-xs font-extrabold text-[#00A450] cursor-pointer disabled:opacity-60"
            >
              {busyAction ? (
                <Loader2 className="w-3.5 h-3.5 animate-spin" />
              ) : (
                <CheckCircle2 className="w-3.5 h-3.5" />
              )}
              {t('markAllSubmittedBtn')}
            </button>
          )}

          <button
            disabled={busyReminder}
            onClick={async () => {
              setBusyReminder(true);
              try {
                const res = await callEdgeFunction<{ notified_students: number; all_submitted?: boolean }>('homework-notify', {
                  action: 'send_reminder',
                  homework_id: hw.id,
                });
                showToast(
                  res.all_submitted || res.notified_students === 0
                    ? isRTL
                      ? 'جميع الطلاب قاموا بالتسليم بالفعل'
                      : 'All students have already submitted'
                    : isRTL
                      ? `تم إرسال التذكير إلى ${res.notified_students} طالب لم يسلم بعد`
                      : `Reminder sent to ${res.notified_students} unsubmitted student(s)`,
                );
              } finally {
                setBusyReminder(false);
              }
            }}
            className="inline-flex items-center gap-1.5 px-3 py-2 rounded-xl border border-[#E6DDD2] bg-white text-xs font-bold cursor-pointer disabled:opacity-60"
          >
            {busyReminder ? (
              <Loader2 className="w-3.5 h-3.5 animate-spin text-[#D08030]" />
            ) : (
              <Bell className="w-3.5 h-3.5 text-[#D08030]" />
            )}
            {busyReminder ? t('sending') : t('resendReminderBtn')}
          </button>

          <button
            onClick={handleExportCsv}
            className="inline-flex items-center gap-1.5 px-3 py-2 rounded-xl border border-[#E6DDD2] bg-white hover:border-[#C46339] text-xs font-bold cursor-pointer"
          >
            <FileSpreadsheet className="w-3.5 h-3.5 text-[#00A450]" />
            {t('exportCsv')}
          </button>

          <button
            onClick={handleExportPdf}
            className="inline-flex items-center gap-1.5 px-3 py-2 rounded-xl bg-[#1B1B1B] text-white text-xs font-bold cursor-pointer"
          >
            <Printer className="w-3.5 h-3.5 text-[#E59F52]" />
            {t('exportPdf')}
          </button>
        </div>
      </div>

      {/* Header Card + Stats */}
      <div className="bg-white rounded-2xl border border-[#E6DDD2] p-5 space-y-4">
        <div className="flex flex-wrap items-start justify-between gap-3">
          <div>
            <div className="flex flex-wrap items-center gap-2">
              <span className="text-xs font-extrabold px-2.5 py-0.5 rounded-full bg-[#FDF3E4] text-[#D08030]">
                {hw.courses?.code}
              </span>
              <span className="text-xs font-bold text-[#5F5A54]">
                {hw.submission_mode === 'group'
                  ? `${t('modeGroup')} (${hw.min_group_size}-${hw.max_group_size})`
                  : t('modeIndividual')}
              </span>
              <span className="text-xs font-bold text-[#5F5A54]">
                · {hw.allowed_extensions.join(', ').toUpperCase()} · ≤ {hw.max_size_mb} MB
              </span>
            </div>
            <h1 className="text-xl font-extrabold text-[#1A1A1A] mt-1.5">
              {isRTL ? hw.title_ar || hw.title : hw.title}
            </h1>
          </div>

          {promptUrl && (
            <a
              href={promptUrl}
              target="_blank"
              rel="noreferrer"
              className="inline-flex items-center gap-2 px-3 py-2 rounded-xl bg-[#FAF7F2] border border-[#E6DDD2] text-xs font-bold text-[#1A1A1A] hover:border-[#C46339]"
            >
              <ExternalLink className="w-3.5 h-3.5 text-[#C46339]" />
              {hw.attachment_filename} ({formatBytes(hw.attachment_size_bytes)})
            </a>
          )}
        </div>

        <div className="grid grid-cols-2 sm:grid-cols-5 gap-2.5">
          {[
            { label: t('submittedCount'), val: `${stats.subCount}/${stats.totalEntities}`, color: 'text-[#00A450]' },
            { label: t('missingCount'), val: stats.missingCount, color: 'text-[#C62828]' },
            { label: t('lateCount'), val: stats.lateCount, color: 'text-[#8D5500]' },
            { label: t('gradedCount'), val: stats.gradedCount, color: 'text-[#C46339]' },
            { label: t('avgScore'), val: hw.grading_mode === 'score' ? `${stats.avg}` : '✓', color: 'text-[#1A1A1A]' },
          ].map((s) => (
            <div key={s.label} className="rounded-xl bg-[#FAF7F2] border border-[#E6DDD2] px-3 py-2">
              <p className="text-[11px] font-bold text-[#5F5A54]">{s.label}</p>
              <p className={`text-lg font-extrabold ${s.color}`}>{s.val}</p>
            </div>
          ))}
        </div>
      </div>

      {/* Filters & Search */}
      <div className="bg-white rounded-2xl border border-[#E6DDD2] p-3.5 flex flex-wrap items-center justify-between gap-3">
        <div className="flex flex-wrap gap-1.5">
          {(
            [
              ['all', t('filterAll')],
              ['submitted', t('filterSubmitted')],
              ['ungraded', t('filterUngraded')],
              ['graded', t('filterGraded')],
              ['late', t('filterLate')],
              ['missing', t('filterMissing')],
              ...(hw.submission_mode === 'group' ? [['no_team', t('filterNoTeam')]] : []),
            ] as Array<[FilterMode, string]>
          ).map(([fKey, label]) => (
            <button
              key={fKey}
              onClick={() => setFilter(fKey)}
              className={`px-3 py-1.5 rounded-full text-xs font-bold cursor-pointer ${
                filter === fKey
                  ? 'bg-[#1B1B1B] text-white'
                  : 'bg-[#FAF7F2] text-[#5F5A54] hover:bg-[#F6ECE4]'
              }`}
            >
              {label}
            </button>
          ))}
        </div>

        <div className="relative min-w-[220px]">
          <Search className="w-4 h-4 text-[#5F5A54] absolute top-1/2 -translate-y-1/2 start-3" />
          <input
            value={search}
            onChange={(e) => setSearch(e.target.value)}
            placeholder="Search..."
            className="w-full ps-9 pe-3 py-1.5 rounded-xl border border-[#E6DDD2] bg-[#FAF7F2]/60 text-xs font-semibold"
          />
        </div>
      </div>

      {/* Split-Pane Grading Workspace */}
      <div className="grid grid-cols-1 lg:grid-cols-12 gap-4">
        {/* Left: Roster / Teams List */}
        <div className="lg:col-span-5 bg-white rounded-2xl border border-[#E6DDD2] overflow-hidden flex flex-col max-h-[680px]">
          <div className="divide-y divide-[#E6DDD2] overflow-y-auto">
            {filteredItems.length === 0 ? (
              <div className="p-8 text-center text-xs font-bold text-[#5F5A54]">—</div>
            ) : (
              filteredItems.map((item) => {
                const active = item.key === selectedItem?.key;
                const sub = item.submission;
                const label = item.group
                  ? item.group.name
                  : item.student?.full_name ?? '';
                const subLabel = item.group
                  ? `${item.members.length} members · ${item.group.join_code}`
                  : item.student?.student_id ?? '';

                return (
                  <button
                    key={item.key}
                    onClick={() => setSelectedKey(item.key)}
                    className={`w-full text-start px-4 py-3 flex items-center justify-between gap-2 cursor-pointer transition-colors ${
                      active ? 'bg-[#F6ECE4]' : 'hover:bg-[#FAF7F2]'
                    }`}
                  >
                    <div className="min-w-0">
                      <p className="text-sm font-extrabold text-[#1A1A1A] truncate">{label}</p>
                      <p className="text-[11px] font-semibold text-[#5F5A54] truncate">
                        <span dir="ltr">{subLabel}</span>
                      </p>
                    </div>

                    <div className="flex items-center gap-1.5 shrink-0">
                      {item.kind === 'unassigned' ? (
                        <span className="text-[11px] font-bold px-2 py-0.5 rounded-full bg-[#FFF4E0] text-[#8D5500]">
                          {t('noTeamYet')}
                        </span>
                      ) : !sub ? (
                        <span className="text-[11px] font-bold px-2 py-0.5 rounded-full bg-[#FDECEC] text-[#C62828]">
                          {t('missingCount')}
                        </span>
                      ) : sub.status === 'graded' ? (
                        <span className="text-[11px] font-extrabold px-2 py-0.5 rounded-full bg-[#E6F7EE] text-[#00A450]">
                          {hw.grading_mode === 'score'
                            ? `${sub.score ?? '—'}/${hw.max_score ?? ''}`
                            : sub.is_checked
                              ? '✓'
                              : '!'}
                        </span>
                      ) : (
                        <span
                          className={`text-[11px] font-bold px-2 py-0.5 rounded-full ${
                            sub.is_late
                              ? 'bg-[#FFF4E0] text-[#8D5500]'
                              : 'bg-[#FDF3E4] text-[#D08030]'
                          }`}
                        >
                          {sub.is_late ? t('lateCount') : t('submittedCount')}
                        </span>
                      )}
                    </div>
                  </button>
                );
              })
            )}
          </div>
        </div>

        {/* Right: Preview & Grading Inspector */}
        <div className="lg:col-span-7 bg-white rounded-2xl border border-[#E6DDD2] p-5 space-y-4">
          {!selectedItem ? (
            <div className="p-10 text-center text-sm text-[#5F5A54]">Select a student or team</div>
          ) : (
            <>
              {/* Entity Header */}
              <div className="flex flex-wrap items-center justify-between gap-2 pb-3 border-b border-[#E6DDD2]">
                <div>
                  <h2 className="text-lg font-extrabold text-[#1A1A1A]">
                    {selectedItem.group
                      ? selectedItem.group.name
                      : selectedItem.student?.full_name}
                  </h2>
                  <p className="text-xs text-[#5F5A54]">
                    {selectedItem.group
                      ? selectedItem.members.map((m) => m.full_name).join(' · ')
                      : selectedItem.student?.student_id}
                  </p>
                </div>

                {selectedItem.group && (
                  <button
                    onClick={() => handleToggleGroupLock(selectedItem.group!)}
                    disabled={busyLockGroupId === selectedItem.group.id}
                    className="inline-flex items-center gap-1 px-3 py-1.5 rounded-lg border border-[#E6DDD2] text-xs font-bold cursor-pointer disabled:opacity-60"
                  >
                    {busyLockGroupId === selectedItem.group.id ? (
                      <Loader2 className="w-3.5 h-3.5 animate-spin text-[#C46339]" />
                    ) : selectedItem.group.is_locked ? (
                      <>
                        <Lock className="w-3.5 h-3.5 text-[#C62828]" /> Locked
                      </>
                    ) : (
                      <>
                        <Unlock className="w-3.5 h-3.5 text-[#00A450]" /> Unlocked
                      </>
                    )}
                  </button>
                )}
              </div>

              {!selectedItem.submission ? (
                <div className="rounded-xl bg-[#FAF7F2] border border-[#E6DDD2] p-6 text-center text-sm font-bold text-[#5F5A54]">
                  {selectedItem.kind === 'unassigned' ? t('noTeamYet') : t('missingCount')}
                </div>
              ) : (
                <>
                  {/* Submission Metadata & Preview */}
                  <div className="rounded-xl bg-[#FAF7F2] border border-[#E6DDD2] p-3.5 space-y-3">
                    <div className="flex flex-wrap items-center justify-between gap-2">
                      <div className="min-w-0">
                        <p className="text-xs font-extrabold text-[#1A1A1A] truncate">
                          {selectedItem.submission.original_filename}
                        </p>
                        <p className="text-[11px] text-[#5F5A54]">
                          {formatBytes(selectedItem.submission.size_bytes)} ·{' '}
                          {new Date(selectedItem.submission.submitted_at).toLocaleString(
                            isRTL ? 'ar-EG' : 'en-US',
                          )}
                          {selectedItem.submission.is_late ? ` · (${t('lateCount')})` : ''}
                        </p>
                      </div>
                      {previewUrl && (
                        <a
                          href={previewUrl}
                          target="_blank"
                          rel="noreferrer"
                          download={selectedItem.submission.original_filename}
                          className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg bg-[#1B1B1B] text-white text-xs font-bold"
                        >
                          <Download className="w-3.5 h-3.5" />
                          {t('downloadSubmission')}
                        </a>
                      )}
                    </div>

                    {previewLoading && (
                      <div className="py-6 flex justify-center">
                        <LoadingSpinner size="sm" label={t('loadingPreview')} />
                      </div>
                    )}
                    {previewErr && (
                      <div className="rounded-lg bg-[#FDECEC] text-[#C62828] text-xs font-bold p-3">
                        {previewErr}
                      </div>
                    )}
                    {previewUrl && isPdfPreview && (
                      <iframe
                        src={previewUrl}
                        title="Submission Preview"
                        className="w-full h-80 rounded-lg border border-[#E6DDD2] bg-white"
                      />
                    )}
                    {previewUrl && isImgPreview && (
                      <img
                        src={previewUrl}
                        alt="Submission Preview"
                        className="max-h-80 mx-auto rounded-lg border border-[#E6DDD2]"
                      />
                    )}
                    {previewUrl && !isPdfPreview && !isImgPreview && (
                      <p className="text-xs text-[#5F5A54]">{t('previewUnavailable')}</p>
                    )}
                  </div>

                  {/* Grading Form */}
                  <div className="space-y-3">
                    {hw.grading_mode === 'score' ? (
                      <div>
                        <label className="block text-xs font-bold text-[#5F5A54] mb-1">
                          {t('scoreLabel')} ( / {hw.max_score ?? ''})
                        </label>
                        <input
                          type="number"
                          step="0.5"
                          min={0}
                          max={hw.max_score ?? 1000}
                          dir="ltr"
                          value={scoreInput}
                          onChange={(e) => setScoreInput(e.target.value)}
                          className="w-36 px-3 py-2 rounded-xl border border-[#E6DDD2] text-base font-extrabold"
                        />
                      </div>
                    ) : (
                      <div className="flex gap-2">
                        <button
                          type="button"
                          onClick={() => setCheckedInput(true)}
                          className={`flex-1 py-2 px-3 rounded-xl border text-xs font-extrabold cursor-pointer ${
                            checkedInput
                              ? 'bg-[#E6F7EE] border-[#00A450] text-[#00A450]'
                              : 'bg-white border-[#E6DDD2] text-[#5F5A54]'
                          }`}
                        >
                          {t('checkedLabel')}
                        </button>
                        <button
                          type="button"
                          onClick={() => setCheckedInput(false)}
                          className={`flex-1 py-2 px-3 rounded-xl border text-xs font-extrabold cursor-pointer ${
                            !checkedInput
                              ? 'bg-[#FDECEC] border-[#C62828] text-[#C62828]'
                              : 'bg-white border-[#E6DDD2] text-[#5F5A54]'
                          }`}
                        >
                          {t('needsRevisionLabel')}
                        </button>
                      </div>
                    )}

                    <div>
                      <label className="block text-xs font-bold text-[#5F5A54] mb-1">
                        {t('feedbackLabel')}
                      </label>
                      <textarea
                        rows={2}
                        value={feedbackInput}
                        onChange={(e) => setFeedbackInput(e.target.value)}
                        className="w-full px-3 py-2 rounded-xl border border-[#E6DDD2] text-sm"
                      />
                    </div>

                    {/* Individual Overrides for Group Projects */}
                    {selectedItem.kind === 'group' && selectedItem.members.length > 0 && (
                      <div className="rounded-xl border border-[#E6DDD2] p-3.5 space-y-2.5 bg-[#FAF7F2]/50">
                        <div className="flex items-center justify-between gap-2">
                          <span className="text-xs font-extrabold text-[#1A1A1A] inline-flex items-center gap-1.5">
                            <Users className="w-3.5 h-3.5 text-[#C46339]" />
                            {t('memberOverridesTitle')}
                          </span>
                          <span className="text-[11px] text-[#5F5A54]">{t('overrideHint')}</span>
                        </div>

                        {selectedItem.members.map((m) => {
                          const ov = memberOverrides[m.student_id] ?? {
                            score: '',
                            checked: '',
                            feedback: '',
                          };
                          return (
                            <div
                              key={m.student_id}
                              className="bg-white rounded-lg border border-[#E6DDD2] p-2.5 grid grid-cols-1 sm:grid-cols-12 gap-2 items-center"
                            >
                              <div className="sm:col-span-5 min-w-0">
                                <p className="text-xs font-bold text-[#1A1A1A] truncate">
                                  {m.full_name}
                                </p>
                                <p className="text-[10px] text-[#5F5A54]">{m.student_id}</p>
                              </div>

                              <div className="sm:col-span-3">
                                {hw.grading_mode === 'score' ? (
                                  <input
                                    type="number"
                                    step="0.5"
                                    placeholder="—"
                                    dir="ltr"
                                    value={ov.score}
                                    onChange={(e) =>
                                      setMemberOverrides((prev) => ({
                                        ...prev,
                                        [m.student_id]: { ...ov, score: e.target.value },
                                      }))
                                    }
                                    className="w-full px-2 py-1 rounded-lg border border-[#E6DDD2] text-xs font-bold"
                                  />
                                ) : (
                                  <select
                                    value={ov.checked}
                                    onChange={(e) =>
                                      setMemberOverrides((prev) => ({
                                        ...prev,
                                        [m.student_id]: {
                                          ...ov,
                                          checked: e.target.value as '' | 'yes' | 'no',
                                        },
                                      }))
                                    }
                                    className="w-full px-2 py-1 rounded-lg border border-[#E6DDD2] text-xs font-bold bg-white"
                                  >
                                    <option value="">—</option>
                                    <option value="yes">✓</option>
                                    <option value="no">!</option>
                                  </select>
                                )}
                              </div>

                              <div className="sm:col-span-4">
                                <input
                                  type="text"
                                  placeholder={t('feedbackLabel')}
                                  value={ov.feedback}
                                  onChange={(e) =>
                                    setMemberOverrides((prev) => ({
                                      ...prev,
                                      [m.student_id]: { ...ov, feedback: e.target.value },
                                    }))
                                  }
                                  className="w-full px-2 py-1 rounded-lg border border-[#E6DDD2] text-xs"
                                />
                              </div>
                            </div>
                          );
                        })}
                      </div>
                    )}

                    <div className="flex flex-wrap items-center justify-end gap-2 pt-2">
                      <button
                        type="button"
                        onClick={() => saveCurrentGrade(false)}
                        disabled={busyAction}
                        className="inline-flex items-center gap-1.5 px-4 py-2 rounded-xl border border-[#E6DDD2] bg-white text-xs font-extrabold cursor-pointer disabled:opacity-60"
                      >
                        {busyAction ? (
                          <Loader2 className="w-3.5 h-3.5 animate-spin text-[#00A450]" />
                        ) : (
                          <Check className="w-3.5 h-3.5 text-[#00A450]" />
                        )}
                        {busyAction ? t('saving') : t('saveGrade')}
                      </button>
                      <button
                        type="button"
                        onClick={() => saveCurrentGrade(true)}
                        disabled={busyAction}
                        className="inline-flex items-center gap-1.5 px-4 py-2 rounded-xl bg-[#C46339] hover:bg-[#b0552f] disabled:opacity-60 text-white text-xs font-extrabold cursor-pointer"
                      >
                        {busyAction && <Loader2 className="w-3.5 h-3.5 animate-spin" />}
                        {t('saveAndNext')}
                      </button>
                    </div>
                  </div>
                </>
              )}
            </>
          )}
        </div>
      </div>
    </div>
  );
};
