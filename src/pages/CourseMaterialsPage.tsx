import React, { useCallback, useEffect, useMemo, useState } from 'react';
import { useSearchParams } from 'react-router-dom';
import {
  AlertTriangle,
  Archive,
  ArrowDown,
  ArrowUp,
  ArrowUpDown,
  BookOpen,
  ChevronDown,
  ChevronUp,
  Edit3,
  ExternalLink,
  File,
  FileText,
  FolderPlus,
  Headphones,
  Image as ImageIcon,
  Layers,
  Link as LinkIcon,
  Loader2,
  MoreVertical,
  Plus,
  Presentation,
  Send,
  Trash2,
  Video,
  X,
} from 'lucide-react';
import { DelayedConfirmButton } from '../components/DelayedConfirmButton';
import { LoadingBar, LoadingPanel } from '../components/LoadingIndicator';
import { MaterialModal } from '../components/MaterialModal';
import { useAuth } from '../context/AuthContext';
import { useRealtimeSync } from '../hooks/useRealtimeSync';
import { deleteCourseMaterialFile, formatDuration } from '../lib/courseMaterials';
import { formatBytes } from '../lib/i18n';
import { callEdgeFunction, getPublicPromptUrl, supabase } from '../lib/supabase';
import type { ChapterContentType, ChapterRow, CourseRow, MaterialRow, MaterialType } from '../lib/types';

const MATERIALS_TABLES = [
  { table: 'courses' },
  { table: 'course_doctors' },
  { table: 'chapters' },
  { table: 'materials' },
];

function MaterialTypeIcon({ type }: { type: MaterialType }) {
  const cls = 'w-4 h-4 shrink-0';
  switch (type) {
    case 'pdf':
      return <FileText className={`${cls} text-[#C62828]`} />;
    case 'video':
      return <Video className={`${cls} text-[#C46339]`} />;
    case 'audio':
      return <Headphones className={`${cls} text-[#7E57C2]`} />;
    case 'slides':
      return <Presentation className={`${cls} text-[#D08030]`} />;
    case 'image':
      return <ImageIcon className={`${cls} text-[#00A450]`} />;
    case 'archive':
      return <Archive className={`${cls} text-[#5F5A54]`} />;
    case 'link':
      return <LinkIcon className={`${cls} text-[#1976D2]`} />;
    default:
      return <File className={`${cls} text-[#5F5A54]`} />;
  }
}

export const CourseMaterialsPage: React.FC = () => {
  const { isRTL, t } = useAuth();
  const [searchParams, setSearchParams] = useSearchParams();
  const paramCourseId = Number(searchParams.get('courseId') || 0);

  const [courses, setCourses] = useState<CourseRow[]>([]);
  const [selectedCourseId, setSelectedCourseId] = useState<number>(paramCourseId);
  const [chapters, setChapters] = useState<ChapterRow[]>([]);
  const [materials, setMaterials] = useState<MaterialRow[]>([]);
  const [expanded, setExpanded] = useState<Record<number, boolean>>({});
  const [reorderMode, setReorderMode] = useState(false);

  // Chapter modal state
  const [chapterModalOpen, setChapterModalOpen] = useState(false);
  const [editingChapter, setEditingChapter] = useState<ChapterRow | null>(null);
  const [chTitle, setChTitle] = useState('');
  const [chContentType, setChContentType] = useState<ChapterContentType>('lecture');
  const [contentTypeFilter, setContentTypeFilter] = useState<'all' | ChapterContentType>('all');
  const [chPublishNow, setChPublishNow] = useState(true);
  const [chNotifyStudents, setChNotifyStudents] = useState(true);
  const [chAutoTitle, setChAutoTitle] = useState(true);
  const [chBusy, setChBusy] = useState(false);
  const [chErr, setChErr] = useState<string | null>(null);

  // Material modal state
  const [matModalOpen, setMatModalOpen] = useState(false);
  const [matChapter, setMatChapter] = useState<ChapterRow | null>(null);
  const [editingMat, setEditingMat] = useState<MaterialRow | null>(null);

  // Row busy & menu states
  const [busyChapterId, setBusyChapterId] = useState<number | null>(null);
  const [busyMatId, setBusyMatId] = useState<number | null>(null);
  const [openMenuChapterId, setOpenMenuChapterId] = useState<number | null>(null);
  const [deleteConfirm, setDeleteConfirm] = useState<
    | { kind: 'chapter'; item: ChapterRow }
    | { kind: 'material'; item: MaterialRow }
    | null
  >(null);
  const [deleteBusy, setDeleteBusy] = useState(false);

  useEffect(() => {
    if (openMenuChapterId === null) return;
    function handleOutside(ev: MouseEvent) {
      const target = ev.target as HTMLElement | null;
      if (!target?.closest('[data-chapter-menu]')) {
        setOpenMenuChapterId(null);
      }
    }
    function handleEsc(ev: KeyboardEvent) {
      if (ev.key === 'Escape') setOpenMenuChapterId(null);
    }
    document.addEventListener('mousedown', handleOutside);
    document.addEventListener('keydown', handleEsc);
    return () => {
      document.removeEventListener('mousedown', handleOutside);
      document.removeEventListener('keydown', handleEsc);
    };
  }, [openMenuChapterId]);

  const loadCoursesAndContent = useCallback(async () => {
    const { data: cData } = await supabase
      .from('courses')
      .select('id, code, name, name_ar, description, credit_hours')
      .order('code');
    const courseList = (cData ?? []) as CourseRow[];
    setCourses(courseList);

    const activeId =
      selectedCourseId && courseList.some((c) => c.id === selectedCourseId)
        ? selectedCourseId
        : paramCourseId && courseList.some((c) => c.id === paramCourseId)
          ? paramCourseId
          : courseList[0]?.id ?? 0;

    if (activeId && activeId !== selectedCourseId) {
      setSelectedCourseId(activeId);
    }

    if (!activeId) {
      setChapters([]);
      setMaterials([]);
      return;
    }

    const { data: chData } = await supabase
      .from('chapters')
      .select('id, course_id, chapter_number, order_index, title, category, published_at, created_at')
      .eq('course_id', activeId)
      .order('order_index', { ascending: true })
      .order('chapter_number', { ascending: true })
      .order('id', { ascending: true });

    const chList = (chData ?? []) as ChapterRow[];
    setChapters(chList);

    if (chList.length > 0) {
      setExpanded((prev) =>
        Object.keys(prev).length > 0 ? prev : { [chList[0].id]: true },
      );
      const { data: matData } = await supabase
        .from('materials')
        .select('*')
        .in('chapter_id', chList.map((c) => c.id))
        .order('order_index', { ascending: true })
        .order('id', { ascending: true });
      setMaterials((matData ?? []) as MaterialRow[]);
    } else {
      setMaterials([]);
    }
  }, [selectedCourseId, paramCourseId]);

  const { loading, refreshing, refreshNow } = useRealtimeSync({
    channelKey: `course-materials-${selectedCourseId || 'all'}`,
    tables: MATERIALS_TABLES,
    onLoad: loadCoursesAndContent,
  });

  useEffect(() => {
    if (selectedCourseId) {
      void loadCoursesAndContent();
    }
  }, [selectedCourseId, loadCoursesAndContent]);

  const selectedCourse = useMemo(
    () => courses.find((c) => c.id === selectedCourseId) ?? null,
    [courses, selectedCourseId],
  );

  const materialsByChapter = useMemo(() => {
    const map = new Map<number, MaterialRow[]>();
    for (const m of materials) {
      const arr = map.get(m.chapter_id) ?? [];
      arr.push(m);
      map.set(m.chapter_id, arr);
    }
    return map;
  }, [materials]);

  const stats = useMemo(() => {
    const publishedCount = chapters.filter((c) => Boolean(c.published_at)).length;
    const totalSize = materials.reduce((sum, m) => sum + (m.size_bytes ?? 0), 0);
    return { publishedCount, totalChapters: chapters.length, totalMaterials: materials.length, totalSize };
  }, [chapters, materials]);

  function handleCourseChange(newId: number) {
    setSelectedCourseId(newId);
    setExpanded({});
    setReorderMode(false);
    if (newId) {
      searchParams.set('courseId', String(newId));
    } else {
      searchParams.delete('courseId');
    }
    setSearchParams(searchParams, { replace: true });
  }

  function getNextChapterNumber(category: ChapterContentType, excludeChapterId?: number) {
    const sameCat = chapters.filter(
      (c) => (c.category ?? 'lecture') === category && c.id !== excludeChapterId,
    );
    if (sameCat.length === 0) return 1;
    return (
      sameCat.reduce((m, c) => Math.max(m, c.chapter_number ?? c.order_index ?? 0), 0) + 1
    );
  }

  function getAutoChapterTitle(category: ChapterContentType, num: number) {
    if (isRTL) {
      const femOrd = [
        '',
        'الأولى',
        'الثانية',
        'الثالثة',
        'الرابعة',
        'الخامسة',
        'السادسة',
        'السابعة',
        'الثامنة',
        'التاسعة',
        'العاشرة',
      ];
      const mascOrd = [
        '',
        'الأول',
        'الثاني',
        'الثالث',
        'الرابع',
        'الخامس',
        'السادس',
        'السابع',
        'الثامن',
        'التاسع',
        'العاشر',
      ];
      if (category === 'lab') {
        return num <= 10 ? `المعمل ${mascOrd[num]}` : `المعمل ${num}`;
      }
      if (category === 'practice') {
        return num <= 10 ? `التمارين ${femOrd[num]}` : `التمارين ${num}`;
      }
      return num <= 10 ? `المحاضرة ${femOrd[num]}` : `المحاضرة ${num}`;
    }

    const enOrd = [
      '',
      'First',
      'Second',
      'Third',
      'Fourth',
      'Fifth',
      'Sixth',
      'Seventh',
      'Eighth',
      'Ninth',
      'Tenth',
    ];
    const typeWord =
      category === 'lab' ? 'Lab' : category === 'practice' ? 'Practice' : 'Lecture';
    return num <= 10 ? `${enOrd[num]} ${typeWord}` : `${typeWord} ${num}`;
  }

  function openNewChapterModal() {
    const initialType: ChapterContentType =
      contentTypeFilter === 'all' ? 'lecture' : contentTypeFilter;
    const nextNum = getNextChapterNumber(initialType);
    setEditingChapter(null);
    setChContentType(initialType);
    setChTitle(getAutoChapterTitle(initialType, nextNum));
    setChAutoTitle(true);
    setChPublishNow(true);
    setChNotifyStudents(true);
    setChErr(null);
    setChapterModalOpen(true);
  }

  function openEditChapterModal(ch: ChapterRow) {
    setEditingChapter(ch);
    setChTitle(ch.title);
    setChContentType(ch.category ?? 'lecture');
    setChAutoTitle(false);
    setChPublishNow(Boolean(ch.published_at));
    setChNotifyStudents(false);
    setChErr(null);
    setChapterModalOpen(true);
  }

  async function persistChapterOrder(ordered: ChapterRow[]) {
    const updates = ordered.map((ch, idx) => {
      const nextNum = idx + 1;
      return supabase
        .from('chapters')
        .update({ chapter_number: nextNum, order_index: nextNum })
        .eq('id', ch.id);
    });
    await Promise.all(updates);
  }

  async function handleMoveChapter(chapterId: number, delta: -1 | 1) {
    const targetChapter = chapters.find((c) => c.id === chapterId);
    if (!targetChapter) return;
    const cat = targetChapter.category ?? 'lecture';
    const catList = chapters.filter((c) => (c.category ?? 'lecture') === cat);
    const index = catList.findIndex((c) => c.id === chapterId);
    const targetIdx = index + delta;
    if (index < 0 || targetIdx < 0 || targetIdx >= catList.length) return;
    setBusyChapterId(chapterId);
    try {
      const reordered = [...catList];
      const [moved] = reordered.splice(index, 1);
      reordered.splice(targetIdx, 0, moved);
      await persistChapterOrder(reordered);
      await refreshNow();
    } finally {
      setBusyChapterId(null);
    }
  }

  async function handleMoveMaterial(chapterId: number, index: number, delta: -1 | 1) {
    const list = materialsByChapter.get(chapterId) ?? [];
    const targetIdx = index + delta;
    if (targetIdx < 0 || targetIdx >= list.length) return;
    const mat = list[index];
    setBusyMatId(mat.id);
    try {
      const reordered = [...list];
      const [moved] = reordered.splice(index, 1);
      reordered.splice(targetIdx, 0, moved);
      await Promise.all(
        reordered.map((m, idx) =>
          supabase.from('materials').update({ order_index: idx + 1 }).eq('id', m.id),
        ),
      );
      await refreshNow();
    } finally {
      setBusyMatId(null);
    }
  }

  async function handleSaveChapter(e: React.FormEvent) {
    e.preventDefault();
    if (!selectedCourse) return;
    setChErr(null);
    const cleanTitle = chTitle.trim();
    if (!cleanTitle) {
      setChErr('Please enter a chapter title');
      return;
    }

    setChBusy(true);
    try {
      if (editingChapter) {
        const wasPublished = Boolean(editingChapter.published_at);
        const publishedAt = chPublishNow
          ? editingChapter.published_at ?? new Date().toISOString()
          : null;
        const prevCat = editingChapter.category ?? 'lecture';
        const categoryChanged = prevCat !== chContentType;
        const nextNumForCat = categoryChanged
          ? getNextChapterNumber(chContentType, editingChapter.id)
          : undefined;
        const { error } = await supabase
          .from('chapters')
          .update({
            title: cleanTitle,
            category: chContentType,
            published_at: publishedAt,
            ...(categoryChanged && nextNumForCat !== undefined
              ? { chapter_number: nextNumForCat, order_index: nextNumForCat }
              : {}),
          })
          .eq('id', editingChapter.id);
        if (error) throw error;

        if (categoryChanged) {
          const oldRemaining = chapters.filter(
            (c) => c.id !== editingChapter.id && (c.category ?? 'lecture') === prevCat,
          );
          if (oldRemaining.length > 0) {
            await persistChapterOrder(oldRemaining);
          }
        }

        if (!wasPublished && chPublishNow && chNotifyStudents) {
          await callEdgeFunction('course-notify', {
            action: 'publish_chapter',
            course_id: selectedCourse.id,
            chapter_id: editingChapter.id,
            chapter_title: cleanTitle,
          }).catch(() => {});
        }
      } else {
        const nextNum = getNextChapterNumber(chContentType);
        const publishedAt = chPublishNow ? new Date().toISOString() : null;
        const { data: inserted, error } = await supabase
          .from('chapters')
          .insert({
            course_id: selectedCourse.id,
            chapter_number: nextNum,
            order_index: nextNum,
            title: cleanTitle,
            category: chContentType,
            published_at: publishedAt,
          })
          .select('id')
          .single();
        if (error) throw error;

        if (inserted?.id) {
          setExpanded((prev) => ({ ...prev, [inserted.id]: true }));
          if (chPublishNow && chNotifyStudents) {
            await callEdgeFunction('course-notify', {
              action: 'publish_chapter',
              course_id: selectedCourse.id,
              chapter_id: inserted.id,
              chapter_title: cleanTitle,
            }).catch(() => {});
          }
        }
      }

      setChapterModalOpen(false);
      await refreshNow();
    } catch (e2) {
      const msg =
        e2 instanceof Error
          ? e2.message
          : typeof e2 === 'object' && e2 !== null && 'message' in e2
            ? String((e2 as { message: unknown }).message)
            : 'Failed to save chapter';
      setChErr(msg);
    } finally {
      setChBusy(false);
    }
  }

  async function handleToggleChapterPublish(ch: ChapterRow) {
    if (!selectedCourse) return;
    setBusyChapterId(ch.id);
    try {
      const nextPublishedAt = ch.published_at ? null : new Date().toISOString();
      const { error } = await supabase
        .from('chapters')
        .update({ published_at: nextPublishedAt })
        .eq('id', ch.id);
      if (error) throw error;

      if (!ch.published_at && nextPublishedAt) {
        await callEdgeFunction('course-notify', {
          action: 'publish_chapter',
          course_id: selectedCourse.id,
          chapter_id: ch.id,
          chapter_title: ch.title,
        }).catch(() => {});
      }
      await refreshNow();
    } finally {
      setBusyChapterId(null);
    }
  }

  async function handleConfirmDelete() {
    if (!selectedCourse || !deleteConfirm) return;
    setDeleteBusy(true);
    try {
      if (deleteConfirm.kind === 'chapter') {
        const ch = deleteConfirm.item;
        setBusyChapterId(ch.id);
        try {
          const chMats = materialsByChapter.get(ch.id) ?? [];
          for (const m of chMats) {
            if (m.r2_key) await deleteCourseMaterialFile(selectedCourse.id, m.r2_key);
          }
          await supabase.from('chapters').delete().eq('id', ch.id);
          const chCat = ch.category ?? 'lecture';
          const remaining = chapters.filter(
            (c) => c.id !== ch.id && (c.category ?? 'lecture') === chCat,
          );
          if (remaining.length > 0) {
            await persistChapterOrder(remaining);
          }
          await refreshNow();
        } finally {
          setBusyChapterId(null);
        }
      } else {
        const mat = deleteConfirm.item;
        setBusyMatId(mat.id);
        try {
          if (mat.r2_key) {
            await deleteCourseMaterialFile(selectedCourse.id, mat.r2_key);
          }
          await supabase.from('materials').delete().eq('id', mat.id);
          const remaining = (materialsByChapter.get(mat.chapter_id) ?? []).filter(
            (m) => m.id !== mat.id,
          );
          await Promise.all(
            remaining.map((m, idx) =>
              supabase.from('materials').update({ order_index: idx + 1 }).eq('id', m.id),
            ),
          );
          await refreshNow();
        } finally {
          setBusyMatId(null);
        }
      }
      setDeleteConfirm(null);
    } finally {
      setDeleteBusy(false);
    }
  }

  function getNextOrderIndex(chapterId: number): number {
    const list = materialsByChapter.get(chapterId) ?? [];
    return list.reduce((m, x) => Math.max(m, x.order_index ?? 0), 0) + 1;
  }

  return (
    <div className="space-y-5">
      <LoadingBar active={loading || refreshing || busyChapterId !== null || busyMatId !== null} />

      {/* Header */}
      <div className="flex items-start sm:items-center justify-between gap-3">
        <div className="min-w-0">
          <h1 className="text-xl sm:text-2xl font-extrabold text-[#1A1A1A]">{t('navCourseMaterials')}</h1>
          <p className="hidden sm:block text-xs text-[#5F5A54] mt-1">{t('courseMaterialsSub')}</p>
        </div>
        <button
          onClick={openNewChapterModal}
          disabled={!selectedCourse}
          className="inline-flex items-center justify-center gap-1.5 sm:gap-2 px-3 py-2 sm:px-4 sm:py-2.5 rounded-xl bg-[#C46339] hover:bg-[#b0552f] disabled:opacity-50 text-white text-xs sm:text-sm font-bold cursor-pointer shrink-0 whitespace-nowrap"
        >
          <FolderPlus className="w-4 h-4" />
          {t('addChapterBtn')}
        </button>
      </div>

      {/* Course Selector + Summary Stats */}
      <div className="bg-white rounded-2xl border border-[#E6DDD2] p-4 flex flex-col md:flex-row md:items-center justify-between gap-4">
        <div className="flex-1 min-w-0">
          <label className="block text-[11px] font-bold text-[#5F5A54] mb-1">{t('selectCourseLabel')}</label>
          <select
            value={selectedCourseId}
            onChange={(e) => handleCourseChange(Number(e.target.value))}
            disabled={courses.length === 0}
            className="w-full md:max-w-md px-3.5 py-2.5 rounded-xl border border-[#E6DDD2] bg-[#FAF7F2]/60 text-sm font-bold"
          >
            {courses.length === 0 ? (
              <option value={0}>{t('noCourses')}</option>
            ) : (
              courses.map((c) => (
                <option key={c.id} value={c.id}>
                  {isRTL ? c.name_ar || c.name : c.name} ({c.code})
                </option>
              ))
            )}
          </select>
        </div>

        {selectedCourse && (
          <div className="grid grid-cols-3 gap-2.5 sm:gap-4 shrink-0">
            <div className="rounded-xl bg-[#FAF7F2] border border-[#E6DDD2] px-3 py-2 text-center">
              <p className="text-base sm:text-lg font-extrabold text-[#1A1A1A]">
                {stats.publishedCount}/{stats.totalChapters}
              </p>
              <p className="text-[11px] font-bold text-[#5F5A54]">{t('publishedChaptersStat')}</p>
            </div>
            <div className="rounded-xl bg-[#FAF7F2] border border-[#E6DDD2] px-3 py-2 text-center">
              <p className="text-base sm:text-lg font-extrabold text-[#1A1A1A]">{stats.totalMaterials}</p>
              <p className="text-[11px] font-bold text-[#5F5A54]">{t('totalFilesStat')}</p>
            </div>
            <div className="rounded-xl bg-[#FAF7F2] border border-[#E6DDD2] px-3 py-2 text-center">
              <p className="text-base sm:text-lg font-extrabold text-[#1A1A1A]" dir="ltr">
                {formatBytes(stats.totalSize)}
              </p>
              <p className="text-[11px] font-bold text-[#5F5A54]">{t('totalSizeStat')}</p>
            </div>
          </div>
        )}
      </div>

      {/* Chapters & Materials */}
      {loading ? (
        <LoadingPanel />
      ) : !selectedCourse ? (
        <div className="bg-white rounded-2xl border border-[#E6DDD2] p-12 text-center space-y-2">
          <BookOpen className="w-10 h-10 text-[#5F5A54]/60 mx-auto" />
          <p className="text-sm font-bold text-[#5F5A54]">{t('noCourses')}</p>
        </div>
      ) : chapters.length === 0 ? (
        <div className="bg-white rounded-2xl border border-[#E6DDD2] p-12 text-center space-y-3">
          <Layers className="w-10 h-10 text-[#5F5A54]/60 mx-auto" />
          <p className="text-sm font-bold text-[#5F5A54]">{t('noChaptersYet')}</p>
          <button
            onClick={openNewChapterModal}
            className="inline-flex items-center gap-2 px-4 py-2 rounded-xl bg-[#C46339] text-white text-xs font-extrabold cursor-pointer"
          >
            <Plus className="w-4 h-4" />
            {t('addChapterBtn')}
          </button>
        </div>
      ) : (
        <div className="space-y-3">
          <div className="flex flex-wrap items-center justify-between gap-3 px-1">
            <div className="flex flex-wrap items-center gap-2">
              <h2 className="text-sm font-extrabold text-[#1A1A1A]">{t('chaptersTitle')}</h2>
              <div className="flex items-center gap-1">
                {(
                  [
                    ['all', t('allContentTypes')],
                    ['lecture', t('chapterTypeLecture')],
                    ['lab', t('chapterTypeLab')],
                    ['practice', t('chapterTypePractice')],
                  ] as Array<['all' | ChapterContentType, string]>
                ).map(([ct, label]) => (
                  <button
                    key={ct}
                    type="button"
                    onClick={() => setContentTypeFilter(ct)}
                    className={`px-2.5 py-1 rounded-full text-[11px] font-bold cursor-pointer transition-colors ${
                      contentTypeFilter === ct
                        ? 'bg-[#C46339] text-white'
                        : 'bg-white border border-[#E6DDD2] text-[#5F5A54] hover:text-[#1A1A1A]'
                    }`}
                  >
                    {label}
                  </button>
                ))}
              </div>
            </div>
            <button
              type="button"
              role="switch"
              aria-checked={reorderMode}
              onClick={() => setReorderMode((v) => !v)}
              className={`inline-flex items-center gap-2 px-3 py-1.5 rounded-full border text-xs font-bold transition-colors cursor-pointer ${
                reorderMode
                  ? 'bg-[#1B1B1B] text-white border-[#1B1B1B]'
                  : 'bg-white text-[#5F5A54] border-[#E6DDD2] hover:text-[#1A1A1A]'
              }`}
            >
              <ArrowUpDown className="w-3.5 h-3.5" />
              <span>{t('reorderModeLabel')}</span>
              <span
                className={`w-7 h-4 rounded-full p-0.5 transition-colors flex items-center ${
                  reorderMode ? 'bg-[#C46339] justify-end' : 'bg-[#E6DDD2] justify-start'
                }`}
              >
                <span className="w-3 h-3 rounded-full bg-white shadow-sm" />
              </span>
            </button>
          </div>
          {chapters
            .filter((ch) => contentTypeFilter === 'all' || (ch.category ?? 'lecture') === contentTypeFilter)
            .map((ch) => {
            const chMats = materialsByChapter.get(ch.id) ?? [];
            const chSize = chMats.reduce((s, m) => s + (m.size_bytes ?? 0), 0);
            const isOpen = Boolean(expanded[ch.id]);
            const isPub = Boolean(ch.published_at);
            const chCat = ch.category ?? 'lecture';
            const catList = chapters.filter((item) => (item.category ?? 'lecture') === chCat);
            const catIdx = catList.findIndex((item) => item.id === ch.id);

            return (
              <div
                key={ch.id}
                className="bg-white rounded-2xl border border-[#E6DDD2]"
              >
                {/* Chapter Header */}
                <div
                  className={`p-3 sm:p-4 flex items-center justify-between gap-2 sm:gap-3 bg-[#FAF7F2]/60 rounded-t-2xl ${
                    isOpen ? 'border-b border-[#E6DDD2]' : 'rounded-b-2xl'
                  }`}
                >
                  <button
                    type="button"
                    onClick={() => setExpanded((p) => ({ ...p, [ch.id]: !p[ch.id] }))}
                    className="flex items-center gap-2.5 sm:gap-3 text-start min-w-0 flex-1 cursor-pointer"
                  >
                    <span
                      className={`w-8 h-8 rounded-xl text-xs font-extrabold flex items-center justify-center shrink-0 ${
                        chCat === 'lab'
                          ? 'bg-[#E3F2FD] text-[#1565C0]'
                          : chCat === 'practice'
                            ? 'bg-[#E6F7EE] text-[#00A450]'
                            : 'bg-[#F6ECE4] text-[#C46339]'
                      }`}
                    >
                      {String(ch.chapter_number ?? ch.order_index).padStart(2, '0')}
                    </span>
                    <div className="min-w-0 flex-1">
                      <div className="flex flex-wrap items-center gap-2">
                        <h3 className="font-extrabold text-sm sm:text-base text-[#1A1A1A] truncate">
                          {ch.title}
                        </h3>
                        {contentTypeFilter === 'all' && (
                          <span className="text-[11px] font-bold px-2 py-0.5 rounded-full bg-[#F6ECE4] text-[#C46339]">
                            {chCat === 'lab'
                              ? t('chapterTypeLab')
                              : chCat === 'practice'
                                ? t('chapterTypePractice')
                                : t('chapterTypeLecture')}
                          </span>
                        )}
                        <span
                          className={`text-[11px] font-bold px-2 py-0.5 rounded-full ${
                            isPub
                              ? 'bg-[#E6F7EE] text-[#00A450]'
                              : 'bg-[#FFF4E0] text-[#8D5500]'
                          }`}
                        >
                          {isPub ? t('publishedBadge') : t('draftBadge')}
                        </span>
                      </div>
                      <p className="text-xs text-[#5F5A54] mt-0.5">
                        {chMats.length} {t('totalFilesStat')}
                        {chSize > 0 ? ` · ${formatBytes(chSize)}` : ''}
                      </p>
                    </div>
                    {isOpen ? (
                      <ChevronUp className="w-4 h-4 text-[#5F5A54] shrink-0" />
                    ) : (
                      <ChevronDown className="w-4 h-4 text-[#5F5A54] shrink-0" />
                    )}
                  </button>

                  <div className="flex items-center gap-1 sm:gap-1.5 shrink-0">
                    {reorderMode && (
                      <div className="inline-flex items-center rounded-lg border border-[#E6DDD2] bg-white overflow-hidden">
                        <button
                          type="button"
                          disabled={catIdx <= 0 || busyChapterId === ch.id}
                          onClick={() => handleMoveChapter(ch.id, -1)}
                          title={t('moveUpLabel')}
                          className="p-1.5 text-[#5F5A54] hover:bg-[#FAF7F2] hover:text-[#1A1A1A] cursor-pointer disabled:opacity-35 disabled:cursor-not-allowed"
                        >
                          <ArrowUp className="w-3.5 h-3.5" />
                        </button>
                        <button
                          type="button"
                          disabled={catIdx < 0 || catIdx >= catList.length - 1 || busyChapterId === ch.id}
                          onClick={() => handleMoveChapter(ch.id, 1)}
                          title={t('moveDownLabel')}
                          className="p-1.5 border-s border-[#E6DDD2] text-[#5F5A54] hover:bg-[#FAF7F2] hover:text-[#1A1A1A] cursor-pointer disabled:opacity-35 disabled:cursor-not-allowed"
                        >
                          <ArrowDown className="w-3.5 h-3.5" />
                        </button>
                      </div>
                    )}

                    <button
                      type="button"
                      onClick={() => {
                        setExpanded((p) => ({ ...p, [ch.id]: true }));
                        setMatChapter(ch);
                        setEditingMat(null);
                        setMatModalOpen(true);
                      }}
                      title={t('addMaterialBtn')}
                      aria-label={t('addMaterialBtn')}
                      className="inline-flex items-center gap-1.5 p-1.5 sm:px-3 sm:py-1.5 rounded-lg sm:rounded-xl bg-[#C46339] hover:bg-[#b0552f] text-white text-xs font-bold cursor-pointer"
                    >
                      <Plus className="w-4 h-4 sm:w-3.5 sm:h-3.5" />
                      <span className="hidden sm:inline">{t('addMaterialBtn')}</span>
                    </button>

                    {/* Floating Chapter Actions Menu */}
                    <div className="relative" data-chapter-menu>
                      <button
                        type="button"
                        disabled={busyChapterId === ch.id}
                        onClick={() =>
                          setOpenMenuChapterId((prev) => (prev === ch.id ? null : ch.id))
                        }
                        className="p-1.5 rounded-lg border border-[#E6DDD2] bg-white text-[#5F5A54] hover:text-[#1A1A1A] hover:bg-[#FAF7F2] cursor-pointer disabled:opacity-50"
                        aria-label="Chapter options"
                      >
                        {busyChapterId === ch.id ? (
                          <Loader2 className="w-4 h-4 animate-spin" />
                        ) : (
                          <MoreVertical className="w-4 h-4" />
                        )}
                      </button>

                      {openMenuChapterId === ch.id && (
                        <div className="absolute end-0 mt-1.5 z-30 min-w-[180px] rounded-xl bg-white border border-[#E6DDD2] shadow-lg py-1.5">
                          <button
                            type="button"
                            onClick={() => {
                              setOpenMenuChapterId(null);
                              void handleToggleChapterPublish(ch);
                            }}
                            className="w-full px-3.5 py-2 text-start text-xs font-bold text-[#1A1A1A] hover:bg-[#FAF7F2] flex items-center gap-2 cursor-pointer"
                          >
                            <Send className="w-3.5 h-3.5 text-[#00A450]" />
                            {isPub ? t('unpublishChapterBtn') : t('publishChapterBtn')}
                          </button>

                          <button
                            type="button"
                            onClick={() => {
                              setOpenMenuChapterId(null);
                              openEditChapterModal(ch);
                            }}
                            className="w-full px-3.5 py-2 text-start text-xs font-bold text-[#1A1A1A] hover:bg-[#FAF7F2] flex items-center gap-2 cursor-pointer"
                          >
                            <Edit3 className="w-3.5 h-3.5 text-[#5F5A54]" />
                            {t('editChapterBtn')}
                          </button>

                          <div className="my-1 border-t border-[#E6DDD2]" />

                          <button
                            type="button"
                            onClick={() => {
                              setOpenMenuChapterId(null);
                              setDeleteConfirm({ kind: 'chapter', item: ch });
                            }}
                            className="w-full px-3.5 py-2 text-start text-xs font-bold text-[#C62828] hover:bg-[#FDECEC] flex items-center gap-2 cursor-pointer"
                          >
                            <Trash2 className="w-3.5 h-3.5" />
                            {t('deleteLabel')}
                          </button>
                        </div>
                      )}
                    </div>
                  </div>
                </div>

                {/* Chapter Materials */}
                {isOpen && (
                  <div className="divide-y divide-[#E6DDD2] rounded-b-2xl overflow-hidden">
                    {chMats.length === 0 ? (
                      <div className="p-6 text-center text-xs font-semibold text-[#5F5A54]">
                        {t('noMaterialsInChapter')}
                      </div>
                    ) : (
                      chMats.map((m, mIdx) => {
                        const openUrl = m.type === 'link' ? m.url : getPublicPromptUrl(m.r2_key);
                        const dur = formatDuration(m.duration_sec);
                        return (
                          <div
                            key={m.id}
                            className="px-4 py-3 flex flex-col sm:flex-row sm:items-center justify-between gap-2.5 hover:bg-[#FAF7F2]/50"
                          >
                            <div className="flex items-start sm:items-center gap-3 min-w-0 flex-1">
                              <div className="w-8 h-8 rounded-lg bg-[#FAF7F2] border border-[#E6DDD2] flex items-center justify-center shrink-0">
                                <MaterialTypeIcon type={m.type} />
                              </div>
                              <div className="min-w-0 flex-1">
                                <div className="flex flex-wrap items-center gap-2">
                                  <p className="font-bold text-sm text-[#1A1A1A] break-words">{m.title}</p>
                                  <span className="text-[10px] font-extrabold uppercase px-2 py-0.5 rounded-full bg-[#FAF7F2] border border-[#E6DDD2] text-[#5F5A54]">
                                    {m.type}
                                  </span>
                                  {m.version > 1 && (
                                    <span className="text-[10px] font-bold px-1.5 py-0.5 rounded-full bg-[#FDF3E4] text-[#D08030]">
                                      v{m.version}
                                    </span>
                                  )}
                                </div>
                                <div className="flex flex-wrap items-center gap-2.5 text-[11px] text-[#5F5A54] mt-0.5">
                                  {m.original_filename && (
                                    <span className="truncate max-w-[260px]" dir="ltr">
                                      {m.original_filename}
                                    </span>
                                  )}
                                  {m.size_bytes != null && m.size_bytes > 0 && (
                                    <span dir="ltr">{formatBytes(m.size_bytes)}</span>
                                  )}
                                  {dur && <span dir="ltr">{dur}</span>}
                                  {m.page_count != null && m.page_count > 0 && (
                                    <span>{m.page_count}p</span>
                                  )}
                                  {m.type === 'link' && m.url && (
                                    <span className="truncate max-w-[260px]" dir="ltr">
                                      {m.url}
                                    </span>
                                  )}
                                </div>
                              </div>
                            </div>

                            <div className="flex items-center justify-end gap-1.5 shrink-0">
                              {reorderMode && (
                                <div className="inline-flex items-center rounded-lg border border-[#E6DDD2] bg-white overflow-hidden">
                                  <button
                                    type="button"
                                    disabled={mIdx === 0 || busyMatId === m.id}
                                    onClick={() => handleMoveMaterial(ch.id, mIdx, -1)}
                                    title={t('moveUpLabel')}
                                    className="p-1.5 text-[#5F5A54] hover:bg-[#FAF7F2] hover:text-[#1A1A1A] cursor-pointer disabled:opacity-35 disabled:cursor-not-allowed"
                                  >
                                    <ArrowUp className="w-3.5 h-3.5" />
                                  </button>
                                  <button
                                    type="button"
                                    disabled={mIdx === chMats.length - 1 || busyMatId === m.id}
                                    onClick={() => handleMoveMaterial(ch.id, mIdx, 1)}
                                    title={t('moveDownLabel')}
                                    className="p-1.5 border-s border-[#E6DDD2] text-[#5F5A54] hover:bg-[#FAF7F2] hover:text-[#1A1A1A] cursor-pointer disabled:opacity-35 disabled:cursor-not-allowed"
                                  >
                                    <ArrowDown className="w-3.5 h-3.5" />
                                  </button>
                                </div>
                              )}
                              {openUrl && (
                                <a
                                  href={openUrl}
                                  target="_blank"
                                  rel="noreferrer"
                                  className="inline-flex items-center gap-1 px-2.5 py-1.5 rounded-lg border border-[#E6DDD2] bg-white hover:bg-[#FAF7F2] text-xs font-bold text-[#1A1A1A]"
                                >
                                  <ExternalLink className="w-3.5 h-3.5" />
                                  {t('openFileBtn')}
                                </a>
                              )}
                              <button
                                type="button"
                                onClick={() => {
                                  setMatChapter(ch);
                                  setEditingMat(m);
                                  setMatModalOpen(true);
                                }}
                                title={t('editMaterialBtn')}
                                className="p-1.5 rounded-lg border border-[#E6DDD2] bg-white text-[#5F5A54] hover:text-[#1A1A1A] cursor-pointer"
                              >
                                <Edit3 className="w-3.5 h-3.5" />
                              </button>
                              <button
                                type="button"
                                disabled={busyMatId === m.id}
                                onClick={() => setDeleteConfirm({ kind: 'material', item: m })}
                                title={t('deleteLabel')}
                                className="p-1.5 rounded-lg border border-[#E6DDD2] bg-white text-[#C62828] hover:bg-[#FDECEC] cursor-pointer disabled:opacity-50"
                              >
                                {busyMatId === m.id ? (
                                  <Loader2 className="w-3.5 h-3.5 animate-spin" />
                                ) : (
                                  <Trash2 className="w-3.5 h-3.5" />
                                )}
                              </button>
                            </div>
                          </div>
                        );
                      })
                    )}
                  </div>
                )}
              </div>
            );
          })}
        </div>
      )}

      {/* Add / Edit Chapter Modal */}
      {chapterModalOpen && (
        <div className="fixed inset-0 z-50 bg-black/50 flex items-center justify-center p-4">
          <form
            onSubmit={handleSaveChapter}
            className="bg-white rounded-2xl border border-[#E6DDD2] w-full max-w-md overflow-hidden shadow-xl"
          >
            <div className="px-5 py-4 bg-[#1B1B1B] text-white border-b-[3px] border-[#D08030] flex items-center justify-between">
              <h3 className="font-extrabold text-base">
                {editingChapter ? t('editChapterBtn') : t('addChapterBtn')}
              </h3>
              <button
                type="button"
                disabled={chBusy}
                onClick={() => setChapterModalOpen(false)}
                className="cursor-pointer"
              >
                <X className="w-5 h-5" />
              </button>
            </div>
            <div className="p-5 space-y-3.5">
              {chErr && (
                <div className="rounded-xl bg-[#FDECEC] text-[#C62828] text-xs font-bold px-3 py-2">
                  {chErr}
                </div>
              )}
              <div>
                <div className="flex items-center justify-between gap-2 mb-1">
                  <label className="block text-xs font-bold text-[#5F5A54]">
                    {t('chapterTitleLabel')}
                  </label>
                  <button
                    type="button"
                    onClick={() => {
                      const nextNum = editingChapter
                        ? (editingChapter.category ?? 'lecture') === chContentType
                          ? (editingChapter.chapter_number ?? editingChapter.order_index ?? 1)
                          : getNextChapterNumber(chContentType, editingChapter.id)
                        : getNextChapterNumber(chContentType);
                      setChTitle(getAutoChapterTitle(chContentType, nextNum));
                      setChAutoTitle(true);
                    }}
                    className="text-[11px] font-bold text-[#C46339] hover:underline cursor-pointer"
                  >
                    {isRTL ? 'تسمية تلقائية' : 'Auto name'}
                  </button>
                </div>
                <input
                  type="text"
                  required
                  value={chTitle}
                  onChange={(e) => {
                    setChTitle(e.target.value);
                    setChAutoTitle(false);
                  }}
                  placeholder={isRTL ? 'مثال: المحاضرة الأولى' : 'e.g. First Lecture'}
                  className="w-full px-3 py-2 rounded-xl border border-[#E6DDD2] text-sm"
                />
                <p className="text-[11px] text-[#5F5A54] mt-1">{t('autoOrderHint')}</p>
              </div>
              <div>
                <label className="block text-xs font-bold text-[#5F5A54] mb-1">
                  {t('chapterTypeLabel')}
                </label>
                <select
                  value={chContentType}
                  onChange={(e) => {
                    const nextType = e.target.value as ChapterContentType;
                    setChContentType(nextType);
                    if (!editingChapter && chAutoTitle) {
                      setChTitle(getAutoChapterTitle(nextType, getNextChapterNumber(nextType)));
                    }
                  }}
                  className="w-full px-3 py-2 rounded-xl border border-[#E6DDD2] text-sm bg-white"
                >
                  <option value="lecture">{t('chapterTypeLecture')}</option>
                  <option value="lab">{t('chapterTypeLab')}</option>
                  <option value="practice">{t('chapterTypePractice')}</option>
                </select>
              </div>
              <label className="flex items-center gap-2.5 text-xs font-bold text-[#1A1A1A] cursor-pointer">
                <input
                  type="checkbox"
                  checked={chPublishNow}
                  onChange={(e) => setChPublishNow(e.target.checked)}
                  className="accent-[#C46339] w-4 h-4"
                />
                {t('publishNowLabel')}
              </label>
              {chPublishNow && (!editingChapter || !editingChapter.published_at) && (
                <label className="flex items-center gap-2.5 text-xs font-bold text-[#5F5A54] cursor-pointer ps-6">
                  <input
                    type="checkbox"
                    checked={chNotifyStudents}
                    onChange={(e) => setChNotifyStudents(e.target.checked)}
                    className="accent-[#C46339] w-4 h-4"
                  />
                  {t('notifyStudentsLabel')}
                </label>
              )}
            </div>
            <div className="px-5 py-3.5 bg-[#FAF7F2] border-t border-[#E6DDD2] flex justify-end gap-2">
              <button
                type="button"
                disabled={chBusy}
                onClick={() => setChapterModalOpen(false)}
                className="px-4 py-2 rounded-xl border border-[#E6DDD2] bg-white text-xs font-bold cursor-pointer"
              >
                {t('cancel')}
              </button>
              <button
                type="submit"
                disabled={chBusy}
                className="inline-flex items-center gap-1.5 px-4 py-2 rounded-xl bg-[#C46339] disabled:opacity-60 text-white text-xs font-extrabold cursor-pointer"
              >
                {chBusy && <Loader2 className="w-3.5 h-3.5 animate-spin" />}
                {chBusy ? t('saving') : t('saveChapterBtn')}
              </button>
            </div>
          </form>
        </div>
      )}

      <MaterialModal
        open={matModalOpen}
        course={selectedCourse}
        chapter={matChapter}
        editing={editingMat}
        nextOrderIndex={matChapter ? getNextOrderIndex(matChapter.id) : 1}
        onClose={() => setMatModalOpen(false)}
        onSaved={() => void refreshNow()}
      />

      {/* Delete Confirmation Modal */}
      {deleteConfirm && (
        <div className="fixed inset-0 z-50 bg-black/50 flex items-center justify-center p-4">
          <div className="bg-white rounded-2xl border border-[#E6DDD2] w-full max-w-md overflow-hidden shadow-2xl">
            <div className="px-5 py-4 bg-[#1B1B1B] text-white border-b-[3px] border-[#C62828] flex items-center justify-between">
              <div className="flex items-center gap-2">
                <AlertTriangle className="w-4 h-4 text-[#F87171]" />
                <h3 className="font-extrabold text-base">
                  {deleteConfirm.kind === 'chapter'
                    ? t('deleteChapterTitle')
                    : t('deleteMaterialTitle')}
                </h3>
              </div>
              <button
                type="button"
                disabled={deleteBusy}
                onClick={() => setDeleteConfirm(null)}
                className="cursor-pointer disabled:opacity-40"
              >
                <X className="w-5 h-5" />
              </button>
            </div>

            <div className="p-5 space-y-2.5">
              <p className="text-sm font-bold text-[#1A1A1A]">
                {deleteConfirm.kind === 'chapter'
                  ? t('deleteChapterConfirm')
                  : t('deleteMaterialConfirm')}
              </p>
              <div className="rounded-xl bg-[#FAF7F2] border border-[#E6DDD2] px-3.5 py-2.5 text-xs font-extrabold text-[#1A1A1A] break-words">
                {deleteConfirm.item.title}
              </div>
            </div>

            <div className="px-5 py-3.5 bg-[#FAF7F2] border-t border-[#E6DDD2] flex justify-end gap-2">
              <button
                type="button"
                disabled={deleteBusy}
                onClick={() => setDeleteConfirm(null)}
                className="px-4 py-2 rounded-xl border border-[#E6DDD2] bg-white text-xs font-bold cursor-pointer disabled:opacity-50"
              >
                {t('cancel')}
              </button>
              <DelayedConfirmButton
                delaySeconds={3}
                busy={deleteBusy}
                onClick={() => void handleConfirmDelete()}
                className="inline-flex items-center gap-1.5 px-4 py-2 rounded-xl bg-[#C62828] hover:bg-[#a91f1f] text-white text-xs font-extrabold cursor-pointer"
              >
                {deleteBusy ? (
                  <Loader2 className="w-3.5 h-3.5 animate-spin" />
                ) : (
                  <Trash2 className="w-3.5 h-3.5" />
                )}
                {deleteBusy ? t('deletingLabel') : t('deleteLabel')}
              </DelayedConfirmButton>
            </div>
          </div>
        </div>
      )}
    </div>
  );
};
