import React, { useCallback, useEffect, useRef, useState } from 'react';
import { createPortal } from 'react-dom';
import { AlertCircle } from 'lucide-react';

interface StatusDotTooltipProps {
  title: string;
  message: string;
  icon?: React.ComponentType<{ className?: string }>;
  tone?: 'danger' | 'amber';
}

export const StatusDotTooltip: React.FC<StatusDotTooltipProps> = ({
  title,
  message,
  icon: CustomIcon,
  tone = 'danger',
}) => {
  const [hovered, setHovered] = useState(false);
  const [pinned, setPinned] = useState(false);
  const [coords, setCoords] = useState<{ top: number; left: number; placeAbove: boolean } | null>(null);
  const btnRef = useRef<HTMLButtonElement>(null);
  const closeTimerRef = useRef<number | null>(null);

  const open = hovered || pinned;

  const updatePosition = useCallback(() => {
    const btn = btnRef.current;
    if (!btn) return;
    const rect = btn.getBoundingClientRect();
    const popWidth = 260;
    const pad = 12;
    const isRtl = document.documentElement.dir === 'rtl';

    let left = isRtl ? rect.right - popWidth : rect.left;
    if (left < pad) left = pad;
    if (left + popWidth > window.innerWidth - pad) {
      left = Math.max(pad, window.innerWidth - popWidth - pad);
    }

    const spaceBelow = window.innerHeight - rect.bottom;
    const placeAbove = spaceBelow < 120 && rect.top > 120;
    const top = placeAbove ? rect.top - 8 : rect.bottom + 8;
    setCoords({ top, left, placeAbove });
  }, []);

  const handleMouseEnter = useCallback(() => {
    if (closeTimerRef.current !== null) {
      window.clearTimeout(closeTimerRef.current);
      closeTimerRef.current = null;
    }
    updatePosition();
    setHovered(true);
  }, [updatePosition]);

  const handleMouseLeave = useCallback(() => {
    if (closeTimerRef.current !== null) window.clearTimeout(closeTimerRef.current);
    closeTimerRef.current = window.setTimeout(() => {
      setHovered(false);
      closeTimerRef.current = null;
    }, 120);
  }, []);

  useEffect(() => {
    return () => {
      if (closeTimerRef.current !== null) window.clearTimeout(closeTimerRef.current);
    };
  }, []);

  useEffect(() => {
    if (!open) return;
    updatePosition();
    function handleOutside(e: MouseEvent | TouchEvent) {
      const target = e.target as Node;
      if (btnRef.current?.contains(target)) return;
      if ((target as HTMLElement | null)?.closest?.('[data-status-dot-portal]')) return;
      setPinned(false);
      setHovered(false);
    }
    function handleKeyDown(e: KeyboardEvent) {
      if (e.key === 'Escape') {
        setPinned(false);
        setHovered(false);
      }
    }
    window.addEventListener('scroll', updatePosition, true);
    window.addEventListener('resize', updatePosition);
    document.addEventListener('mousedown', handleOutside);
    document.addEventListener('touchstart', handleOutside);
    document.addEventListener('keydown', handleKeyDown);
    return () => {
      window.removeEventListener('scroll', updatePosition, true);
      window.removeEventListener('resize', updatePosition);
      document.removeEventListener('mousedown', handleOutside);
      document.removeEventListener('touchstart', handleOutside);
      document.removeEventListener('keydown', handleKeyDown);
    };
  }, [open, updatePosition]);

  const HeaderIcon = CustomIcon ?? AlertCircle;
  const isAmber = tone === 'amber';

  return (
    <>
      <button
        ref={btnRef}
        type="button"
        aria-label={title}
        onMouseEnter={handleMouseEnter}
        onMouseLeave={handleMouseLeave}
        onClick={(e) => {
          e.stopPropagation();
          updatePosition();
          setPinned((prev) => !prev);
        }}
        className={
          CustomIcon
            ? `inline-flex items-center justify-center p-1.5 rounded-lg border cursor-pointer transition-colors shrink-0 ${
                isAmber
                  ? open
                    ? 'bg-[#FCE6C2] text-[#8D5500] border-[#D08030]/50'
                    : 'bg-[#FFF4E0] text-[#8D5500] border-[#D08030]/30 hover:bg-[#FCE6C2]'
                  : open
                    ? 'bg-[#C62828]/15 text-[#C62828] border-[#C62828]/30'
                    : 'bg-[#FDECEC] text-[#C62828] border-[#C62828]/20 hover:bg-[#C62828]/15'
              }`
            : `inline-flex items-center justify-center p-1 -m-1 rounded-full cursor-pointer transition-colors shrink-0 ${
                open ? 'bg-[#C62828]/15' : 'hover:bg-[#C62828]/10'
              }`
        }
      >
        {CustomIcon ? (
          <CustomIcon className={`w-3.5 h-3.5 block ${isAmber ? 'text-[#C46339]' : 'text-[#C62828]'}`} />
        ) : (
          <span className="relative flex w-2 h-2">
            <span className="animate-ping absolute inline-flex h-full w-full rounded-full bg-[#C62828] opacity-75" />
            <span className="relative inline-flex w-2 h-2 rounded-full bg-[#C62828]" />
          </span>
        )}
      </button>

      {open &&
        coords &&
        createPortal(
          <div
            data-status-dot-portal
            onMouseEnter={handleMouseEnter}
            onMouseLeave={handleMouseLeave}
            onClick={(e) => e.stopPropagation()}
            style={{
              top: coords.top,
              left: coords.left,
              width: 260,
              transform: coords.placeAbove ? 'translateY(-100%)' : undefined,
            }}
            className="fixed z-[70] rounded-xl bg-white border border-[#E6DDD2] shadow-2xl p-3 space-y-1.5 text-start"
          >
            <div className="flex items-center gap-1.5 border-b border-[#E6DDD2] pb-1.5">
              <HeaderIcon className={`w-3.5 h-3.5 shrink-0 ${isAmber ? 'text-[#C46339]' : 'text-[#C62828]'}`} />
              <p className={`text-[11px] font-extrabold ${isAmber ? 'text-[#8D5500]' : 'text-[#C62828]'}`}>{title}</p>
            </div>
            <p className="text-xs font-medium text-[#1A1A1A] leading-relaxed">{message}</p>
          </div>,
          document.body,
        )}
    </>
  );
};
