import { useCallback, useEffect, useRef, useState } from 'react';
import type { RealtimePostgresChangesPayload } from '@supabase/supabase-js';
import { supabase } from '../lib/supabase';

export type RealtimeStatus = 'connecting' | 'live' | 'fallback';

export interface RealtimeTableWatch {
  table: string;
  event?: '*' | 'INSERT' | 'UPDATE' | 'DELETE';
  filter?: string;
  shouldRefresh?: (payload: RealtimePostgresChangesPayload<Record<string, unknown>>) => boolean;
}

interface UseRealtimeSyncOptions {
  channelKey: string;
  tables: RealtimeTableWatch[];
  onLoad: () => Promise<void>;
  onRealtimeChange?: () => void;
  enabled?: boolean;
  initialSilent?: boolean;
  debounceMs?: number;
  focusThrottleMs?: number;
  fallbackPollMs?: number;
  periodicRefreshMs?: number;
}

export function useRealtimeSync({
  channelKey,
  tables,
  onLoad,
  onRealtimeChange,
  enabled = true,
  initialSilent = false,
  debounceMs = 250,
  focusThrottleMs = 2000,
  fallbackPollMs = 30000,
  periodicRefreshMs,
}: UseRealtimeSyncOptions) {
  const [loading, setLoading] = useState(!initialSilent);
  const [refreshing, setRefreshing] = useState(false);
  const [realtimeStatus, setRealtimeStatus] = useState<RealtimeStatus>('connecting');

  const onLoadRef = useRef(onLoad);
  onLoadRef.current = onLoad;

  const onRealtimeChangeRef = useRef(onRealtimeChange);
  onRealtimeChangeRef.current = onRealtimeChange;

  const tablesRef = useRef(tables);
  tablesRef.current = tables;

  const inFlightRef = useRef(false);
  const queuedSilentRef = useRef(false);
  const lastFetchAtRef = useRef(0);
  const debounceTimerRef = useRef<number | null>(null);
  const mountedRef = useRef(true);
  const channelSeqRef = useRef(0);

  const runLoad = useCallback(async (silent: boolean) => {
    if (inFlightRef.current) {
      queuedSilentRef.current = true;
      return;
    }

    inFlightRef.current = true;
    if (silent) {
      setRefreshing(true);
    } else {
      setLoading(true);
    }

    try {
      await onLoadRef.current();
      lastFetchAtRef.current = Date.now();
    } catch (err) {
      console.error('Dashboard sync error:', err);
    } finally {
      inFlightRef.current = false;
      if (mountedRef.current) {
        setLoading(false);
        setRefreshing(false);
      }
      if (queuedSilentRef.current && mountedRef.current) {
        queuedSilentRef.current = false;
        void runLoad(true);
      }
    }
  }, []);

  const scheduleSilentRefresh = useCallback(() => {
    if (debounceTimerRef.current !== null) {
      window.clearTimeout(debounceTimerRef.current);
    }
    debounceTimerRef.current = window.setTimeout(() => {
      debounceTimerRef.current = null;
      void runLoad(true);
    }, debounceMs);
  }, [debounceMs, runLoad]);

  const refreshNow = useCallback(
    (opts?: { silent?: boolean }) => runLoad(opts?.silent ?? true),
    [runLoad],
  );

  // Initial load + Supabase Realtime subscription
  useEffect(() => {
    mountedRef.current = true;
    let cancelled = false;
    if (!enabled) {
      setLoading(false);
      setRealtimeStatus('fallback');
      return;
    }

    setRealtimeStatus('connecting');
    void runLoad(initialSilent);

    const instanceChannelKey = `${channelKey}:${++channelSeqRef.current}`;
    const channel = supabase.channel(instanceChannelKey);
    for (const watch of tablesRef.current) {
      channel.on(
        'postgres_changes',
        {
          event: watch.event ?? '*',
          schema: 'public',
          table: watch.table,
          ...(watch.filter ? { filter: watch.filter } : {}),
        },
        (payload) => {
          if (cancelled) return;
          if (
            watch.shouldRefresh &&
            !watch.shouldRefresh(payload as RealtimePostgresChangesPayload<Record<string, unknown>>)
          ) {
            return;
          }
          onRealtimeChangeRef.current?.();
          scheduleSilentRefresh();
        },
      );
    }

    channel.subscribe((status) => {
      if (cancelled || !mountedRef.current) return;
      if (status === 'SUBSCRIBED') {
        setRealtimeStatus('live');
      } else if (status === 'CHANNEL_ERROR' || status === 'TIMED_OUT' || status === 'CLOSED') {
        setRealtimeStatus('fallback');
      } else {
        setRealtimeStatus('connecting');
      }
    });

    return () => {
      cancelled = true;
      mountedRef.current = false;
      if (debounceTimerRef.current !== null) {
        window.clearTimeout(debounceTimerRef.current);
        debounceTimerRef.current = null;
      }
      void supabase.removeChannel(channel);
    };
  }, [channelKey, enabled, runLoad, scheduleSilentRefresh]);

  // Pull on window focus / tab visibility / network reconnect
  useEffect(() => {
    if (!enabled) return;

    const maybePullOnFocus = () => {
      if (document.visibilityState !== 'visible') return;
      if (Date.now() - lastFetchAtRef.current < focusThrottleMs) return;
      void runLoad(true);
    };

    window.addEventListener('focus', maybePullOnFocus);
    window.addEventListener('online', maybePullOnFocus);
    document.addEventListener('visibilitychange', maybePullOnFocus);

    return () => {
      window.removeEventListener('focus', maybePullOnFocus);
      window.removeEventListener('online', maybePullOnFocus);
      document.removeEventListener('visibilitychange', maybePullOnFocus);
    };
  }, [enabled, focusThrottleMs, runLoad]);

  // Lightweight fallback poll only when Realtime is not connected and tab is visible
  useEffect(() => {
    if (!enabled || realtimeStatus === 'live') return;

    const timer = window.setInterval(() => {
      if (document.visibilityState === 'visible') {
        void runLoad(true);
      }
    }, fallbackPollMs);

    return () => window.clearInterval(timer);
  }, [enabled, fallbackPollMs, realtimeStatus, runLoad]);

  // Optional periodic background refresh (e.g. 30s SWR refresh while tab is visible)
  useEffect(() => {
    if (!enabled || !periodicRefreshMs) return;

    const timer = window.setInterval(() => {
      if (document.visibilityState === 'visible') {
        onRealtimeChangeRef.current?.();
        void runLoad(true);
      }
    }, periodicRefreshMs);

    return () => window.clearInterval(timer);
  }, [enabled, periodicRefreshMs, runLoad]);

  return {
    loading,
    refreshing,
    realtimeStatus,
    refreshNow,
  };
}
