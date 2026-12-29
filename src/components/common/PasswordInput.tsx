import React, { useRef, useState } from 'react';
import { Eye, EyeOff } from 'lucide-react';

export interface PasswordInputProps
  extends Omit<React.InputHTMLAttributes<HTMLInputElement>, 'type'> {
  leadingIcon?: React.ReactNode;
  containerClassName?: string;
  toggleTestId?: string;
}

/**
 * Accessible password field with an independent show/hide visibility toggle.
 * Preserves input value and cursor position on toggle and never submits forms.
 */
export const PasswordInput: React.FC<PasswordInputProps> = ({
  leadingIcon,
  className = '',
  containerClassName = '',
  toggleTestId,
  disabled,
  ...rest
}) => {
  const [visible, setVisible] = useState(false);
  const inputRef = useRef<HTMLInputElement | null>(null);

  const handleToggle = () => {
    const el = inputRef.current;
    const selStart = el?.selectionStart ?? null;
    const selEnd = el?.selectionEnd ?? null;
    setVisible((prev) => !prev);
    if (el && selStart !== null && selEnd !== null) {
      requestAnimationFrame(() => {
        try {
          el.focus({ preventScroll: true });
          el.setSelectionRange(selStart, selEnd);
        } catch {
          // Safe ignore for browsers restricting selection ranges on password inputs
        }
      });
    }
  };

  const hasLeading = Boolean(leadingIcon);
  const baseClasses =
    'w-full py-2.5 text-sm rounded-xl border border-[#EAE6F0] bg-white text-[#24212B] placeholder:text-[#8E8699] focus:outline-none focus:border-[#A981FF] focus:ring-2 focus:ring-[#D0BCFC]/60 disabled:opacity-60 disabled:cursor-not-allowed';

  return (
    <div className={`relative flex items-center ${containerClassName}`}>
      {hasLeading && (
        <span
          aria-hidden="true"
          className="pointer-events-none absolute left-3 top-1/2 -translate-y-1/2 text-[#716B7B] flex items-center"
        >
          {leadingIcon}
        </span>
      )}
      <input
        {...rest}
        ref={inputRef}
        type={visible ? 'text' : 'password'}
        disabled={disabled}
        className={`${className || baseClasses} ${hasLeading ? 'pl-9' : ''} pr-11`}
      />
      <button
        type="button"
        data-testid={toggleTestId}
        disabled={disabled}
        aria-label={visible ? 'Hide password' : 'Show password'}
        aria-pressed={visible}
        title={visible ? 'Hide password' : 'Show password'}
        onClick={handleToggle}
        className="absolute right-1.5 top-1/2 -translate-y-1/2 inline-flex items-center justify-center min-w-[34px] min-h-[34px] rounded-lg text-[#716B7B] hover:text-[#24212B] hover:bg-[#FAF8F4] focus:outline-none focus:ring-2 focus:ring-[#A981FF] transition-colors disabled:opacity-50"
      >
        {visible ? (
          <EyeOff className="w-4 h-4" aria-hidden="true" />
        ) : (
          <Eye className="w-4 h-4" aria-hidden="true" />
        )}
      </button>
    </div>
  );
};
