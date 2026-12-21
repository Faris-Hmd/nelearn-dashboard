import React, { createContext, useContext, useEffect, useState } from 'react';
import { normalizeStaffEmail, supabase } from '../lib/supabase';
import { dict, type TKey } from '../lib/i18n';
import { invalidateCache } from '../lib/queryCache';
import type { AuthRoleInfo, Lang } from '../lib/types';

interface AuthContextValue {
  loading: boolean;
  roleInfo: AuthRoleInfo | null;
  authError: string | null;
  lang: Lang;
  isRTL: boolean;
  t: (key: TKey) => string;
  toggleLang: () => void;
  signIn: (email: string, password: string) => Promise<void>;
  signOut: () => Promise<void>;
}

const AuthContext = createContext<AuthContextValue | null>(null);

export const AuthProvider: React.FC<{ children: React.ReactNode }> = ({ children }) => {
  const [loading, setLoading] = useState(true);
  const [roleInfo, setRoleInfo] = useState<AuthRoleInfo | null>(null);
  const resolvedUserIdRef = React.useRef<string | null>(null);
  const [authError, setAuthError] = useState<string | null>(null);
  const [lang, setLang] = useState<Lang>(() => {
    const saved = localStorage.getItem('nelearn_dash_lang');
    return saved === 'en' ? 'en' : 'ar';
  });

  const isRTL = lang === 'ar';

  useEffect(() => {
    document.documentElement.lang = lang;
    document.documentElement.dir = isRTL ? 'rtl' : 'ltr';
    localStorage.setItem('nelearn_dash_lang', lang);
  }, [lang, isRTL]);

  async function resolveRole(userId: string, email: string) {
    resolvedUserIdRef.current = userId;
    setAuthError(null);
    const { data: adminRow } = await supabase
      .from('admins')
      .select('full_name, role')
      .eq('auth_user_id', userId)
      .maybeSingle();

    if (adminRow) {
      setRoleInfo({
        role: 'admin',
        doctorId: null,
        fullName: adminRow.full_name,
        title: null,
        email,
      });
      setLoading(false);
      return;
    }

    const { data: docRow } = await supabase
      .from('doctors')
      .select('id, full_name, title, is_active')
      .eq('auth_user_id', userId)
      .maybeSingle();

    if (docRow && docRow.is_active) {
      setRoleInfo({
        role: 'doctor',
        doctorId: docRow.id,
        fullName: docRow.full_name,
        title: docRow.title,
        email,
      });
      setLoading(false);
      return;
    }

    const { data: leaderRow } = await supabase
      .from('cohort_leaders')
      .select('cohort_id, full_name, cohorts(department_id, semester)')
      .eq('auth_user_id', userId)
      .eq('is_active', true)
      .maybeSingle();

    if (leaderRow) {
      const cohortInfo = (leaderRow as unknown as {
        cohort_id: number;
        full_name: string;
        cohorts: { department_id: number; semester: number } | null;
      });
      setRoleInfo({
        role: 'cohort_leader',
        doctorId: null,
        leaderCohortId: cohortInfo.cohort_id,
        leaderDepartmentId: cohortInfo.cohorts?.department_id ?? null,
        leaderSemester: cohortInfo.cohorts?.semester ?? null,
        fullName: cohortInfo.full_name,
        title: isRTL ? 'قائد الدفعة' : 'Cohort Leader',
        email,
      });
      setLoading(false);
      return;
    }

    const { data: studRow } = await supabase
      .from('students')
      .select('student_id')
      .eq('auth_user_id', userId)
      .maybeSingle();

    await supabase.auth.signOut();
    setRoleInfo(null);
    setAuthError(
      studRow ? dict[lang].studentBlockedMsg : dict[lang].noRoleMsg,
    );
    setLoading(false);
  }

  useEffect(() => {
    let active = true;
    supabase.auth.getSession().then(({ data }) => {
      if (!active) return;
      const user = data.session?.user;
      if (!user) {
        setRoleInfo(null);
        setLoading(false);
      } else {
        resolveRole(user.id, user.email || '');
      }
    });

    const { data: sub } = supabase.auth.onAuthStateChange((event, session) => {
      if (!active) return;
      if (!session?.user) {
        resolvedUserIdRef.current = null;
        setRoleInfo(null);
        setLoading(false);
      } else if (
        event === 'TOKEN_REFRESHED' ||
        resolvedUserIdRef.current === session.user.id
      ) {
        // Same user already resolved — never flip loading=true and unmount the app
        return;
      } else {
        setLoading(true);
        resolveRole(session.user.id, session.user.email || '');
      }
    });

    return () => {
      active = false;
      sub.subscription.unsubscribe();
    };
  }, []);

  async function signIn(email: string, password: string) {
    setAuthError(null);
    const normalizedEmail = normalizeStaffEmail(email);
    if (!normalizedEmail) {
      throw new Error(t('invalidEmailMsg'));
    }
    const { error } = await supabase.auth.signInWithPassword({
      email: normalizedEmail,
      password,
    });
    if (error) throw error;
  }

  async function signOut() {
    resolvedUserIdRef.current = null;
    invalidateCache();
    await supabase.auth.signOut();
    setRoleInfo(null);
  }

  function toggleLang() {
    setLang((prev) => (prev === 'ar' ? 'en' : 'ar'));
  }

  function t(key: TKey): string {
    return dict[lang][key] ?? dict.en[key];
  }

  return (
    <AuthContext.Provider
      value={{ loading, roleInfo, authError, lang, isRTL, t, toggleLang, signIn, signOut }}
    >
      {children}
    </AuthContext.Provider>
  );
};

export function useAuth() {
  const ctx = useContext(AuthContext);
  if (!ctx) throw new Error('useAuth must be used inside AuthProvider');
  return ctx;
}
