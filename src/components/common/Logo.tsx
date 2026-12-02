import React from 'react';

interface LogoProps {
  size?: 'sm' | 'header' | 'md' | 'lg';
  variant?: 'horizontal' | 'icon';
  theme?: 'light' | 'dark';
  showTagline?: boolean;
  className?: string;
}

export const Logo: React.FC<LogoProps> = ({
  size = 'md',
  variant = 'horizontal',
  theme = 'light',
  showTagline = true,
  className = '',
}) => {
  const horizontalSizeClasses = {
    sm: 'h-5 sm:h-6',
    header: 'h-7 sm:h-8',
    md: 'h-6 sm:h-7',
    lg: 'h-8 sm:h-10',
  };

  const iconSizeClasses = {
    sm: 'h-6 w-6',
    header: 'h-8 w-8',
    md: 'h-7 w-7',
    lg: 'h-10 w-10',
  };

  const src =
    variant === 'icon'
      ? '/assets/urplug-icon.png'
      : theme === 'dark'
      ? '/assets/urplug-logo-dark.png'
      : '/assets/urplug-logo.png';

  return (
    <div className={`flex items-center gap-2.5 ${className}`}>
      <img
        src={src}
        alt="UrPlug — Know Exactly What You’re Buying"
        className={`${variant === 'icon' ? iconSizeClasses[size] : `${horizontalSizeClasses[size]} w-auto`} object-contain select-none`}
        draggable={false}
      />

      {showTagline && (
        <span
          className={`hidden 2xl:inline-flex items-center text-[11px] font-normal tracking-tight border-l pl-2.5 py-0.5 whitespace-nowrap ${
            theme === 'dark'
              ? 'text-[#D0BCFC] border-white/20'
              : 'text-[#716B7B] border-[#EAE6F0]'
          }`}
        >
          Know Exactly What You’re Buying
        </span>
      )}
    </div>
  );
};

export default Logo;
