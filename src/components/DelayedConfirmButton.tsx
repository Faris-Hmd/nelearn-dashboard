import React, { useEffect, useState } from 'react';

interface DelayedConfirmButtonProps {
  delaySeconds?: number;
  busy?: boolean;
  disabled?: boolean;
  onClick: () => void;
  className?: string;
  children: React.ReactNode;
}

export const DelayedConfirmButton: React.FC<DelayedConfirmButtonProps> = ({
  delaySeconds = 3,
  busy = false,
  disabled = false,
  onClick,
  className = '',
  children,
}) => {
  const [remaining, setRemaining] = useState(delaySeconds);

  useEffect(() => {
    setRemaining(delaySeconds);
    if (delaySeconds <= 0) return;
    const timer = window.setInterval(() => {
      setRemaining((prev) => {
        if (prev <= 1) {
          window.clearInterval(timer);
          return 0;
        }
        return prev - 1;
      });
    }, 1000);
    return () => window.clearInterval(timer);
  }, [delaySeconds]);

  const isLocked = remaining > 0;

  return (
    <button
      type="button"
      disabled={busy || disabled || isLocked}
      onClick={onClick}
      className={`${className} disabled:opacity-60 disabled:cursor-not-allowed`}
    >
      {children}
      {isLocked && !busy && <span className="tabular-nums">({remaining})</span>}
    </button>
  );
};
