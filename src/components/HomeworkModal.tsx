import React, { useEffect, useState } from 'react';
import { Loader2, Paperclip, Trash2, Upload, X } from 'lucide-react';
import { useAuth } from '../context/AuthContext';
import { callEdgeFunction, supabase } from '../lib/supabase';
import { formatBytes } from '../lib/i18n';
import type {
  ChapterContentType,
  CourseRow,
  GradingMode,
  GroupFormation,
  HomeworkRow,
  SubmissionMode,
} from '../lib/types';

interface HomeworkModalProps {
  open: boolean;
  courses: CourseRow[];
  initialCourseId?: number;
  editing: HomeworkRow | null;
  duplicateFrom?: HomeworkRow | null;
  onClose: () => void;
  onSaved: () => void;
}

const FILE_TYPE_OPTIONS = [
  { id: 'pdf', label: 'PDF (.pdf)' },
  { id: 'docx', label: 'Word (.doc/.docx)' },
  { id: 'image', label: 'Images (.jpg/.png)' },
  { id: 'zip', label: 'ZIP Archive (.zip)' },
  { id: 'txt', label: 'Text (.txt)' },
];

const SIZE_OPTIONS = [2, 5, 10, 15, 20];

function toLocalDatetimeInput(iso: string): string {
  const d = new Date(iso);
  const pad = (n: number) => String(n).padStart(2, '0');
  return `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}T${pad(d.getHours())}:${pad(d.getMinutes())}`;
}

export const HomeworkModal: React.FC<HomeworkModalProps> = ({
  open,
  courses,
  initialCourseId,
  editing,
  duplicateFrom,
  onClose,
  onSaved,
}) => {
  const { roleInfo, isRTL, t } = useAuth();
  const [courseId, setCourseId] = useState<number>(initialCourseId || courses[0]?.id || 0);
  const [category, setCategory] = useState<ChapterContentType>('lecture');
  const [titleAr, setTitleAr] = useState('');
  const [titleEn, setTitleEn] = useState('');
  const [description, setDescription] = useState('');
  const [submissionMode, setSubmissionMode] = useState<SubmissionMode>('individual');
  const [minGroup, setMinGroup] = useState(2);
  const [maxGroup, setMaxGroup] = useState(5);
  const [groupFormation, setGroupFormation] = useState<GroupFormation>('student_formed');
  const [allowedExt, setAllowedExt] = useState<string[]>(['pdf']);
  const [maxSizeMb, setMaxSizeMb] = useState(5);
  const [gradingMode, setGradingMode] = useState<GradingMode>('score');
  const [maxScore, setMaxScore] = useState('10');
  const [dueLocal, setDueLocal] = useState('');
  const [allowLate, setAllowLate] = useState(false);

  const [attachmentKey, setAttachmentKey] = useState<string | null>(null);
  const [attachmentName, setAttachmentName] = useState<string | null>(null);
  const [attachmentSize, setAttachmentSize] = useState<number | null>(null);
  const [pendingFile, setPendingFile] = useState<File | null>(null);

  const [busy, setBusy] = useState(false);
  const [err, setErr] = useState<string | null>(null);
  const [courseDoctors, setCourseDoctors] = useState<{ id: number; full_name: string; title: string | null }[]>([]);
  const [selectedDoctorId, setSelectedDoctorId] = useState<number | null>(null);
  const coursesRef = React.useRef(courses);
  coursesRef.current = courses;

  useEffect(() => {
    if (!open || !courseId) {
      setCourseDoctors([]);
      setSelectedDoctorId(null);
      return;
    }
    let cancelled = false;
    supabase
      .from('course_doctors')
      .select('doctor_id, doctors(id, full_name, title)')
      .eq('course_id', courseId)
      .then(({ data }) => {
        if (cancelled) return;
        const seenDocIds = new Set<number>();
        const docs = ((data ?? []) as unknown as { doctor_id: number; doctors: { id: number; full_name: string; title: string | null } | null }[])
          .map((row) => row.doctors)
          .filter((d): d is { id: number; full_name: string; title: string | null } => {
            if (!d || seenDocIds.has(d.id)) return false;
            seenDocIds.add(d.id);
            return true;
          });
        setCourseDoctors(docs);

        if (editing?.created_by_doctor_id) {
          setSelectedDoctorId(editing.created_by_doctor_id);
        } else if (roleInfo?.doctorId && docs.some((d) => d.id === roleInfo.doctorId)) {
          setSelectedDoctorId(roleInfo.doctorId);
        } else {
          setSelectedDoctorId(docs[0]?.id ?? roleInfo?.doctorId ?? null);
        }
      });
    return () => {
      cancelled = true;
    };
  }, [open, courseId, editing, roleInfo?.doctorId]);

  useEffect(() => {
    if (!open) return;
    setErr(null);
    setPendingFile(null);
    const source = editing ?? duplicateFrom ?? null;
    if (source) {
      setCourseId(source.course_id);
      setCategory(source.category ?? 'lecture');
      setTitleAr(source.title_ar ?? '');
      setTitleEn(source.title);
      setDescription(source.description ?? '');
      setSubmissionMode(source.submission_mode);
      setMinGroup(source.min_group_size);
      setMaxGroup(source.max_group_size);
      setGroupFormation(source.group_formation);
      setAllowedExt(source.allowed_extensions?.length ? source.allowed_extensions : ['pdf']);
      setMaxSizeMb(source.max_size_mb || 5);
      setGradingMode(source.grading_mode);
      setMaxScore(source.max_score ? String(source.max_score) : '10');
      if (editing) {
        setDueLocal(toLocalDatetimeInput(editing.due_at));
      } else {
        const nextWeek = new Date(Date.now() + 7 * 24 * 3600 * 1000);
        nextWeek.setHours(23, 59, 0, 0);
        setDueLocal(toLocalDatetimeInput(nextWeek.toISOString()));
      }
      setAllowLate(source.allow_late);
      setAttachmentKey(source.attachment_r2_key);
      setAttachmentName(source.attachment_filename);
      setAttachmentSize(source.attachment_size_bytes);
    } else {
      const currentCourses = coursesRef.current;
      const defCourse = initialCourseId && currentCourses.some((c) => c.id === initialCourseId)
        ? initialCourseId
        : currentCourses[0]?.id || 0;
      setCourseId(defCourse);
      setCategory('lecture');
      setTitleAr('');
      setTitleEn('');
      setDescription('');
      setSubmissionMode('individual');
      setMinGroup(2);
      setMaxGroup(5);
      setGroupFormation('student_formed');
      setAllowedExt(['pdf']);
      setMaxSizeMb(5);
      setGradingMode('score');
      setMaxScore('10');
      const nextWeek = new Date(Date.now() + 7 * 24 * 3600 * 1000);
      nextWeek.setHours(23, 59, 0, 0);
      setDueLocal(toLocalDatetimeInput(nextWeek.toISOString()));
      setAllowLate(false);
      setAttachmentKey(null);
      setAttachmentName(null);
      setAttachmentSize(null);
    }
  }, [open, editing?.id, duplicateFrom?.id, initialCourseId]);

  if (!open) return null;

  function toggleExt(id: string) {
    setAllowedExt((prev) => {
      if (prev.includes(id)) {
        return prev.length > 1 ? prev.filter((x) => x !== id) : prev;
      }
      return [...prev, id];
    });
  }

  async function handleSave(targetStatus: 'draft' | 'published', keepDraftCopy = false) {
    setErr(null);
    if (!courseId) return setErr('Please select a course');
    const finalTitle = titleEn.trim() || titleAr.trim();
    if (!finalTitle) return setErr('Please enter a title');
    if (!dueLocal) return setErr('Please select a due date');

    const minG = Math.max(1, Number(minGroup) || 2);
    const maxG = Math.max(minG, Number(maxGroup) || 5);
    const parsedScore = gradingMode === 'score' ? Math.max(1, Number(maxScore) || 10) : null;

    setBusy(true);
    try {
      let finalKey = attachmentKey;
      let finalName = attachmentName;
      let finalSize = attachmentSize;

      if (pendingFile) {
        const presign = await callEdgeFunction<{
          upload_url: string;
          auth_required?: boolean;
          r2_key: string;
          content_type: string;
        }>('homework-upload', {
          action: 'prompt_presign_upload',
          course_id: courseId,
          filename: pendingFile.name,
          content_type: pendingFile.type || 'application/octet-stream',
          size_bytes: pendingFile.size,
        });

        const headers: Record<string, string> = { 'Content-Type': presign.content_type };
        if (presign.auth_required) {
          const { data: sess } = await supabase.auth.getSession();
          if (sess.session?.access_token) {
            headers['Authorization'] = `Bearer ${sess.session.access_token}`;
          }
        }

        const putRes = await fetch(presign.upload_url, {
          method: 'PUT',
          headers,
          body: pendingFile,
        });
        if (!putRes.ok) throw new Error(`Attachment upload failed (${putRes.status})`);

        finalKey = presign.r2_key;
        finalName = pendingFile.name;
        finalSize = pendingFile.size;
      }

      const payload = {
        course_id: courseId,
        category,
        created_by_doctor_id: editing
          ? editing.created_by_doctor_id ?? selectedDoctorId
          : selectedDoctorId ?? roleInfo?.doctorId ?? null,
        title: finalTitle,
        title_ar: titleAr.trim() || null,
        description: description.trim() || null,
        attachment_r2_key: finalKey,
        attachment_filename: finalName,
        attachment_size_bytes: finalSize,
        submission_mode: submissionMode,
        min_group_size: submissionMode === 'group' ? minG : 1,
        max_group_size: submissionMode === 'group' ? maxG : 1,
        group_formation: groupFormation,
        allowed_extensions: allowedExt,
        max_size_mb: maxSizeMb,
        grading_mode: gradingMode,
        max_score: parsedScore,
        due_at: new Date(dueLocal).toISOString(),
        allow_late: allowLate,
        status: targetStatus,
        is_archived: editing ? editing.is_archived ?? false : false,
      };

      let savedId: number;
      if (editing) {
        const { error: upErr } = await supabase
          .from('homeworks')
          .update(payload)
          .eq('id', editing.id);
        if (upErr) throw upErr;
        savedId = editing.id;
      } else {
        const { data: ins, error: insErr } = await supabase
          .from('homeworks')
          .insert(payload)
          .select('id')
          .single();
        if (insErr) throw insErr;
        savedId = ins.id;
      }

      if (targetStatus === 'published' && keepDraftCopy) {
        const { error: draftErr } = await supabase.from('homeworks').insert({
          ...payload,
          status: 'draft',
          is_archived: false,
        });
        if (draftErr) throw draftErr;
      }

      const wasUnpublished = !editing || editing.status === 'draft';
      if (targetStatus === 'published' && wasUnpublished) {
        await callEdgeFunction('homework-notify', {
          action: 'publish_homework',
          homework_id: savedId,
        }).catch(() => {});
      }

      onSaved();
      onClose();
    } catch (e) {
      setErr(e instanceof Error ? e.message : 'Failed to save homework');
    } finally {
      setBusy(false);
    }
  }

  return (
    <div className="fixed inset-0 z-50 bg-black/50 flex items-center justify-center p-4 overflow-y-auto">
      <div className="bg-white rounded-2xl border border-[#E6DDD2] shadow-2xl w-full max-w-2xl lg:max-w-5xl max-h-[92vh] flex flex-col overflow-hidden">
        <div className="px-6 py-4 bg-[#1B1B1B] text-white border-b-[3px] border-[#D08030] flex items-center justify-between">
          <h2 className="text-lg font-extrabold">
            {editing ? t('editHomework') : t('createHomework')}
          </h2>
          <button onClick={onClose} className="p-1 rounded-lg hover:bg-white/10 cursor-pointer">
            <X className="w-5 h-5" />
          </button>
        </div>

        <div className="p-5 sm:p-6 overflow-y-auto space-y-4">
          {err && (
            <div className="rounded-xl bg-[#FDECEC] border border-[#C62828]/30 text-[#C62828] text-sm font-bold px-4 py-2.5">
              {err}
            </div>
          )}

          <div className="grid grid-cols-1 lg:grid-cols-2 gap-5 lg:gap-6 items-start">
            <div className="space-y-4">

          {/* Course & Titles */}
          <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
            <div>
              <label className="block text-xs font-bold text-[#5F5A54] mb-1">{t('courseLabel')}</label>
              <select
                value={courseId}
                onChange={(e) => setCourseId(Number(e.target.value))}
                disabled={Boolean(editing)}
                className="w-full px-3 py-2.5 rounded-xl border border-[#E6DDD2] bg-[#FAF7F2]/60 text-sm font-semibold"
              >
                {courses.map((c) => (
                  <option key={c.id} value={c.id}>
                    {c.code} — {isRTL ? c.name_ar || c.name : c.name}
                  </option>
                ))}
              </select>
            </div>
            <div>
              <label className="block text-xs font-bold text-[#5F5A54] mb-1">{t('chapterTypeLabel')}</label>
              <select
                value={category}
                onChange={(e) => setCategory(e.target.value as ChapterContentType)}
                className="w-full px-3 py-2.5 rounded-xl border border-[#E6DDD2] bg-[#FAF7F2]/60 text-sm font-semibold"
              >
                <option value="lecture">{t('chapterTypeLecture')}</option>
                <option value="lab">{t('chapterTypeLab')}</option>
                <option value="practice">{t('chapterTypePractice')}</option>
              </select>
            </div>

            {courseDoctors.length > 0 && (
              <div className="sm:col-span-2">
                <label className="block text-xs font-bold text-[#5F5A54] mb-1">
                  {t('assignedDoctorLabel')}
                </label>
                {courseDoctors.length > 1 && !roleInfo?.doctorId && !editing ? (
                  <select
                    value={selectedDoctorId ?? ''}
                    onChange={(e) => setSelectedDoctorId(Number(e.target.value) || null)}
                    className="w-full px-3 py-2 rounded-xl border border-[#E6DDD2] bg-[#FAF7F2]/60 text-sm font-semibold"
                  >
                    {courseDoctors.map((d) => (
                      <option key={d.id} value={d.id}>
                        {d.title ? `${d.title} ${d.full_name}` : d.full_name}
                      </option>
                    ))}
                  </select>
                ) : (
                  <div className="px-3 py-2 rounded-xl border border-[#E6DDD2] bg-[#FAF7F2] text-sm font-bold text-[#1A1A1A]">
                    {(() => {
                      const doc = courseDoctors.find((d) => d.id === selectedDoctorId) ?? courseDoctors[0];
                      return doc ? (doc.title ? `${doc.title} ${doc.full_name}` : doc.full_name) : '';
                    })()}
                  </div>
                )}
              </div>
            )}

            <div>
              <label className="block text-xs font-bold text-[#5F5A54] mb-1">{t('titleArLabel')}</label>
              <input
                type="text"
                value={titleAr}
                onChange={(e) => setTitleAr(e.target.value)}
                placeholder="الواجب الأول: ..."
                className="w-full px-3 py-2 rounded-xl border border-[#E6DDD2] text-sm"
              />
            </div>

            <div>
              <label className="block text-xs font-bold text-[#5F5A54] mb-1">{t('titleEnLabel')}</label>
              <input
                type="text"
                dir="ltr"
                value={titleEn}
                onChange={(e) => setTitleEn(e.target.value)}
                placeholder="HW 1: TCP Client-Server"
                className="w-full px-3 py-2 rounded-xl border border-[#E6DDD2] text-sm"
              />
            </div>
          </div>

          <div>
            <label className="block text-xs font-bold text-[#5F5A54] mb-1">{t('descriptionLabel')}</label>
            <textarea
              rows={2}
              value={description}
              onChange={(e) => setDescription(e.target.value)}
              className="w-full px-3 py-2 rounded-xl border border-[#E6DDD2] text-sm"
            />
          </div>

          {/* Prompt Attachment */}
          <div className="space-y-1.5">
            <label className="block text-xs font-bold text-[#5F5A54]">{t('promptFileLabel')}</label>
            {(pendingFile || attachmentName) ? (
              <div className="flex items-center justify-between gap-2 bg-white px-3 py-2 rounded-lg border border-[#E6DDD2]">
                <div className="flex items-center gap-2 min-w-0">
                  <Paperclip className="w-4 h-4 text-[#C46339] shrink-0" />
                  <span className="text-xs font-bold truncate">
                    {pendingFile ? pendingFile.name : attachmentName}
                  </span>
                  <span className="text-[11px] text-[#5F5A54] shrink-0">
                    ({formatBytes(pendingFile ? pendingFile.size : attachmentSize)})
                  </span>
                </div>
                <button
                  type="button"
                  onClick={() => {
                    setPendingFile(null);
                    setAttachmentKey(null);
                    setAttachmentName(null);
                    setAttachmentSize(null);
                  }}
                  className="text-xs font-bold text-[#C62828] inline-flex items-center gap-1 cursor-pointer"
                >
                  <Trash2 className="w-3.5 h-3.5" />
                  {t('removePromptFile')}
                </button>
              </div>
            ) : (
              <label className="w-full inline-flex items-center justify-center gap-2 px-3.5 py-2.5 rounded-xl bg-[#FAF7F2]/70 border border-dashed border-[#C46339]/50 hover:bg-[#F6ECE4] hover:border-[#C46339] text-xs font-bold text-[#1A1A1A] cursor-pointer transition-colors">
                <Upload className="w-4 h-4 text-[#C46339]" />
                <span>{t('uploadPromptFile')}</span>
                <input
                  type="file"
                  className="hidden"
                  onChange={(e) => setPendingFile(e.target.files?.[0] ?? null)}
                />
              </label>
            )}
          </div>

          {/* Submission Mode: Individual vs Group */}
            </div>
            <div className="space-y-4 lg:border-s lg:border-[#E6DDD2] lg:ps-6">
          <div className="space-y-2.5 pt-3 border-t border-[#E6DDD2] lg:pt-0 lg:border-t-0">
            <label className="block text-xs font-bold text-[#5F5A54]">{t('submissionModeLabel')}</label>
            <div className="grid grid-cols-2 gap-2">
              {(['individual', 'group'] as const).map((m) => (
                <button
                  key={m}
                  type="button"
                  onClick={() => setSubmissionMode(m)}
                  className={`py-2 px-3 rounded-xl border text-xs font-extrabold cursor-pointer transition-colors ${
                    submissionMode === m
                      ? 'bg-[#C46339] border-[#C46339] text-white'
                      : 'bg-white border-[#E6DDD2] text-[#1A1A1A]'
                  }`}
                >
                  {m === 'individual' ? t('modeIndividual') : t('modeGroup')}
                </button>
              ))}
            </div>

            {submissionMode === 'group' && (
              <div className="grid grid-cols-1 sm:grid-cols-3 gap-3 pt-2 border-t border-[#E6DDD2]">
                <div>
                  <label className="block text-[11px] font-bold text-[#5F5A54] mb-1">
                    {t('minGroupSize')}
                  </label>
                  <input
                    type="number"
                    min={1}
                    max={20}
                    value={minGroup}
                    onChange={(e) => setMinGroup(Number(e.target.value))}
                    className="w-full px-3 py-1.5 rounded-lg border border-[#E6DDD2] text-sm font-bold"
                  />
                </div>
                <div>
                  <label className="block text-[11px] font-bold text-[#5F5A54] mb-1">
                    {t('maxGroupSize')}
                  </label>
                  <input
                    type="number"
                    min={1}
                    max={20}
                    value={maxGroup}
                    onChange={(e) => setMaxGroup(Number(e.target.value))}
                    className="w-full px-3 py-1.5 rounded-lg border border-[#E6DDD2] text-sm font-bold"
                  />
                </div>
                <div>
                  <label className="block text-[11px] font-bold text-[#5F5A54] mb-1">
                    {t('groupFormationLabel')}
                  </label>
                  <select
                    value={groupFormation}
                    onChange={(e) => setGroupFormation(e.target.value as GroupFormation)}
                    className="w-full px-2.5 py-1.5 rounded-lg border border-[#E6DDD2] text-xs font-bold bg-white"
                  >
                    <option value="student_formed">{t('studentFormed')}</option>
                    <option value="doctor_assigned">{t('doctorAssigned')}</option>
                  </select>
                </div>
              </div>
            )}
          </div>

          {/* Upload Boundaries */}
          <div className="space-y-3 pt-3 border-t border-[#E6DDD2]">
            <div>
              <label className="block text-xs font-bold text-[#5F5A54] mb-2">
                {t('allowedTypesLabel')}
              </label>
              <div className="flex flex-wrap gap-2">
                {FILE_TYPE_OPTIONS.map((opt) => {
                  const active = allowedExt.includes(opt.id);
                  return (
                    <button
                      key={opt.id}
                      type="button"
                      onClick={() => toggleExt(opt.id)}
                      className={`px-3 py-1.5 rounded-full text-xs font-bold border cursor-pointer transition-colors ${
                        active
                          ? 'bg-[#FDF3E4] border-[#D08030] text-[#1A1A1A]'
                          : 'bg-white border-[#E6DDD2] text-[#5F5A54]'
                      }`}
                    >
                      {opt.label}
                    </button>
                  );
                })}
              </div>
            </div>

            <div className="grid grid-cols-1 sm:grid-cols-2 gap-3 pt-1">
              <div>
                <label className="block text-xs font-bold text-[#5F5A54] mb-1">
                  {t('maxSizeLabel')}
                </label>
                <div className="flex gap-1.5">
                  {SIZE_OPTIONS.map((sz) => (
                    <button
                      key={sz}
                      type="button"
                      onClick={() => setMaxSizeMb(sz)}
                      className={`flex-1 py-1.5 rounded-lg text-xs font-extrabold border cursor-pointer ${
                        maxSizeMb === sz
                          ? 'bg-[#1B1B1B] border-[#1B1B1B] text-white'
                          : 'bg-white border-[#E6DDD2] text-[#1A1A1A]'
                      }`}
                    >
                      {sz} MB
                    </button>
                  ))}
                </div>
              </div>

              <div>
                <label className="block text-xs font-bold text-[#5F5A54] mb-1">
                  {t('dueDateLabel')}
                </label>
                <input
                  type="datetime-local"
                  dir="ltr"
                  value={dueLocal}
                  onChange={(e) => setDueLocal(e.target.value)}
                  className="w-full px-3 py-1.5 rounded-lg border border-[#E6DDD2] text-sm font-semibold"
                />
              </div>
            </div>

            <p className="text-[11px] text-[#5F5A54]">{t('retentionHint')}</p>
          </div>

          {/* Grading & Late Policy */}
          <div className="space-y-4 pt-3 border-t border-[#E6DDD2]">
            <div className="grid grid-cols-3 gap-3">
              <div className={gradingMode === 'score' ? 'col-span-2' : 'col-span-3'}>
                <label className="block text-xs font-bold text-[#5F5A54] mb-1">{t('gradingModeLabel')}</label>
                <select
                  value={gradingMode}
                  onChange={(e) => setGradingMode(e.target.value as GradingMode)}
                  className="w-full px-3 py-2 rounded-lg border border-[#E6DDD2] text-xs font-bold bg-white"
                >
                  <option value="score">{t('gradingScore')}</option>
                  <option value="check">{t('gradingCheck')}</option>
                </select>
              </div>
              {gradingMode === 'score' && (
                <div>
                  <label className="block text-xs font-bold text-[#5F5A54] mb-1">
                    {t('maxScoreLabel')}
                  </label>
                  <input
                    type="number"
                    min={1}
                    max={1000}
                    dir="ltr"
                    value={maxScore}
                    onChange={(e) => setMaxScore(e.target.value)}
                    className="w-full px-3 py-1.5 rounded-lg border border-[#E6DDD2] text-sm font-bold"
                  />
                </div>
              )}
            </div>

            <div className="space-y-2">
              <label className="block text-xs font-bold text-[#5F5A54]">{t('latePolicyLabel')}</label>
              <label className="flex items-start gap-2 text-xs font-semibold cursor-pointer">
                <input
                  type="radio"
                  checked={!allowLate}
                  onChange={() => setAllowLate(false)}
                  className="mt-0.5 accent-[#C46339]"
                />
                <span>{t('hardDeadline')}</span>
              </label>
              <label className="flex items-start gap-2 text-xs font-semibold cursor-pointer">
                <input
                  type="radio"
                  checked={allowLate}
                  onChange={() => setAllowLate(true)}
                  className="mt-0.5 accent-[#C46339]"
                />
                <span>{t('allowLate')}</span>
              </label>
            </div>
          </div>
            </div>
          </div>
        </div>

        <div className="px-6 py-4 bg-[#FAF7F2] border-t border-[#E6DDD2] flex flex-wrap items-center justify-end gap-2.5">
          <button
            type="button"
            onClick={onClose}
            disabled={busy}
            className="px-4 py-2 rounded-xl border border-[#E6DDD2] bg-white text-xs font-bold text-[#5F5A54] cursor-pointer disabled:opacity-50"
          >
            {t('cancel')}
          </button>
          <button
            type="button"
            onClick={() => handleSave('draft')}
            disabled={busy}
            className="inline-flex items-center gap-1.5 px-4 py-2 rounded-xl border border-[#D08030] bg-[#FDF3E4] text-xs font-bold text-[#1A1A1A] cursor-pointer disabled:opacity-60"
          >
            {busy && <Loader2 className="w-3.5 h-3.5 animate-spin" />}
            {t('saveDraft')}
          </button>
          {(!editing || editing.status !== 'published') && (
            <button
              type="button"
              onClick={() => handleSave('published', true)}
              disabled={busy}
              className="inline-flex items-center gap-1.5 px-4 py-2 rounded-xl border border-[#C46339]/40 bg-[#F6ECE4] hover:bg-[#edd9ca] disabled:opacity-60 text-[#C46339] text-xs font-extrabold cursor-pointer"
            >
              {busy && <Loader2 className="w-3.5 h-3.5 animate-spin" />}
              {isRTL ? 'نشر + نسخة مسودة' : 'Publish + Keep Draft'}
            </button>
          )}
          <button
            type="button"
            onClick={() => handleSave('published')}
            disabled={busy}
            className="inline-flex items-center gap-1.5 px-5 py-2 rounded-xl bg-[#C46339] hover:bg-[#b0552f] disabled:opacity-60 text-white text-xs font-extrabold cursor-pointer"
          >
            {busy && <Loader2 className="w-3.5 h-3.5 animate-spin" />}
            {busy
              ? t('saving')
              : editing && editing.status === 'published'
                ? t('saveChanges')
                : t('publishAndNotify')}
          </button>
        </div>
      </div>
    </div>
  );
};
