import React, { useState } from 'react';
import { Check, Copy } from 'lucide-react';

interface CopyBadgeProps {
  value: string;
  className?: string;
}

export const CopyBadge: React.FC<CopyBadgeProps> = ({ value, className = '' }) => {
  const [copied, setCopied] = useState(false);

  function handleCopy(e: React.MouseEvent) {
    e.stopPropagation();
    if (!value) return;
    navigator.clipboard?.writeText(value).then(() => {
      setCopied(true);
      window.setTimeout(() => setCopied(false), 1500);
    }).catch(() => {});
  }

  return (
    <button
      type="button"
      onClick={handleCopy}
      dir="ltr"
      title={value}
      className={`inline-flex items-center gap-1 text-[10px] sm:text-[11px] font-bold px-2 py-0.5 rounded-full border transition-colors cursor-pointer shrink-0 ${
        copied
          ? 'bg-[#E6F7EE] border-[#00A450]/30 text-[#00A450]'
          : 'bg-[#FAF7F2] border-[#E6DDD2] text-[#5F5A54] hover:border-[#D08030] hover:text-[#1A1A1A]'
      } ${className}`}
    >
      <span className="truncate max-w-[160px]">{value}</span>
      {copied ? <Check className="w-3 h-3 shrink-0" /> : <Copy className="w-3 h-3 shrink-0 opacity-60" />}
    </button>
  );
};
