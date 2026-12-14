import React from 'react';

interface NelearnLogoProps {
  size?: 'lg' | 'sm';
  variant?: 'dark' | 'light';
  subtitle?: string;
}

export const NelearnLogo: React.FC<NelearnLogoProps> = ({
  size = 'sm',
  variant = 'dark',
  subtitle,
}) => {
  const isLg = size === 'lg';
  const isLight = variant === 'light';

  return (
    <div className="inline-flex flex-col items-center select-none">
      <div className="flex items-center gap-2.5" dir="ltr">
        <img
          src="/nelearn-book.png"
          alt="Nelearn"
          className={isLg ? 'w-12 h-11 object-contain' : 'w-8 h-7 object-contain'}
        />
        <div className="flex flex-col items-center leading-none">
          <span
            className={`font-extrabold tracking-[0.26em] ${
              isLg ? 'text-[15px]' : 'text-[11px]'
            } ${isLight ? 'text-[#1A1A1A]' : 'text-white'}`}
          >
            NELEARN
          </span>
          <span
            className={`font-bold mt-0.5 ${
              isLg ? 'text-[14px]' : 'text-[11px]'
            } ${isLight ? 'text-[#C46339]' : 'text-[#E59F52]'}`}
          >
            نيـــــلـــــيرن
          </span>
        </div>
      </div>
      {subtitle && (
        <span
          className={`mt-1 text-xs font-semibold ${
            isLight ? 'text-[#5F5A54]' : 'text-white/75'
          }`}
        >
          {subtitle}
        </span>
      )}
    </div>
  );
};
