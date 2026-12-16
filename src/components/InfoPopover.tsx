import React, { useCallback, useEffect, useRef, useState } from 'react';
import { createPortal } from 'react-dom';
import { Info } from 'lucide-react';

interface InfoPopoverProps {
  title: string;
  children: React.ReactNode;
  badgeCount?: number;
  warning?: boolean;
}

export const InfoPopover: React.FC<InfoPopoverProps> = ({ title, children, badgeCount, warning = false }) => {
  const [open, setOpen] = useState(false);
  const [coords, setCoords] = useState<{ top: number; left: number } | null>(null);
  const rootRef = useRef<HTMLDivElement>(null);
  const btnRef = useRef<HTMLButtonElement>(null);
  const closeTimerRef = useRef<number | null>(null);

  const updatePosition = useCallback(() => {
    const btn = btnRef.current;
    if (!btn) return;
    const rect = btn.getBoundingClientRect();
    const popWidth = 280;
    const pad = 12;
    const isRtl = document.documentElement.dir === 'rtl';

    let left = isRtl ? rect.left : rect.right - popWidth;
    if (left < pad) left = pad;
    if (left + popWidth > window.innerWidth - pad) {
      left = Math.max(pad, window.innerWidth - popWidth - pad);
    }

    const top = Math.min(rect.bottom + 6, window.innerHeight - 180);
    setCoords({ top: Math.max(pad, top), left });
  }, []);

  const openPopover = useCallback(() => {
    if (closeTimerRef.current !== null) {
      window.clearTimeout(closeTimerRef.current);
      closeTimerRef.current = null;
    }
    updatePosition();
    setOpen(true);
  }, [updatePosition]);

  const scheduleClose = useCallback(() => {
    if (closeTimerRef.current !== null) window.clearTimeout(closeTimerRef.current);
    closeTimerRef.current = window.setTimeout(() => {
      setOpen(false);
      closeTimerRef.current = null;
    }, 120);
  }, []);

  useEffect(() => {
    if (!open) return;
    updatePosition();
    function handleOutside(e: MouseEvent | TouchEvent) {
      const target = e.target as Node;
      if (rootRef.current?.contains(target)) return;
      if ((target as HTMLElement | null)?.closest?.('[data-info-popover-portal]')) return;
      setOpen(false);
    }
    window.addEventListener('scroll', updatePosition, true);
    window.addEventListener('resize', updatePosition);
    document.addEventListener('mousedown', handleOutside);
    document.addEventListener('touchstart', handleOutside);
    return () => {
      window.removeEventListener('scroll', updatePosition, true);
      window.removeEventListener('resize', updatePosition);
      document.removeEventListener('mousedown', handleOutside);
      document.removeEventListener('touchstart', handleOutside);
    };
  }, [open, updatePosition]);

  return (
    <div
      ref={rootRef}
      className="relative inline-flex items-center align-middle"
      onMouseEnter={openPopover}
      onMouseLeave={scheduleClose}
    >
      <button
        ref={btnRef}
        type="button"
        onClick={(e) => {
          e.stopPropagation();
          if (open) setOpen(false);
          else openPopover();
        }}
        aria-label={title}
        className={`relative p-1.5 rounded-lg flex items-center justify-center transition-colors cursor-pointer ${
          open
            ? 'bg-[#1B1B1B] text-white'
            : 'text-[#5F5A54] hover:bg-[#FAF7F2] hover:text-[#1A1A1A]'
        }`}
      >
        <Info className="w-3.5 h-3.5" />
        {typeof badgeCount === 'number' && badgeCount > 0 ? (
          <span className="absolute -top-1.5 -end-1.5 min-w-[16px] h-4 px-1 rounded-full bg-[#C46339] text-white text-[9px] font-extrabold flex items-center justify-center">
            {badgeCount}
          </span>
        ) : (
          warning && (
            <span className="absolute -top-0.5 -end-0.5 w-2 h-2 rounded-full bg-[#C62828] ring-2 ring-white" />
          )
        )}
      </button>

      {open &&
        coords &&
        createPortal(
          <div
            data-info-popover-portal
            onMouseEnter={openPopover}
            onMouseLeave={scheduleClose}
            onClick={(e) => e.stopPropagation()}
            style={{ top: coords.top, left: coords.left, width: 280 }}
            className="fixed z-[70] rounded-xl bg-white border border-[#E6DDD2] shadow-2xl p-3 space-y-2 text-start"
          >
            <p className="text-[11px] font-extrabold text-[#5F5A54] border-b border-[#E6DDD2] pb-1.5">
              {title}
            </p>
            <div>{children}</div>
          </div>,
          document.body,
        )}
    </div>
  );
};
