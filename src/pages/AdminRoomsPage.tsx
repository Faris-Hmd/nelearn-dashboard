import React, { useCallback, useMemo, useState } from 'react';
import {
  AlertCircle,
  Building2,
  Cpu,
  Edit3,
  Loader2,
  Plus,
  Power,
  Search,
  ShieldAlert,
  Trash2,
  X,
} from 'lucide-react';
import { DelayedConfirmButton } from '../components/DelayedConfirmButton';
import { LoadingBar, LoadingSpinner } from '../components/LoadingIndicator';
import { StatCard } from '../components/StatCard';
import { useAuth } from '../context/AuthContext';
import { useRealtimeSync } from '../hooks/useRealtimeSync';
import { getCached, invalidateCache, setCached } from '../lib/queryCache';
import { supabase } from '../lib/supabase';
import type { RoomRow, RoomType } from '../lib/types';

const ROOMS_TABLES = [{ table: 'rooms' }];
const ROOMS_CACHE_KEY = 'rooms:all';

export const AdminRoomsPage: React.FC = () => {
  const { roleInfo, isRTL, t } = useAuth();
  const initialCache = useMemo(() => getCached<RoomRow[]>(ROOMS_CACHE_KEY), []);
  const [rooms, setRooms] = useState<RoomRow[]>(() => initialCache?.data ?? []);

  // Filters
  const [search, setSearch] = useState('');
  const [typeFilter, setTypeFilter] = useState<'all' | RoomType>('all');
  const [minCap, setMinCap] = useState('');

  // Add / Edit Room Modal
  const [modalOpen, setModalOpen] = useState(false);
  const [editing, setEditing] = useState<RoomRow | null>(null);
  const [nameEn, setNameEn] = useState('');
  const [nameAr, setNameAr] = useState('');
  const [roomType, setRoomType] = useState<RoomType>('lecture_hall');
  const [capacity, setCapacity] = useState('50');
  const [building, setBuilding] = useState('');
  const [isActive, setIsActive] = useState(true);
  const [busy, setBusy] = useState(false);
  const [err, setErr] = useState<string | null>(null);

  // Delete Modal
  const [deleteTarget, setDeleteTarget] = useState<RoomRow | null>(null);

  const loadAll = useCallback(async () => {
    const cached = getCached<RoomRow[]>(ROOMS_CACHE_KEY);
    if (cached?.fresh) {
      setRooms(cached.data);
      return;
    }
    const { data } = await supabase
      .from('rooms')
      .select('id, name, name_ar, type, capacity, lab_type, building, is_active')
      .order('type')
      .order('capacity', { ascending: false })
      .order('name');
    if (data) {
      const next = data as RoomRow[];
      setRooms(next);
      setCached<RoomRow[]>(ROOMS_CACHE_KEY, next);
    }
  }, []);

  const { loading, refreshing, refreshNow } = useRealtimeSync({
    channelKey: 'admin-rooms-live',
    tables: ROOMS_TABLES,
    onLoad: loadAll,
    onRealtimeChange: () => invalidateCache('rooms:'),
    enabled: roleInfo?.role === 'admin',
    debounceMs: 300,
    initialSilent: Boolean(initialCache),
    periodicRefreshMs: 30_000,
  });

  const filtered = useMemo(() => {
    const q = search.trim().toLowerCase();
    const minC = Number(minCap) || 0;
    return rooms.filter((r) => {
      if (typeFilter !== 'all' && r.type !== typeFilter) return false;
      if (minC > 0 && r.capacity < minC) return false;
      if (q) {
        const hay = `${r.name} ${r.name_ar ?? ''} ${r.building ?? ''}`.toLowerCase();
        if (!hay.includes(q)) return false;
      }
      return true;
    });
  }, [rooms, search, typeFilter, minCap]);

  const stats = useMemo(() => {
    const halls = rooms.filter((r) => r.type === 'lecture_hall').length;
    const labs = rooms.filter((r) => r.type === 'lab').length;
    const active = rooms.filter((r) => r.is_active).length;
    return { total: rooms.length, halls, labs, active };
  }, [rooms]);

  if (roleInfo?.role !== 'admin') {
    return (
      <div className="bg-white rounded-2xl border border-[#E6DDD2] p-10 text-center space-y-2">
        <ShieldAlert className="w-10 h-10 text-[#C62828] mx-auto" />
        <p className="font-bold text-[#C62828]">Restricted to Super Admin</p>
      </div>
    );
  }

  function openAdd() {
    setEditing(null);
    setNameEn('');
    setNameAr('');
    setRoomType('lecture_hall');
    setCapacity('50');
    setBuilding('');
    setIsActive(true);
    setErr(null);
    setModalOpen(true);
  }

  function openEdit(r: RoomRow) {
    setEditing(r);
    setNameEn(r.name);
    setNameAr(r.name_ar ?? '');
    setRoomType(r.type);
    setCapacity(String(r.capacity));
    setBuilding(r.building ?? '');
    setIsActive(r.is_active);
    setErr(null);
    setModalOpen(true);
  }

  async function handleSaveRoom(e: React.FormEvent) {
    e.preventDefault();
    setErr(null);
    const cleanName = nameEn.trim();
    const cap = Number(capacity);
    if (!cleanName || !Number.isFinite(cap) || cap <= 0) {
      setErr(isRTL ? 'الاسم والسعة الصالحة مطلوبان' : 'Valid name and capacity are required');
      return;
    }
    setBusy(true);
    try {
      const payload = {
        name: cleanName,
        name_ar: nameAr.trim() || null,
        type: roomType,
        capacity: Math.floor(cap),
        lab_type: roomType === 'lab' ? 'computer' : null,
        building: building.trim() || null,
        is_active: isActive,
      };
      if (editing) {
        const { error } = await supabase.from('rooms').update(payload).eq('id', editing.id);
        if (error) throw error;
      } else {
        const { error } = await supabase.from('rooms').insert(payload);
        if (error) throw error;
      }
      setModalOpen(false);
      invalidateCache('rooms:');
      await refreshNow();
    } catch (e2) {
      setErr(e2 instanceof Error ? e2.message : 'Failed to save room');
    } finally {
      setBusy(false);
    }
  }

  async function handleToggleActive(r: RoomRow) {
    setBusy(true);
    try {
      await supabase.from('rooms').update({ is_active: !r.is_active }).eq('id', r.id);
      invalidateCache('rooms:');
      await refreshNow();
    } finally {
      setBusy(false);
    }
  }

  async function handleDeleteRoom() {
    if (!deleteTarget) return;
    setBusy(true);
    setErr(null);
    try {
      const { error } = await supabase.from('rooms').delete().eq('id', deleteTarget.id);
      if (error) throw error;
      setDeleteTarget(null);
      invalidateCache('rooms:');
      await refreshNow();
    } catch (e2) {
      setErr(e2 instanceof Error ? e2.message : 'Cannot delete room referenced by timetable sessions');
    } finally {
      setBusy(false);
    }
  }

  return (
    <div className="space-y-5">
      <LoadingBar active={loading || refreshing || busy} />

      <div className="flex items-start sm:items-center justify-between gap-3">
        <div className="min-w-0">
          <h1 className="text-xl sm:text-2xl font-extrabold text-[#1A1A1A]">{t('roomsAdminTitle')}</h1>
          <p className="hidden sm:block text-xs text-[#5F5A54] mt-1">{t('roomsAdminSub')}</p>
        </div>
        <button
          onClick={openAdd}
          className="inline-flex items-center justify-center gap-1.5 sm:gap-2 px-3 py-2 sm:px-4 sm:py-2.5 rounded-xl bg-[#C46339] hover:bg-[#b0552f] text-white text-xs sm:text-sm font-bold shadow-sm cursor-pointer shrink-0 whitespace-nowrap"
        >
          <Plus className="w-4 h-4" />
          {t('addRoomBtn')}
        </button>
      </div>

      <div className="grid grid-cols-2 lg:grid-cols-4 gap-3">
        <StatCard label={t('totalRoomsStat')} value={stats.total} icon={Building2} iconClassName="bg-[#F6ECE4] text-[#C46339]" />
        <StatCard label={t('lectureHallsStat')} value={stats.halls} icon={Building2} iconClassName="bg-[#FDF3E4] text-[#D08030]" />
        <StatCard label={t('computerLabsStat')} value={stats.labs} icon={Cpu} iconClassName="bg-[#E3F2FD] text-[#1565C0]" />
        <StatCard label={t('activeRoomsStat')} value={stats.active} icon={Power} iconClassName="bg-[#E6F7EE] text-[#00A450]" />
      </div>

      {/* Filters */}
      <div className="bg-white rounded-2xl border border-[#E6DDD2] p-3.5 flex flex-wrap items-center gap-3">
        <div className="relative flex-1 min-w-[200px]">
          <Search className="w-4 h-4 text-[#5F5A54] absolute top-1/2 -translate-y-1/2 start-3" />
          <input
            value={search}
            onChange={(e) => setSearch(e.target.value)}
            placeholder={isRTL ? 'ابحث باسم القاعة أو المبنى...' : 'Search room or building...'}
            className="w-full ps-9 pe-3 py-2 rounded-xl border border-[#E6DDD2] text-sm focus:outline-none focus:border-[#C46339]"
          />
        </div>
        <div className="grid grid-cols-2 sm:flex gap-2.5 w-full sm:w-auto">
          <select
            value={typeFilter}
            onChange={(e) => setTypeFilter(e.target.value as 'all' | RoomType)}
            className="w-full sm:w-auto px-3 py-2 rounded-xl border border-[#E6DDD2] text-xs sm:text-sm font-bold bg-[#FAF7F2]/60"
          >
            <option value="all">{t('statusAll')}</option>
            <option value="lecture_hall">{t('roomTypeLectureHall')}</option>
            <option value="lab">{t('roomTypeLab')}</option>
          </select>
          <input
            type="number"
            min={0}
            value={minCap}
            onChange={(e) => setMinCap(e.target.value)}
            placeholder={isRTL ? 'أدنى سعة...' : 'Min capacity...'}
            className="w-full sm:w-36 px-3 py-2 rounded-xl border border-[#E6DDD2] bg-[#FAF7F2]/60 text-xs sm:text-sm"
          />
        </div>
      </div>

      {loading ? (
        <LoadingSpinner />
      ) : (
        <table className="w-full text-sm border-separate border-spacing-0">
          <thead className="bg-[#C46339] text-xs font-extrabold text-white">
            <tr>
              <th className="sticky top-[60px] z-20 bg-[#C46339] whitespace-nowrap text-start px-3 sm:px-4 py-3">{t('roomNameEnLabel')}</th>
              <th className="sticky top-[60px] z-20 bg-[#C46339] whitespace-nowrap hidden sm:table-cell text-start px-4 py-3">{t('roomTypeLabel')}</th>
              <th className="sticky top-[60px] z-20 bg-[#C46339] whitespace-nowrap text-start px-3 sm:px-4 py-3">{t('roomCapacityLabel')}</th>
              <th className="sticky top-[60px] z-20 bg-[#C46339] whitespace-nowrap hidden md:table-cell text-start px-4 py-3">{t('roomBuildingLabel')}</th>
              <th className="sticky top-[60px] z-20 bg-[#C46339] whitespace-nowrap hidden lg:table-cell text-start px-4 py-3">{isRTL ? 'الحالة' : 'Status'}</th>
              <th className="sticky top-[60px] z-20 bg-[#C46339] whitespace-nowrap text-end px-3 sm:px-4 py-3">{t('actionsColHeader')}</th>
            </tr>
          </thead>
          <tbody className="bg-white [&_td]:border-b [&_td]:border-[#E6DDD2] [&_tr>td:first-child]:border-s [&_tr>td:last-child]:border-e [&_tr:last-child>td:first-child]:rounded-es-2xl [&_tr:last-child>td:last-child]:rounded-ee-2xl">
              {filtered.map((r) => (
                <tr key={r.id} className={!r.is_active ? 'bg-[#FAF7F2]/60 opacity-75' : 'hover:bg-[#FAF7F2]/50'}>
                  <td className="px-3 sm:px-4 py-3">
                    <div className="font-bold text-[#1A1A1A]">{isRTL ? r.name_ar || r.name : r.name}</div>
                    <div className="text-xs text-[#5F5A54]">{isRTL ? r.name : r.name_ar}</div>
                  </td>
                  <td className="hidden sm:table-cell px-4 py-3">
                    <span
                      className={`inline-flex items-center gap-1 px-2.5 py-0.5 rounded-full text-xs font-bold ${
                        r.type === 'lab'
                          ? 'bg-[#E3F2FD] text-[#1565C0]'
                          : 'bg-[#FDF3E4] text-[#8D5500]'
                      }`}
                    >
                      {r.type === 'lab' ? t('roomTypeLab') : t('roomTypeLectureHall')}
                    </span>
                  </td>
                  <td className="px-3 sm:px-4 py-3 font-extrabold text-[#1A1A1A]">{r.capacity}</td>
                  <td className="hidden md:table-cell px-4 py-3 text-xs font-semibold text-[#5F5A54]">{r.building || '—'}</td>
                  <td className="hidden lg:table-cell px-4 py-3">
                    <button
                      onClick={() => void handleToggleActive(r)}
                      className={`text-xs font-bold px-2.5 py-1 rounded-full cursor-pointer ${
                        r.is_active
                          ? 'bg-[#E6F7EE] text-[#00A450]'
                          : 'bg-[#FDECEC] text-[#C62828]'
                      }`}
                    >
                      {r.is_active ? t('roomActiveLabel') : t('roomInactiveLabel')}
                    </button>
                  </td>
                  <td className="px-3 sm:px-4 py-3">
                    <div className="flex items-center justify-end gap-1.5">
                      <button
                        onClick={() => openEdit(r)}
                        className="p-1.5 rounded-lg hover:bg-[#FAF7F2] text-[#5F5A54] hover:text-[#1A1A1A] cursor-pointer"
                        title={t('editRoomBtn')}
                      >
                        <Edit3 className="w-4 h-4" />
                      </button>
                      <button
                        onClick={() => {
                          setDeleteTarget(r);
                          setErr(null);
                        }}
                        className="p-1.5 rounded-lg hover:bg-red-50 text-[#5F5A54] hover:text-[#C62828] cursor-pointer"
                      >
                        <Trash2 className="w-4 h-4" />
                      </button>
                    </div>
                  </td>
                </tr>
              ))}
          </tbody>
        </table>
      )}

      {/* Add/Edit Room Modal */}
      {modalOpen && (
        <div className="fixed inset-0 z-50 bg-black/45 flex items-center justify-center p-4">
          <div className="bg-white rounded-2xl border border-[#E6DDD2] w-full max-w-md shadow-xl overflow-hidden">
            <div className="px-5 py-4 border-b border-[#E6DDD2] flex items-center justify-between">
              <h2 className="font-extrabold text-[#1A1A1A]">
                {editing ? t('editRoomBtn') : t('addRoomBtn')}
              </h2>
              <button onClick={() => setModalOpen(false)} className="p-1 rounded-lg hover:bg-[#FAF7F2]">
                <X className="w-5 h-5" />
              </button>
            </div>
            <form onSubmit={handleSaveRoom} className="p-5 space-y-3.5">
              {err && (
                <div className="p-3 rounded-xl bg-red-50 border border-red-200 text-xs font-bold text-[#C62828] flex items-center gap-2">
                  <AlertCircle className="w-4 h-4 shrink-0" />
                  <span>{err}</span>
                </div>
              )}
              <div>
                <label className="block text-xs font-bold text-[#5F5A54] mb-1">{t('roomNameEnLabel')}</label>
                <input
                  required
                  value={nameEn}
                  onChange={(e) => setNameEn(e.target.value)}
                  className="w-full px-3 py-2 rounded-xl border border-[#E6DDD2] text-sm"
                  dir="ltr"
                />
              </div>
              <div>
                <label className="block text-xs font-bold text-[#5F5A54] mb-1">{t('roomNameArLabel')}</label>
                <input
                  value={nameAr}
                  onChange={(e) => setNameAr(e.target.value)}
                  className="w-full px-3 py-2 rounded-xl border border-[#E6DDD2] text-sm"
                  dir="rtl"
                />
              </div>
              <div className="grid grid-cols-2 gap-3">
                <div>
                  <label className="block text-xs font-bold text-[#5F5A54] mb-1">{t('roomTypeLabel')}</label>
                  <select
                    value={roomType}
                    onChange={(e) => setRoomType(e.target.value as RoomType)}
                    className="w-full px-3 py-2 rounded-xl border border-[#E6DDD2] text-sm bg-white"
                  >
                    <option value="lecture_hall">{t('roomTypeLectureHall')}</option>
                    <option value="lab">{t('roomTypeLab')}</option>
                  </select>
                </div>
                <div>
                  <label className="block text-xs font-bold text-[#5F5A54] mb-1">{t('roomCapacityLabel')}</label>
                  <input
                    type="number"
                    required
                    min={1}
                    max={1000}
                    value={capacity}
                    onChange={(e) => setCapacity(e.target.value)}
                    className="w-full px-3 py-2 rounded-xl border border-[#E6DDD2] text-sm"
                  />
                </div>
              </div>
              <div>
                <label className="block text-xs font-bold text-[#5F5A54] mb-1">{t('roomBuildingLabel')}</label>
                <input
                  value={building}
                  onChange={(e) => setBuilding(e.target.value)}
                  className="w-full px-3 py-2 rounded-xl border border-[#E6DDD2] text-sm"
                />
              </div>
              <label className="flex items-center gap-2 text-sm font-semibold text-[#1A1A1A] cursor-pointer">
                <input
                  type="checkbox"
                  checked={isActive}
                  onChange={(e) => setIsActive(e.target.checked)}
                  className="rounded border-[#E6DDD2]"
                />
                {t('roomActiveLabel')}
              </label>
              <div className="flex justify-end gap-2 pt-2">
                <button
                  type="button"
                  onClick={() => setModalOpen(false)}
                  className="px-4 py-2 rounded-xl border border-[#E6DDD2] text-sm font-bold text-[#5F5A54] cursor-pointer"
                >
                  {t('cancel')}
                </button>
                <button
                  type="submit"
                  disabled={busy}
                  className="inline-flex items-center gap-2 px-4 py-2 rounded-xl bg-[#C46339] hover:bg-[#b0552f] text-white text-sm font-bold disabled:opacity-60 cursor-pointer"
                >
                  {busy && <Loader2 className="w-4 h-4 animate-spin" />}
                  {t('saveChanges')}
                </button>
              </div>
            </form>
          </div>
        </div>
      )}

      {/* Delete Confirmation Modal */}
      {deleteTarget && (
        <div className="fixed inset-0 z-50 bg-black/45 flex items-center justify-center p-4">
          <div className="bg-white rounded-2xl border border-[#E6DDD2] w-full max-w-sm p-5 space-y-4 shadow-xl">
            <h3 className="font-extrabold text-[#1A1A1A]">
              {isRTL ? 'حذف القاعة / المعمل' : 'Delete Room / Lab'}
            </h3>
            <p className="text-sm text-[#5F5A54]">
              {isRTL ? `هل أنت متأكد من حذف "${deleteTarget.name_ar || deleteTarget.name}"؟` : `Delete "${deleteTarget.name}"?`}
            </p>
            {err && <p className="text-xs font-bold text-[#C62828]">{err}</p>}
            <div className="flex justify-end gap-2">
              <button
                onClick={() => setDeleteTarget(null)}
                className="px-4 py-2 rounded-xl border border-[#E6DDD2] text-sm font-bold cursor-pointer"
              >
                {t('cancel')}
              </button>
              <DelayedConfirmButton
                delaySeconds={3}
                busy={busy}
                onClick={() => void handleDeleteRoom()}
                className="inline-flex items-center gap-1.5 px-4 py-2 rounded-xl bg-[#C62828] text-white text-sm font-bold cursor-pointer"
              >
                {isRTL ? 'حذف' : 'Delete'}
              </DelayedConfirmButton>
            </div>
          </div>
        </div>
      )}
    </div>
  );
};
