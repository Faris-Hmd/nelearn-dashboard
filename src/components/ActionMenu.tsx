import React, { useEffect, useRef, useState } from 'react';
import { MoreVertical, type LucideIcon } from 'lucide-react';

export interface ActionMenuItem {
  label: string;
  icon: LucideIcon;
  iconClassName?: string;
  labelClassName?: string;
  disabled?: boolean;
  onClick: () => void;
}

interface ActionMenuProps {
  items: ActionMenuItem[];
  ariaLabel?: string;
}

export const ActionMenu: React.FC<ActionMenuProps> = ({ items, ariaLabel = 'Actions' }) => {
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
    <div ref={rootRef} className="relative inline-flex items-center align-middle" onClick={(e) => e.stopPropagation()}>
      <button
        type="button"
        onClick={() => setOpen((v) => !v)}
        aria-label={ariaLabel}
        className={`p-1.5 rounded-lg flex items-center justify-center transition-colors cursor-pointer ${
          open
            ? 'bg-[#1B1B1B] text-white'
            : 'text-[#5F5A54] hover:bg-[#FAF7F2] hover:text-[#1A1A1A]'
        }`}
      >
        <MoreVertical className="w-4 h-4" />
      </button>

      {open && (
        <div className="absolute z-40 top-full mt-1.5 end-0 w-48 rounded-xl bg-white border border-[#E6DDD2] shadow-xl py-1.5 text-start">
          {items.map((item) => {
            const Icon = item.icon;
            return (
              <button
                key={item.label}
                type="button"
                disabled={item.disabled}
                onClick={() => {
                  setOpen(false);
                  item.onClick();
                }}
                className={`w-full px-3.5 py-2 text-xs font-bold hover:bg-[#FAF7F2] flex items-center gap-2 cursor-pointer disabled:opacity-50 ${
                  item.labelClassName ?? 'text-[#1A1A1A]'
                }`}
              >
                <Icon className={`w-3.5 h-3.5 shrink-0 ${item.iconClassName ?? 'text-[#5F5A54]'}`} />
                <span>{item.label}</span>
              </button>
            );
          })}
        </div>
      )}
    </div>
  );
};
