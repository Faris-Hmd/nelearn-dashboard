import React, { useEffect, useRef, useState } from 'react';
import { Info } from 'lucide-react';

interface InfoPopoverProps {
  title: string;
  children: React.ReactNode;
  badgeCount?: number;
}

export const InfoPopover: React.FC<InfoPopoverProps> = ({ title, children, badgeCount }) => {
  const [open, setOpen] = useState(false);
  const rootRef = useRef<HTMLDivElement>(null);

  useEffect(() => {
    if (!open) return;
    function handleOutside(e: MouseEvent | TouchEvent) {
      if (rootRef.current && !rootRef.current.contains(e.target as Node)) {
        setOpen(false);
      }
    }
    document.addEventListener('mousedown', handleOutside);
    document.addEventListener('touchstart', handleOutside);
    return () => {
      document.removeEventListener('mousedown', handleOutside);
      document.removeEventListener('touchstart', handleOutside);
    };
  }, [open]);

  return (
    <div
      ref={rootRef}
      className="relative inline-flex items-center align-middle"
      onMouseEnter={() => setOpen(true)}
      onMouseLeave={() => setOpen(false)}
    >
      <button
        type="button"
        onClick={(e) => {
          e.stopPropagation();
          setOpen((v) => !v);
        }}
        title={title}
        aria-label={title}
        className={`relative p-1.5 rounded-lg flex items-center justify-center transition-colors cursor-pointer ${
          open
            ? 'bg-[#1B1B1B] text-white'
            : 'text-[#5F5A54] hover:bg-[#FAF7F2] hover:text-[#1A1A1A]'
        }`}
      >
        <Info className="w-3.5 h-3.5" />
        {typeof badgeCount === 'number' && badgeCount > 0 && (
          <span className="absolute -top-1.5 -end-1.5 min-w-[16px] h-4 px-1 rounded-full bg-[#C46339] text-white text-[9px] font-extrabold flex items-center justify-center">
            {badgeCount}
          </span>
        )}
      </button>

      {open && (
        <div className="absolute z-40 top-full mt-1.5 end-0 w-64 sm:w-72 rounded-xl bg-white border border-[#E6DDD2] shadow-xl p-3 space-y-2 text-start">
          <p className="text-[11px] font-extrabold text-[#5F5A54] border-b border-[#E6DDD2] pb-1.5">
            {title}
          </p>
          <div>{children}</div>
        </div>
      )}
    </div>
  );
};
