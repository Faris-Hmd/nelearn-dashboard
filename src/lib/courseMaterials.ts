import { R2_WORKER_URL, supabase } from './supabase';
import type { MaterialType } from './types';

const SINGLE_UPLOAD_MAX = 20 * 1024 * 1024; // 20 MB single PUT; larger files use R2 multipart
const MPU_PART_SIZE = 15 * 1024 * 1024; // 15 MB per multipart chunk

export function guessMaterialType(filename: string): MaterialType {
  const ext = filename.trim().split('.').pop()?.toLowerCase() ?? '';
  if (ext === 'pdf') return 'pdf';
  if (['mp4', 'mov', 'webm', 'mkv', 'avi', 'm4v'].includes(ext)) return 'video';
  if (['mp3', 'm4a', 'wav', 'ogg', 'aac', 'flac'].includes(ext)) return 'audio';
  if (['ppt', 'pptx', 'key', 'odp'].includes(ext)) return 'slides';
  if (['doc', 'docx', 'txt', 'md', 'rtf', 'odt', 'csv', 'xlsx', 'xls'].includes(ext)) return 'doc';
  if (['jpg', 'jpeg', 'png', 'webp', 'gif', 'bmp'].includes(ext)) return 'image';
  if (['zip', 'rar', '7z', 'tar', 'gz'].includes(ext)) return 'archive';
  return 'file';
}

export function titleFromFilename(filename: string): string {
  const withoutExt = filename.replace(/\.[^/.]+$/, '');
  return withoutExt.replace(/^\d+[\s_-]*/, '').trim() || withoutExt;
}

export function buildMaterialR2Key(
  courseCode: string,
  chapterNumber: number | null,
  filename: string,
): string {
  const chFolder = `ch${String(Math.max(0, chapterNumber ?? 0)).padStart(2, '0')}`;
  const cleaned = filename.trim().replace(/[^A-Za-z0-9._\-\u0600-\u06FF]/g, '_').slice(0, 140) || 'file.bin';
  return `courses/${courseCode}/${chFolder}/${Date.now()}_${cleaned}`;
}

export function formatDuration(seconds: number | null | undefined): string {
  if (!seconds || seconds <= 0) return '';
  const mins = Math.floor(seconds / 60);
  const secs = Math.floor(seconds % 60);
  if (mins >= 60) {
    const hrs = Math.floor(mins / 60);
    const remMins = mins % 60;
    return `${hrs}:${String(remMins).padStart(2, '0')}:${String(secs).padStart(2, '0')}`;
  }
  return `${mins}:${String(secs).padStart(2, '0')}`;
}

export function extractMediaDuration(file: File, type: MaterialType): Promise<number | null> {
  if (type !== 'video' && type !== 'audio') return Promise.resolve(null);
  return new Promise((resolve) => {
    const objectUrl = URL.createObjectURL(file);
    const el = document.createElement(type === 'video' ? 'video' : 'audio');
    let settled = false;

    const finish = (val: number | null) => {
      if (settled) return;
      settled = true;
      clearTimeout(timer);
      el.removeAttribute('src');
      el.load();
      URL.revokeObjectURL(objectUrl);
      resolve(val);
    };

    const timer = setTimeout(() => finish(null), 4000);
    el.preload = 'metadata';
    el.onloadedmetadata = () => {
      const d = Number.isFinite(el.duration) && el.duration > 0 ? Math.round(el.duration) : null;
      finish(d);
    };
    el.onerror = () => finish(null);
    el.src = objectUrl;
  });
}

function xhrPut(
  url: string,
  body: Blob,
  headers: Record<string, string>,
  onProgress?: (loaded: number, total: number) => void,
): Promise<{ status: number; responseText: string }> {
  return new Promise((resolve, reject) => {
    const xhr = new XMLHttpRequest();
    xhr.open('PUT', url, true);
    for (const [k, v] of Object.entries(headers)) {
      xhr.setRequestHeader(k, v);
    }
    if (onProgress) {
      xhr.upload.onprogress = (ev) => {
        if (ev.lengthComputable) onProgress(ev.loaded, ev.total);
      };
    }
    xhr.onload = () => resolve({ status: xhr.status, responseText: xhr.responseText });
    xhr.onerror = () => reject(new Error('Network error during file upload'));
    xhr.onabort = () => reject(new Error('Upload canceled'));
    xhr.send(body);
  });
}

async function getAccessToken(): Promise<string> {
  const { data } = await supabase.auth.getSession();
  const token = data.session?.access_token;
  if (!token) throw new Error('Not authenticated');
  return token;
}

export async function uploadCourseMaterialFile(opts: {
  courseId: number;
  key: string;
  file: File;
  onProgress?: (percent: number) => void;
}): Promise<void> {
  const { courseId, key, file, onProgress } = opts;
  const token = await getAccessToken();
  const contentType = file.type || 'application/octet-stream';
  const authHeaders = {
    Authorization: `Bearer ${token}`,
    'Content-Type': contentType,
  };

  if (file.size <= SINGLE_UPLOAD_MAX) {
    const url = `${R2_WORKER_URL}/material?course_id=${courseId}&key=${encodeURIComponent(key)}`;
    const res = await xhrPut(url, file, authHeaders, (loaded, total) => {
      if (onProgress && total > 0) {
        onProgress(Math.min(99, Math.round((loaded / total) * 100)));
      }
    });
    if (res.status < 200 || res.status >= 300) {
      let msg = `Upload failed (${res.status})`;
      try {
        const parsed = JSON.parse(res.responseText) as { error?: string };
        if (parsed.error) msg = parsed.error;
      } catch {
        // keep default
      }
      throw new Error(msg);
    }
    onProgress?.(100);
    return;
  }

  // Large file -> R2 Multipart Upload
  const createRes = await fetch(
    `${R2_WORKER_URL}/material/mpu/create?course_id=${courseId}&key=${encodeURIComponent(key)}`,
    { method: 'POST', headers: authHeaders },
  );
  const createJson = (await createRes.json().catch(() => ({}))) as { upload_id?: string; error?: string };
  if (!createRes.ok || !createJson.upload_id) {
    throw new Error(createJson.error || `Failed to start multipart upload (${createRes.status})`);
  }

  const uploadId = createJson.upload_id;
  const parts: Array<{ partNumber: number; etag: string }> = [];

  try {
    let offset = 0;
    let partNumber = 1;
    while (offset < file.size) {
      const end = Math.min(file.size, offset + MPU_PART_SIZE);
      const chunk = file.slice(offset, end);
      const partUrl = `${R2_WORKER_URL}/material/mpu/part?course_id=${courseId}&key=${encodeURIComponent(key)}&upload_id=${encodeURIComponent(uploadId)}&part_number=${partNumber}`;

      const res = await xhrPut(partUrl, chunk, { Authorization: `Bearer ${token}` }, (loaded) => {
        if (onProgress) {
          const totalLoaded = offset + loaded;
          onProgress(Math.min(99, Math.round((totalLoaded / file.size) * 100)));
        }
      });

      if (res.status < 200 || res.status >= 300) {
        throw new Error(`Part ${partNumber} failed (${res.status})`);
      }
      const partData = JSON.parse(res.responseText) as { partNumber: number; etag: string };
      parts.push({ partNumber: partData.partNumber, etag: partData.etag });

      offset = end;
      partNumber++;
    }

    const completeRes = await fetch(
      `${R2_WORKER_URL}/material/mpu/complete?course_id=${courseId}&key=${encodeURIComponent(key)}&upload_id=${encodeURIComponent(uploadId)}`,
      {
        method: 'POST',
        headers: {
          Authorization: `Bearer ${token}`,
          'Content-Type': 'application/json',
        },
        body: JSON.stringify({ parts }),
      },
    );
    if (!completeRes.ok) {
      const errJson = (await completeRes.json().catch(() => ({}))) as { error?: string };
      throw new Error(errJson.error || `Failed to finalize upload (${completeRes.status})`);
    }
    onProgress?.(100);
  } catch (err) {
    await fetch(
      `${R2_WORKER_URL}/material/mpu/abort?course_id=${courseId}&key=${encodeURIComponent(key)}&upload_id=${encodeURIComponent(uploadId)}`,
      { method: 'POST', headers: { Authorization: `Bearer ${token}` } },
    ).catch(() => {});
    throw err;
  }
}

export async function deleteCourseMaterialFile(courseId: number, key: string): Promise<void> {
  const token = await getAccessToken();
  await fetch(`${R2_WORKER_URL}/material?course_id=${courseId}&key=${encodeURIComponent(key)}`, {
    method: 'DELETE',
    headers: { Authorization: `Bearer ${token}` },
  }).catch(() => {});
}
