import React from 'react';
import { useAuth } from '../context/AuthContext';

interface LoadingSpinnerProps {
  size?: 'xs' | 'sm' | 'md' | 'lg';
  label?: string;
  className?: string;
}

const SIZE_CLASSES: Record<NonNullable<LoadingSpinnerProps['size']>, string> = {
  xs: 'w-3.5 h-3.5 border-2',
  sm: 'w-5 h-5 border-2',
  md: 'w-8 h-8 border-[3px]',
  lg: 'w-10 h-10 border-4',
};

export const LoadingSpinner: React.FC<LoadingSpinnerProps> = ({
  size = 'md',
  label,
  className = '',
}) => {
  return (
    <div className={`inline-flex items-center justify-center gap-2.5 ${className}`}>
      <span
        role="status"
        aria-label={label || 'Loading'}
        className={`inline-block rounded-full border-[#E6DDD2] border-t-[#C46339] animate-spin shrink-0 ${SIZE_CLASSES[size]}`}
      />
      {label && <span className="text-xs font-bold text-[#5F5A54]">{label}</span>}
    </div>
  );
};

interface LoadingPanelProps {
  label?: string;
  className?: string;
}

export const LoadingPanel: React.FC<LoadingPanelProps> = ({ label, className = '' }) => {
  const { t } = useAuth();
  return (
    <div
      className={`bg-white rounded-2xl border border-[#E6DDD2] p-10 flex flex-col items-center justify-center gap-3 ${className}`}
    >
      <LoadingSpinner size="md" />
      <p className="text-xs font-bold text-[#5F5A54]">{label ?? t('loadingData')}</p>
    </div>
  );
};

export const LoadingBar: React.FC<{ active: boolean }> = ({ active }) => {
  if (!active) return null;
  return (
    <div
      aria-hidden="true"
      className="fixed top-0 inset-x-0 z-50 h-0.5 bg-[#E6DDD2]/60 overflow-hidden pointer-events-none no-print"
    >
      <div className="h-full w-1/3 bg-gradient-to-r from-[#D08030] via-[#C46339] to-[#D08030] animate-nl-bar" />
    </div>
  );
};
