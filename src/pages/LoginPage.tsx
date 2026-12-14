import React, { useState } from 'react';
import { Globe, Loader2, Lock, Mail } from 'lucide-react';
import { useAuth } from '../context/AuthContext';
import { NelearnLogo } from '../components/NelearnLogo';
import { normalizeStaffEmail } from '../lib/supabase';

export const LoginPage: React.FC = () => {
  const { signIn, authError, t, toggleLang } = useAuth();
  const [email, setEmail] = useState('');
  const [password, setPassword] = useState('');
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const resolvedEmail = normalizeStaffEmail(email);

  async function handleSubmit(e: React.FormEvent) {
    e.preventDefault();
    setError(null);
    if (!resolvedEmail) {
      setError(t('invalidEmailMsg'));
      return;
    }
    setBusy(true);
    try {
      await signIn(resolvedEmail, password);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Login failed');
    } finally {
      setBusy(false);
    }
  }

  const shownError = error || authError;

  return (
    <div className="min-h-screen flex flex-col bg-[#FAF7F2]">
      <div className="bg-[#1B1B1B] border-b-[4px] border-[#D08030] px-6 py-8 flex flex-col items-center relative">
        <button
          onClick={toggleLang}
          className="absolute top-4 end-4 inline-flex items-center gap-1.5 text-xs font-bold text-white/80 hover:text-white bg-white/10 px-3 py-1.5 rounded-full cursor-pointer"
        >
          <Globe className="w-3.5 h-3.5" />
          {t('switchLang')}
        </button>
        <NelearnLogo size="lg" variant="dark" subtitle={t('portalSubtitle')} />
      </div>

      <div className="flex-1 flex items-center justify-center p-4">
        <form
          onSubmit={handleSubmit}
          className="w-full max-w-md bg-white rounded-2xl border border-[#E6DDD2] shadow-sm p-6 sm:p-8 space-y-5"
        >
          <div>
            <h1 className="text-xl font-extrabold text-[#1A1A1A]">{t('signInTitle')}</h1>
            <p className="text-xs text-[#5F5A54] mt-1">{t('retentionHint')}</p>
          </div>

          {shownError && (
            <div className="rounded-xl bg-[#FDECEC] border border-[#C62828]/25 text-[#C62828] text-sm font-semibold px-4 py-3">
              {shownError}
            </div>
          )}

          <div className="space-y-1.5">
            <label className="block text-sm font-bold text-[#1A1A1A]">{t('email')}</label>
            <div className="relative">
              <Mail className="w-4 h-4 text-[#5F5A54] absolute top-1/2 -translate-y-1/2 start-3.5" />
              <input
                type="text"
                inputMode="email"
                autoComplete="username"
                autoCapitalize="none"
                autoCorrect="off"
                spellCheck={false}
                required
                dir="ltr"
                value={email}
                onChange={(e) => setEmail(e.target.value)}
                placeholder="doctor / doctor@nelearn.edu"
                className="w-full ps-10 pe-3.5 py-2.5 rounded-xl border border-[#E6DDD2] bg-[#FAF7F2]/60 focus:outline-none focus:border-[#C46339] text-sm"
              />
            </div>
            {resolvedEmail && !email.includes('@') && (
              <p className="text-xs font-semibold text-[#C46339] px-1" dir="ltr">
                {resolvedEmail}
              </p>
            )}
          </div>

          <div className="space-y-1.5">
            <label className="block text-sm font-bold text-[#1A1A1A]">{t('password')}</label>
            <div className="relative">
              <Lock className="w-4 h-4 text-[#5F5A54] absolute top-1/2 -translate-y-1/2 start-3.5" />
              <input
                type="password"
                required
                dir="ltr"
                value={password}
                onChange={(e) => setPassword(e.target.value)}
                placeholder="••••••••"
                className="w-full ps-10 pe-3.5 py-2.5 rounded-xl border border-[#E6DDD2] bg-[#FAF7F2]/60 focus:outline-none focus:border-[#C46339] text-sm"
              />
            </div>
          </div>

          <button
            type="submit"
            disabled={busy}
            className="w-full py-3 rounded-xl bg-[#C46339] hover:bg-[#b0552f] disabled:opacity-60 text-white font-extrabold text-sm transition-colors cursor-pointer inline-flex items-center justify-center gap-2"
          >
            {busy && <Loader2 className="w-4 h-4 animate-spin" />}
            {busy ? t('signingIn') : t('signIn')}
          </button>
        </form>
      </div>
    </div>
  );
};
