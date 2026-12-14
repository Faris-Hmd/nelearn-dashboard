import { createClient } from '@supabase/supabase-js';

export const SUPABASE_URL = (import.meta.env.VITE_SUPABASE_URL as string).trim();
export const SUPABASE_ANON_KEY = (import.meta.env.VITE_SUPABASE_PUBLISHABLE_KEY as string).trim();
export const R2_PUBLIC_URL = ((import.meta.env.VITE_R2_PUBLIC_URL as string) || '').replace(/\/+$/, '');

export const supabase = createClient(SUPABASE_URL, SUPABASE_ANON_KEY, {
  auth: {
    persistSession: true,
    autoRefreshToken: true,
  },
});

export async function callEdgeFunction<T = unknown>(
  name: string,
  payload: Record<string, unknown>,
): Promise<T> {
  const { data: sessionData } = await supabase.auth.getSession();
  const token = sessionData.session?.access_token;
  if (!token) throw new Error('Not authenticated');

  const res = await fetch(`${SUPABASE_URL}/functions/v1/${name}`, {
    method: 'POST',
    headers: {
      'Content-Type': 'application/json',
      apikey: SUPABASE_ANON_KEY,
      Authorization: `Bearer ${token}`,
    },
    body: JSON.stringify(payload),
  });

  const data = await res.json().catch(() => ({}));
  if (!res.ok) {
    throw new Error((data as { error?: string })?.error || `Request failed (${res.status})`);
  }
  return data as T;
}

export function getPublicPromptUrl(r2Key: string | null | undefined): string | null {
  if (!r2Key || !R2_PUBLIC_URL) return null;
  const encoded = r2Key.split('/').map((s) => encodeURIComponent(s)).join('/');
  return `${R2_PUBLIC_URL}/${encoded}`;
}
