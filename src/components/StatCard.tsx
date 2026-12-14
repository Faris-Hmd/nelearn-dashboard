import React from 'react';
import { Link } from 'react-router-dom';
import type { LucideIcon } from 'lucide-react';

interface StatCardProps {
  icon: LucideIcon;
  iconClassName?: string;
  label: string;
  value: React.ReactNode;
  hint?: string;
  loading?: boolean;
  active?: boolean;
  className?: string;
  to?: string;
  onClick?: () => void;
}

export const StatCard: React.FC<StatCardProps> = ({
  icon: Icon,
  iconClassName = 'bg-[#FDF3E4] text-[#D08030]',
  label,
  value,
  hint,
  loading = false,
  active = false,
  className = '',
  to,
  onClick,
}) => {
  const interactive = Boolean(to || onClick);
  const baseClass = `bg-white rounded-2xl border p-3 sm:p-3.5 flex items-center gap-3 text-start transition-colors ${
    active
      ? 'border-[#C46339] ring-2 ring-[#C46339]/20'
      : interactive
        ? 'border-[#E6DDD2] hover:border-[#D08030] cursor-pointer'
        : 'border-[#E6DDD2]'
  } ${className}`;

  const inner = (
    <>
      <div className={`w-9 h-9 sm:w-10 sm:h-10 rounded-xl flex items-center justify-center shrink-0 ${iconClassName}`}>
        <Icon className="w-4 h-4 sm:w-5 sm:h-5" />
      </div>
      <div className="min-w-0 flex-1">
        <p className="text-[11px] sm:text-xs font-bold text-[#5F5A54] truncate">{label}</p>
        {loading ? (
          <div className="h-6 w-10 mt-0.5 rounded-md bg-[#E6DDD2]/60 animate-pulse" />
        ) : (
          <p className="text-lg sm:text-xl font-extrabold text-[#1A1A1A] leading-tight mt-0.5">{value}</p>
        )}
        {hint && <p className="text-[10px] font-bold text-[#C46339] mt-0.5 truncate">{hint}</p>}
      </div>
    </>
  );

  if (to) {
    return (
      <Link to={to} className={baseClass}>
        {inner}
      </Link>
    );
  }

  if (onClick) {
    return (
      <button type="button" onClick={onClick} className={baseClass}>
        {inner}
      </button>
    );
  }

  return <div className={baseClass}>{inner}</div>;
};
