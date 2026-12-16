import React, { useEffect, useRef, useState } from 'react';
import { FileUp, Link as LinkIcon, Loader2, UploadCloud, X } from 'lucide-react';
import { useAuth } from '../context/AuthContext';
import {
  buildMaterialR2Key,
  deleteCourseMaterialFile,
  extractMediaDuration,
  guessMaterialType,
  titleFromFilename,
  uploadCourseMaterialFile,
} from '../lib/courseMaterials';
import { formatBytes } from '../lib/i18n';
import { callEdgeFunction, supabase } from '../lib/supabase';
import type { ChapterRow, CourseRow, MaterialRow, MaterialType } from '../lib/types';

interface MaterialModalProps {
  open: boolean;
  course: CourseRow | null;
  chapter: ChapterRow | null;
  editing: MaterialRow | null;
  nextOrderIndex: number;
  onClose: () => void;
  onSaved: () => void;
}

const MATERIAL_TYPES: Array<{ value: MaterialType; label: string }> = [
  { value: 'pdf', label: 'PDF' },
  { value: 'video', label: 'Video' },
  { value: 'audio', label: 'Audio' },
  { value: 'slides', label: 'Slides (PPT/PPTX)' },
  { value: 'doc', label: 'Document (Word/Text)' },
  { value: 'image', label: 'Image' },
  { value: 'archive', label: 'Archive (ZIP/RAR/TAR)' },
  { value: 'file', label: 'Other File' },
];

export const MaterialModal: React.FC<MaterialModalProps> = ({
  open,
  course,
  chapter,
  editing,
  nextOrderIndex,
  onClose,
  onSaved,
}) => {
  const { t } = useAuth();
  const fileInputRef = useRef<HTMLInputElement | null>(null);

  const [mode, setMode] = useState<'file' | 'link'>('file');
  const [title, setTitle] = useState('');
  const [type, setType] = useState<MaterialType>('pdf');
  const [url, setUrl] = useState('');
  const [durationSec, setDurationSec] = useState('');
  const [pageCount, setPageCount] = useState('');
  const [file, setFile] = useState<File | null>(null);
  const [dragOver, setDragOver] = useState(false);
  const [notifyStudents, setNotifyStudents] = useState(true);

  const [busy, setBusy] = useState(false);
  const [progress, setProgress] = useState<number | null>(null);
  const [err, setErr] = useState<string | null>(null);

  useEffect(() => {
    if (!open) return;
    setErr(null);
    setBusy(false);
    setProgress(null);
    setFile(null);
    setDragOver(false);

    if (editing) {
      setMode(editing.type === 'link' ? 'link' : 'file');
      setTitle(editing.title);
      setType(editing.type === 'link' ? 'pdf' : editing.type);
      setUrl(editing.url ?? '');
      setDurationSec(editing.duration_sec ? String(editing.duration_sec) : '');
      setPageCount(editing.page_count ? String(editing.page_count) : '');
      setNotifyStudents(false);
    } else {
      setMode('file');
      setTitle('');
      setType('pdf');
      setUrl('');
      setDurationSec('');
      setPageCount('');
      setNotifyStudents(Boolean(chapter?.published_at));
    }
  }, [open, editing?.id, chapter?.id]);

  if (!open || !course || !chapter) return null;

  async function handleFileChosen(picked: File | null) {
    if (!picked) return;
    setErr(null);
    setFile(picked);
    const guessed = guessMaterialType(picked.name);
    setType(guessed);
    setTitle((prev) => (prev.trim() ? prev : titleFromFilename(picked.name)));

    if (guessed === 'video' || guessed === 'audio') {
      const detected = await extractMediaDuration(picked, guessed);
      if (detected) {
        setDurationSec((prev) => (prev.trim() ? prev : String(detected)));
      }
    }
  }

  async function handleSubmit(e: React.FormEvent) {
    e.preventDefault();
    if (!course || !chapter) return;
    setErr(null);

    const cleanTitle = title.trim();
    if (!cleanTitle) {
      setErr('Please enter a title');
      return;
    }

    if (mode === 'link') {
      const cleanUrl = url.trim();
      if (!/^https?:\/\//i.test(cleanUrl)) {
        setErr('Please enter a valid URL starting with http:// or https://');
        return;
      }
      setBusy(true);
      try {
        if (editing) {
          const { error } = await supabase
            .from('materials')
            .update({
              type: 'link',
              title: cleanTitle,
              url: cleanUrl,
              r2_key: null,
              original_filename: null,
              size_bytes: null,
              duration_sec: null,
              page_count: null,
              updated_at: new Date().toISOString(),
            })
            .eq('id', editing.id);
          if (error) throw error;
          if (editing.r2_key) {
            await deleteCourseMaterialFile(course.id, editing.r2_key);
          }
        } else {
          const { data: inserted, error } = await supabase
            .from('materials')
            .insert({
              chapter_id: chapter.id,
              type: 'link',
              title: cleanTitle,
              url: cleanUrl,
              order_index: nextOrderIndex,
              version: 1,
            })
            .select('id')
            .single();
          if (error) throw error;
          if (notifyStudents && chapter.published_at && inserted?.id) {
            await callEdgeFunction('course-notify', {
              action: 'new_material',
              course_id: course.id,
              chapter_id: chapter.id,
              material_id: inserted.id,
              material_title: cleanTitle,
              chapter_title: chapter.title,
            }).catch(() => {});
          }
        }
        onSaved();
        onClose();
      } catch (e2) {
        setErr(e2 instanceof Error ? e2.message : 'Failed to save material');
      } finally {
        setBusy(false);
      }
      return;
    }

    // File upload mode
    if (!editing && !file) {
      setErr('Please choose a file to upload');
      return;
    }

    setBusy(true);
    let uploadedKey: string | null = null;
    try {
      let r2Key = editing?.r2_key ?? null;
      let originalFilename = editing?.original_filename ?? null;
      let sizeBytes = editing?.size_bytes ?? null;
      let nextVersion = editing?.version ?? 1;

      if (file) {
        setProgress(0);
        uploadedKey = buildMaterialR2Key(course.code, chapter.chapter_number, file.name);
        await uploadCourseMaterialFile({
          courseId: course.id,
          key: uploadedKey,
          file,
          onProgress: setProgress,
        });
        r2Key = uploadedKey;
        originalFilename = file.name;
        sizeBytes = file.size;
        if (editing) nextVersion = (editing.version || 1) + 1;
      }

      const parsedDuration = durationSec.trim() ? Math.max(1, Math.round(Number(durationSec))) : null;
      const parsedPages = pageCount.trim() ? Math.max(1, Math.round(Number(pageCount))) : null;

      if (editing) {
        const { error } = await supabase
          .from('materials')
          .update({
            type,
            title: cleanTitle,
            r2_key: r2Key,
            url: null,
            original_filename: originalFilename,
            size_bytes: sizeBytes,
            duration_sec: parsedDuration,
            page_count: parsedPages,
            version: nextVersion,
            updated_at: new Date().toISOString(),
          })
          .eq('id', editing.id);
        if (error) throw error;

        if (file && editing.r2_key && editing.r2_key !== uploadedKey) {
          await deleteCourseMaterialFile(course.id, editing.r2_key);
        }
      } else {
        const { data: inserted, error } = await supabase
          .from('materials')
          .insert({
            chapter_id: chapter.id,
            type,
            title: cleanTitle,
            r2_key: r2Key,
            original_filename: originalFilename,
            size_bytes: sizeBytes,
            duration_sec: parsedDuration,
            page_count: parsedPages,
            version: 1,
            order_index: nextOrderIndex,
          })
          .select('id')
          .single();
        if (error) throw error;

        if (notifyStudents && chapter.published_at && inserted?.id) {
          await callEdgeFunction('course-notify', {
            action: 'new_material',
            course_id: course.id,
            chapter_id: chapter.id,
            material_id: inserted.id,
            material_title: cleanTitle,
            chapter_title: chapter.title,
          }).catch(() => {});
        }
      }

      onSaved();
      onClose();
    } catch (e2) {
      if (uploadedKey) {
        await deleteCourseMaterialFile(course.id, uploadedKey);
      }
      setErr(e2 instanceof Error ? e2.message : 'Failed to upload material');
    } finally {
      setBusy(false);
    }
  }

  return (
    <div className="fixed inset-0 z-50 bg-black/50 flex items-center justify-center p-4 overflow-y-auto">
      <form
        onSubmit={handleSubmit}
        className="bg-white rounded-2xl border border-[#E6DDD2] w-full max-w-lg overflow-hidden shadow-2xl"
      >
        <div className="px-5 py-4 bg-[#1B1B1B] text-white border-b-[3px] border-[#D08030] flex items-center justify-between gap-2">
          <div className="min-w-0">
            <h3 className="font-extrabold text-base truncate">
              {editing ? t('editMaterialBtn') : t('addMaterialBtn')}
            </h3>
            <p className="text-[11px] text-white/70 truncate">{chapter.title}</p>
          </div>
          <button
            type="button"
            disabled={busy}
            onClick={onClose}
            className="p-1 rounded-lg hover:bg-white/10 cursor-pointer disabled:opacity-40"
          >
            <X className="w-5 h-5" />
          </button>
        </div>

        <div className="p-5 space-y-4 max-h-[75vh] overflow-y-auto">
          {err && (
            <div className="rounded-xl bg-[#FDECEC] border border-[#C62828]/20 text-[#C62828] text-xs font-bold px-3.5 py-2.5">
              {err}
            </div>
          )}

          {/* Mode tabs */}
          <div className="grid grid-cols-2 gap-2 p-1 rounded-xl bg-[#FAF7F2] border border-[#E6DDD2]">
            <button
              type="button"
              disabled={busy}
              onClick={() => setMode('file')}
              className={`inline-flex items-center justify-center gap-1.5 py-2 rounded-lg text-xs font-extrabold cursor-pointer transition-colors ${
                mode === 'file' ? 'bg-[#1B1B1B] text-white' : 'text-[#5F5A54] hover:text-[#1A1A1A]'
              }`}
            >
              <FileUp className="w-3.5 h-3.5" />
              {t('uploadFileTab')}
            </button>
            <button
              type="button"
              disabled={busy}
              onClick={() => setMode('link')}
              className={`inline-flex items-center justify-center gap-1.5 py-2 rounded-lg text-xs font-extrabold cursor-pointer transition-colors ${
                mode === 'link' ? 'bg-[#1B1B1B] text-white' : 'text-[#5F5A54] hover:text-[#1A1A1A]'
              }`}
            >
              <LinkIcon className="w-3.5 h-3.5" />
              {t('externalLinkTab')}
            </button>
          </div>

          {mode === 'file' ? (
            <div className="space-y-3">
              <div>
                <label className="block text-xs font-bold text-[#5F5A54] mb-1.5">
                  {editing ? t('replaceFileLabel') : t('chooseFileLabel')}
                </label>
                <div
                  onDragOver={(ev) => {
                    ev.preventDefault();
                    if (!busy) setDragOver(true);
                  }}
                  onDragLeave={() => setDragOver(false)}
                  onDrop={(ev) => {
                    ev.preventDefault();
                    setDragOver(false);
                    if (!busy) void handleFileChosen(ev.dataTransfer.files?.[0] ?? null);
                  }}
                  onClick={() => !busy && fileInputRef.current?.click()}
                  className={`rounded-xl border-2 border-dashed p-5 text-center transition-colors cursor-pointer ${
                    dragOver
                      ? 'border-[#C46339] bg-[#F6ECE4]/60'
                      : 'border-[#E6DDD2] bg-[#FAF7F2]/60 hover:border-[#D08030]'
                  }`}
                >
                  <input
                    ref={fileInputRef}
                    type="file"
                    className="hidden"
                    disabled={busy}
                    onChange={(ev) => void handleFileChosen(ev.target.files?.[0] ?? null)}
                  />
                  <UploadCloud className="w-7 h-7 text-[#C46339] mx-auto mb-1.5" />
                  {file ? (
                    <div className="space-y-0.5">
                      <p className="text-xs font-extrabold text-[#1A1A1A] break-all" dir="ltr">
                        {file.name}
                      </p>
                      <p className="text-[11px] font-bold text-[#5F5A54]">{formatBytes(file.size)}</p>
                    </div>
                  ) : editing?.original_filename ? (
                    <div className="space-y-0.5">
                      <p className="text-xs font-bold text-[#1A1A1A] break-all" dir="ltr">
                        {editing.original_filename}
                      </p>
                      <p className="text-[11px] text-[#5F5A54]">
                        {formatBytes(editing.size_bytes)} · v{editing.version}
                      </p>
                    </div>
                  ) : (
                    <p className="text-xs font-bold text-[#5F5A54]">{t('chooseFileLabel')}</p>
                  )}
                </div>
                <p className="text-[11px] text-[#5F5A54] mt-1">{t('materialFormatsHint')}</p>
              </div>

              <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                <div>
                  <label className="block text-xs font-bold text-[#5F5A54] mb-1">{t('materialTypeLabel')}</label>
                  <select
                    value={type}
                    disabled={busy}
                    onChange={(e) => setType(e.target.value as MaterialType)}
                    className="w-full px-3 py-2 rounded-xl border border-[#E6DDD2] bg-white text-sm font-semibold"
                  >
                    {MATERIAL_TYPES.map((opt) => (
                      <option key={opt.value} value={opt.value}>
                        {opt.label}
                      </option>
                    ))}
                  </select>
                </div>

                {(type === 'video' || type === 'audio') ? (
                  <div>
                    <label className="block text-xs font-bold text-[#5F5A54] mb-1">{t('durationLabel')}</label>
                    <input
                      type="number"
                      min={1}
                      dir="ltr"
                      disabled={busy}
                      value={durationSec}
                      onChange={(e) => setDurationSec(e.target.value)}
                      placeholder="e.g. 1800"
                      className="w-full px-3 py-2 rounded-xl border border-[#E6DDD2] text-sm"
                    />
                  </div>
                ) : (type === 'pdf' || type === 'slides' || type === 'doc') ? (
                  <div>
                    <label className="block text-xs font-bold text-[#5F5A54] mb-1">{t('pageCountLabel')}</label>
                    <input
                      type="number"
                      min={1}
                      dir="ltr"
                      disabled={busy}
                      value={pageCount}
                      onChange={(e) => setPageCount(e.target.value)}
                      placeholder="e.g. 24"
                      className="w-full px-3 py-2 rounded-xl border border-[#E6DDD2] text-sm"
                    />
                  </div>
                ) : null}
              </div>
            </div>
          ) : (
            <div>
              <label className="block text-xs font-bold text-[#5F5A54] mb-1">{t('externalUrlLabel')}</label>
              <input
                type="url"
                required
                dir="ltr"
                disabled={busy}
                value={url}
                onChange={(e) => setUrl(e.target.value)}
                placeholder="https://..."
                className="w-full px-3 py-2 rounded-xl border border-[#E6DDD2] text-sm"
              />
            </div>
          )}

          <div>
            <label className="block text-xs font-bold text-[#5F5A54] mb-1">{t('materialTitleLabel')}</label>
            <input
              type="text"
              required
              disabled={busy}
              value={title}
              onChange={(e) => setTitle(e.target.value)}
              className="w-full px-3 py-2 rounded-xl border border-[#E6DDD2] text-sm font-semibold"
            />
          </div>

          {!editing && chapter.published_at && (
            <label className="flex items-center gap-2.5 text-xs font-bold text-[#1A1A1A] cursor-pointer">
              <input
                type="checkbox"
                checked={notifyStudents}
                disabled={busy}
                onChange={(e) => setNotifyStudents(e.target.checked)}
                className="accent-[#C46339] w-4 h-4"
              />
              {t('notifyStudentsLabel')}
            </label>
          )}

          {progress !== null && (
            <div className="space-y-1">
              <div className="flex items-center justify-between text-xs font-bold text-[#C46339]">
                <span>{t('uploadingProgress')}</span>
                <span dir="ltr">{progress}%</span>
              </div>
              <div className="h-2 rounded-full bg-[#F6ECE4] overflow-hidden">
                <div
                  className="h-full bg-[#C46339] transition-all duration-150"
                  style={{ width: `${progress}%` }}
                />
              </div>
            </div>
          )}
        </div>

        <div className="px-5 py-3.5 bg-[#FAF7F2] border-t border-[#E6DDD2] flex justify-end gap-2">
          <button
            type="button"
            disabled={busy}
            onClick={onClose}
            className="px-4 py-2 rounded-xl border border-[#E6DDD2] bg-white text-xs font-bold cursor-pointer disabled:opacity-50"
          >
            {t('cancel')}
          </button>
          <button
            type="submit"
            disabled={busy}
            className="inline-flex items-center gap-1.5 px-4 py-2 rounded-xl bg-[#C46339] hover:bg-[#b0552f] disabled:opacity-60 text-white text-xs font-extrabold cursor-pointer"
          >
            {busy && <Loader2 className="w-3.5 h-3.5 animate-spin" />}
            {busy ? t('uploadingProgress') : t('saveMaterialBtn')}
          </button>
        </div>
      </form>
    </div>
  );
};
