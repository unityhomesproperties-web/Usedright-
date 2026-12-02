import React, { useId } from 'react';

interface IconProps {
  className?: string;
}

/**
 * Tactile 3D-styled vector artwork strictly aligned to the URPLUG brand palette:
 * #A981FF, #B796FE, #D0BCFC, #24212B, #FAF8F4, #FFFFFF
 */

export const CustomerAccount3DIcon: React.FC<IconProps> = ({ className = 'w-9 h-9' }) => {
  const uid = useId().replace(/:/g, '');
  return (
    <svg viewBox="0 0 48 48" fill="none" className={className} aria-hidden="true">
      <defs>
        <linearGradient id={`${uid}-bg`} x1="6" y1="4" x2="42" y2="44" gradientUnits="userSpaceOnUse">
          <stop offset="0%" stopColor="#FFFFFF" />
          <stop offset="55%" stopColor="#FAF8F4" />
          <stop offset="100%" stopColor="#D0BCFC" />
        </linearGradient>
        <linearGradient id={`${uid}-fig`} x1="14" y1="10" x2="34" y2="39" gradientUnits="userSpaceOnUse">
          <stop offset="0%" stopColor="#D0BCFC" />
          <stop offset="50%" stopColor="#A981FF" />
          <stop offset="100%" stopColor="#24212B" />
        </linearGradient>
        <linearGradient id={`${uid}-hi`} x1="16" y1="11" x2="30" y2="28" gradientUnits="userSpaceOnUse">
          <stop offset="0%" stopColor="#FFFFFF" stopOpacity="0.9" />
          <stop offset="100%" stopColor="#D0BCFC" stopOpacity="0.2" />
        </linearGradient>
      </defs>
      <rect x="4" y="6" width="40" height="40" rx="13" fill="#24212B" fillOpacity="0.1" />
      <rect x="4" y="4" width="40" height="40" rx="13" fill={`url(#${uid}-bg)`} stroke="#D0BCFC" strokeWidth="1.2" />
      <circle cx="24" cy="18.5" r="6.5" fill={`url(#${uid}-fig)`} />
      <circle cx="22.3" cy="16.8" r="2.2" fill={`url(#${uid}-hi)`} />
      <path
        d="M12.5 36.2C12.5 30.8 17.6 27 24 27C30.4 27 35.5 30.8 35.5 36.2C35.5 37.2 34.7 38 33.7 38H14.3C13.3 38 12.5 37.2 12.5 36.2Z"
        fill={`url(#${uid}-fig)`}
      />
      <path
        d="M16 32.5C18 29.8 21 28.6 24 28.6C27 28.6 30 29.8 32 32.5"
        stroke="#FFFFFF"
        strokeOpacity="0.55"
        strokeWidth="1.4"
        strokeLinecap="round"
      />
    </svg>
  );
};

export const VendorRegister3DIcon: React.FC<IconProps> = ({ className = 'w-9 h-9' }) => {
  const uid = useId().replace(/:/g, '');
  return (
    <svg viewBox="0 0 48 48" fill="none" className={className} aria-hidden="true">
      <defs>
        <linearGradient id={`${uid}-bg`} x1="6" y1="4" x2="42" y2="44" gradientUnits="userSpaceOnUse">
          <stop offset="0%" stopColor="#FFFFFF" />
          <stop offset="55%" stopColor="#FAF8F4" />
          <stop offset="100%" stopColor="#D0BCFC" />
        </linearGradient>
        <linearGradient id={`${uid}-roof`} x1="10" y1="12" x2="38" y2="23" gradientUnits="userSpaceOnUse">
          <stop offset="0%" stopColor="#B796FE" />
          <stop offset="100%" stopColor="#24212B" />
        </linearGradient>
        <linearGradient id={`${uid}-body`} x1="12" y1="21" x2="36" y2="38" gradientUnits="userSpaceOnUse">
          <stop offset="0%" stopColor="#FFFFFF" />
          <stop offset="100%" stopColor="#D0BCFC" />
        </linearGradient>
      </defs>
      <rect x="4" y="6" width="40" height="40" rx="13" fill="#24212B" fillOpacity="0.1" />
      <rect x="4" y="4" width="40" height="40" rx="13" fill={`url(#${uid}-bg)`} stroke="#D0BCFC" strokeWidth="1.2" />
      <rect x="12.5" y="21" width="23" height="15.5" rx="3.5" fill={`url(#${uid}-body)`} stroke="#A981FF" strokeWidth="1.2" />
      <rect x="19.5" y="26.5" width="9" height="10" rx="2" fill="#24212B" />
      <rect x="21" y="28" width="6" height="4.5" rx="1" fill="#D0BCFC" />
      <path
        d="M10.5 19.5L13.6 12.6C14 11.7 14.9 11.2 15.8 11.2H32.2C33.1 11.2 34 11.7 34.4 12.6L37.5 19.5C37.9 20.6 37.1 21.8 35.9 21.8H12.1C10.9 21.8 10.1 20.6 10.5 19.5Z"
        fill={`url(#${uid}-roof)`}
      />
      <path d="M16.5 11.5L15.2 21.5M24 11.5V21.5M31.5 11.5L32.8 21.5" stroke="#FFFFFF" strokeOpacity="0.45" strokeWidth="1.3" />
    </svg>
  );
};

export const VendorStore3DIcon: React.FC<IconProps> = ({ className = 'w-6 h-6' }) => (
  <VendorRegister3DIcon className={className} />
);

export const DeliveryTruck3DIcon: React.FC<IconProps> = ({ className = 'w-8 h-8' }) => {
  const uid = useId().replace(/:/g, '');
  return (
    <svg viewBox="0 0 48 48" fill="none" className={className} aria-hidden="true">
      <defs>
        <linearGradient id={`${uid}-bg`} x1="4" y1="4" x2="44" y2="44" gradientUnits="userSpaceOnUse">
          <stop offset="0%" stopColor="#FFFFFF" />
          <stop offset="100%" stopColor="#D0BCFC" stopOpacity="0.55" />
        </linearGradient>
        <linearGradient id={`${uid}-box`} x1="9" y1="14" x2="31" y2="33" gradientUnits="userSpaceOnUse">
          <stop offset="0%" stopColor="#D0BCFC" />
          <stop offset="65%" stopColor="#A981FF" />
          <stop offset="100%" stopColor="#B796FE" />
        </linearGradient>
      </defs>
      <rect x="4" y="6" width="40" height="40" rx="12" fill="#24212B" fillOpacity="0.08" />
      <rect x="4" y="4" width="40" height="40" rx="12" fill={`url(#${uid}-bg)`} stroke="#D0BCFC" strokeWidth="1.2" />
      <rect x="10" y="15" width="19" height="15" rx="3.5" fill={`url(#${uid}-box)`} />
      <path d="M13 18.5H24" stroke="#FFFFFF" strokeOpacity="0.7" strokeWidth="1.6" strokeLinecap="round" />
      <path
        d="M29 19H34.2C35.1 19 35.9 19.5 36.3 20.3L38.2 24.4C38.4 24.9 38.5 25.4 38.5 25.9V29.5C38.5 30.3 37.8 31 37 31H29V19Z"
        fill="#24212B"
      />
      <path d="M31 21H34.4L35.8 24.2H31V21Z" fill="#D0BCFC" />
      <circle cx="16.5" cy="32" r="3.4" fill="#24212B" stroke="#FFFFFF" strokeWidth="1.4" />
      <circle cx="33.5" cy="32" r="3.4" fill="#24212B" stroke="#FFFFFF" strokeWidth="1.4" />
    </svg>
  );
};

export const InStorePickup3DIcon: React.FC<IconProps> = ({ className = 'w-8 h-8' }) => {
  const uid = useId().replace(/:/g, '');
  return (
    <svg viewBox="0 0 48 48" fill="none" className={className} aria-hidden="true">
      <defs>
        <linearGradient id={`${uid}-bg`} x1="4" y1="4" x2="44" y2="44" gradientUnits="userSpaceOnUse">
          <stop offset="0%" stopColor="#FFFFFF" />
          <stop offset="100%" stopColor="#D0BCFC" stopOpacity="0.55" />
        </linearGradient>
        <linearGradient id={`${uid}-pin`} x1="15" y1="10" x2="33" y2="36" gradientUnits="userSpaceOnUse">
          <stop offset="0%" stopColor="#D0BCFC" />
          <stop offset="55%" stopColor="#A981FF" />
          <stop offset="100%" stopColor="#24212B" />
        </linearGradient>
      </defs>
      <rect x="4" y="6" width="40" height="40" rx="12" fill="#24212B" fillOpacity="0.08" />
      <rect x="4" y="4" width="40" height="40" rx="12" fill={`url(#${uid}-bg)`} stroke="#D0BCFC" strokeWidth="1.2" />
      <ellipse cx="24" cy="36.5" rx="8.5" ry="2.5" fill="#24212B" fillOpacity="0.18" />
      <path
        d="M24 10.5C18.2 10.5 13.5 15.1 13.5 20.9C13.5 27.9 21.8 34.4 23.4 35.6C23.8 35.9 24.2 35.9 24.6 35.6C26.2 34.4 34.5 27.9 34.5 20.9C34.5 15.1 29.8 10.5 24 10.5Z"
        fill={`url(#${uid}-pin)`}
      />
      <circle cx="24" cy="20.5" r="4.5" fill="#FFFFFF" />
      <circle cx="24" cy="20.5" r="2.1" fill="#A981FF" />
    </svg>
  );
};

export const DeliverToMe3DIcon: React.FC<IconProps> = ({ className = 'w-8 h-8' }) => {
  const uid = useId().replace(/:/g, '');
  return (
    <svg viewBox="0 0 48 48" fill="none" className={className} aria-hidden="true">
      <defs>
        <linearGradient id={`${uid}-bg`} x1="4" y1="4" x2="44" y2="44" gradientUnits="userSpaceOnUse">
          <stop offset="0%" stopColor="#FFFFFF" />
          <stop offset="100%" stopColor="#D0BCFC" stopOpacity="0.55" />
        </linearGradient>
        <linearGradient id={`${uid}-seal`} x1="12" y1="12" x2="36" y2="36" gradientUnits="userSpaceOnUse">
          <stop offset="0%" stopColor="#B796FE" />
          <stop offset="65%" stopColor="#A981FF" />
          <stop offset="100%" stopColor="#24212B" />
        </linearGradient>
      </defs>
      <rect x="4" y="6" width="40" height="40" rx="12" fill="#24212B" fillOpacity="0.08" />
      <rect x="4" y="4" width="40" height="40" rx="12" fill={`url(#${uid}-bg)`} stroke="#D0BCFC" strokeWidth="1.2" />
      <circle cx="24" cy="25" r="11.5" fill="#24212B" fillOpacity="0.14" />
      <circle cx="24" cy="23.5" r="11.5" fill={`url(#${uid}-seal)`} />
      <circle cx="20.5" cy="19.5" r="4" fill="#FFFFFF" fillOpacity="0.22" />
      <path
        d="M19 23.8L22.4 27.2L29.5 20.1"
        stroke="#FFFFFF"
        strokeWidth="2.6"
        strokeLinecap="round"
        strokeLinejoin="round"
      />
    </svg>
  );
};

export const GiftBox3DIcon: React.FC<IconProps> = ({ className = 'w-8 h-8' }) => {
  const uid = useId().replace(/:/g, '');
  return (
    <svg viewBox="0 0 48 48" fill="none" className={className} aria-hidden="true">
      <defs>
        <linearGradient id={`${uid}-bg`} x1="4" y1="4" x2="44" y2="44" gradientUnits="userSpaceOnUse">
          <stop offset="0%" stopColor="#FFFFFF" />
          <stop offset="100%" stopColor="#D0BCFC" stopOpacity="0.55" />
        </linearGradient>
        <linearGradient id={`${uid}-box`} x1="12" y1="21" x2="36" y2="38" gradientUnits="userSpaceOnUse">
          <stop offset="0%" stopColor="#B796FE" />
          <stop offset="100%" stopColor="#A981FF" />
        </linearGradient>
      </defs>
      <rect x="4" y="6" width="40" height="40" rx="12" fill="#24212B" fillOpacity="0.08" />
      <rect x="4" y="4" width="40" height="40" rx="12" fill={`url(#${uid}-bg)`} stroke="#D0BCFC" strokeWidth="1.2" />
      <rect x="13" y="21" width="22" height="15" rx="3" fill={`url(#${uid}-box)`} />
      <rect x="11" y="17" width="26" height="5.5" rx="2.2" fill="#24212B" />
      <rect x="22" y="17" width="4" height="19" fill="#FFFFFF" fillOpacity="0.92" />
      <path
        d="M24 17C20.5 17 17.5 15.3 17.5 13C17.5 11.4 19 10.5 20.5 11.3C22.2 12.2 23.4 14.5 24 17ZM24 17C27.5 17 30.5 15.3 30.5 13C30.5 11.4 29 10.5 27.5 11.3C25.8 12.2 24.6 14.5 24 17Z"
        fill="#A981FF"
        stroke="#24212B"
        strokeWidth="1.2"
      />
    </svg>
  );
};

export const PromoTag3DIcon: React.FC<IconProps> = ({ className = 'w-7 h-7' }) => {
  const uid = useId().replace(/:/g, '');
  return (
    <svg viewBox="0 0 48 48" fill="none" className={className} aria-hidden="true">
      <defs>
        <linearGradient id={`${uid}-bg`} x1="4" y1="4" x2="44" y2="44" gradientUnits="userSpaceOnUse">
          <stop offset="0%" stopColor="#FFFFFF" />
          <stop offset="100%" stopColor="#D0BCFC" stopOpacity="0.6" />
        </linearGradient>
        <linearGradient id={`${uid}-tag`} x1="12" y1="12" x2="36" y2="36" gradientUnits="userSpaceOnUse">
          <stop offset="0%" stopColor="#D0BCFC" />
          <stop offset="55%" stopColor="#A981FF" />
          <stop offset="100%" stopColor="#24212B" />
        </linearGradient>
      </defs>
      <rect x="4" y="5" width="40" height="40" rx="12" fill="#24212B" fillOpacity="0.08" />
      <rect x="4" y="4" width="40" height="40" rx="12" fill={`url(#${uid}-bg)`} stroke="#D0BCFC" strokeWidth="1.2" />
      <path
        d="M14.5 13H23.2C24.2 13 25.2 13.4 25.9 14.1L35.4 23.6C36.6 24.8 36.6 26.8 35.4 28L28 35.4C26.8 36.6 24.8 36.6 23.6 35.4L14.1 25.9C13.4 25.2 13 24.2 13 23.2V14.5C13 13.7 13.7 13 14.5 13Z"
        fill={`url(#${uid}-tag)`}
      />
      <circle cx="18.8" cy="18.8" r="2.2" fill="#FFFFFF" />
      <path d="M22.5 27.5L27.5 22.5" stroke="#FFFFFF" strokeOpacity="0.7" strokeWidth="1.8" strokeLinecap="round" />
    </svg>
  );
};

export const PaymentCard3DIcon: React.FC<IconProps> = ({ className = 'w-7 h-7' }) => {
  const uid = useId().replace(/:/g, '');
  return (
    <svg viewBox="0 0 48 48" fill="none" className={className} aria-hidden="true">
      <defs>
        <linearGradient id={`${uid}-bg`} x1="4" y1="4" x2="44" y2="44" gradientUnits="userSpaceOnUse">
          <stop offset="0%" stopColor="#FFFFFF" />
          <stop offset="100%" stopColor="#D0BCFC" stopOpacity="0.6" />
        </linearGradient>
        <linearGradient id={`${uid}-card`} x1="10" y1="14" x2="38" y2="35" gradientUnits="userSpaceOnUse">
          <stop offset="0%" stopColor="#24212B" />
          <stop offset="65%" stopColor="#A981FF" />
          <stop offset="100%" stopColor="#D0BCFC" />
        </linearGradient>
      </defs>
      <rect x="4" y="5" width="40" height="40" rx="12" fill="#24212B" fillOpacity="0.08" />
      <rect x="4" y="4" width="40" height="40" rx="12" fill={`url(#${uid}-bg)`} stroke="#D0BCFC" strokeWidth="1.2" />
      <rect x="10" y="15" width="28" height="19" rx="4" fill={`url(#${uid}-card)`} />
      <rect x="10" y="19.5" width="28" height="3.8" fill="#FFFFFF" fillOpacity="0.24" />
      <rect x="14" y="26.5" width="7" height="4.5" rx="1.2" fill="#FAF8F4" />
      <rect x="24" y="28" width="10" height="2" rx="1" fill="#FFFFFF" fillOpacity="0.85" />
    </svg>
  );
};

export const ProtectionShield3DIcon: React.FC<IconProps> = ({ className = 'w-7 h-7' }) => {
  const uid = useId().replace(/:/g, '');
  return (
    <svg viewBox="0 0 48 48" fill="none" className={className} aria-hidden="true">
      <defs>
        <linearGradient id={`${uid}-bg`} x1="4" y1="4" x2="44" y2="44" gradientUnits="userSpaceOnUse">
          <stop offset="0%" stopColor="#FFFFFF" />
          <stop offset="100%" stopColor="#D0BCFC" stopOpacity="0.6" />
        </linearGradient>
        <linearGradient id={`${uid}-sh`} x1="13" y1="10" x2="35" y2="38" gradientUnits="userSpaceOnUse">
          <stop offset="0%" stopColor="#D0BCFC" />
          <stop offset="50%" stopColor="#A981FF" />
          <stop offset="100%" stopColor="#24212B" />
        </linearGradient>
      </defs>
      <rect x="4" y="5" width="40" height="40" rx="12" fill="#24212B" fillOpacity="0.08" />
      <rect x="4" y="4" width="40" height="40" rx="12" fill={`url(#${uid}-bg)`} stroke="#D0BCFC" strokeWidth="1.2" />
      <path
        d="M24 10.5L35 14.7V23.2C35 29.8 30.3 34.9 24 37.2C17.7 34.9 13 29.8 13 23.2V14.7L24 10.5Z"
        fill={`url(#${uid}-sh)`}
      />
      <path
        d="M24 12.2V35.4C18.9 33.4 14.8 28.9 14.8 23.2V15.9L24 12.2Z"
        fill="#FFFFFF"
        fillOpacity="0.16"
      />
      <path
        d="M19.5 23.8L22.6 26.9L28.8 20.7"
        stroke="#FFFFFF"
        strokeWidth="2.4"
        strokeLinecap="round"
        strokeLinejoin="round"
      />
    </svg>
  );
};

export const EligibleReturns3DIcon: React.FC<IconProps> = ({ className = 'w-6 h-6' }) => {
  const uid = useId().replace(/:/g, '');
  return (
    <svg viewBox="0 0 48 48" fill="none" className={className} aria-hidden="true">
      <defs>
        <linearGradient id={`${uid}-bg`} x1="4" y1="4" x2="44" y2="44" gradientUnits="userSpaceOnUse">
          <stop offset="0%" stopColor="#FFFFFF" />
          <stop offset="100%" stopColor="#D0BCFC" stopOpacity="0.65" />
        </linearGradient>
        <linearGradient id={`${uid}-ring`} x1="12" y1="12" x2="36" y2="36" gradientUnits="userSpaceOnUse">
          <stop offset="0%" stopColor="#A981FF" />
          <stop offset="100%" stopColor="#24212B" />
        </linearGradient>
      </defs>
      <rect x="4" y="5" width="40" height="40" rx="12" fill="#24212B" fillOpacity="0.08" />
      <rect x="4" y="4" width="40" height="40" rx="12" fill={`url(#${uid}-bg)`} stroke="#D0BCFC" strokeWidth="1.2" />
      <path
        d="M15 21.5C16.3 16.9 20.5 13.8 25.3 14.1C30.4 14.4 34.4 18.7 34.4 23.9C34.4 29.2 30.1 33.5 24.8 33.5C21.1 33.5 17.8 31.4 16.2 28.2"
        stroke={`url(#${uid}-ring)`}
        strokeWidth="3.2"
        strokeLinecap="round"
      />
      <path
        d="M13 15.8L14.2 22.2L20.6 20.8"
        stroke="#24212B"
        strokeWidth="2.8"
        strokeLinecap="round"
        strokeLinejoin="round"
      />
      <rect x="20.5" y="20" width="8.5" height="7.5" rx="2" fill="#A981FF" />
      <path d="M23 23.7H26.5" stroke="#FFFFFF" strokeWidth="1.5" strokeLinecap="round" />
    </svg>
  );
};

export const InspectionClock3DIcon: React.FC<IconProps> = ({ className = 'w-6 h-6' }) => {
  const uid = useId().replace(/:/g, '');
  return (
    <svg viewBox="0 0 48 48" fill="none" className={className} aria-hidden="true">
      <defs>
        <linearGradient id={`${uid}-bg`} x1="4" y1="4" x2="44" y2="44" gradientUnits="userSpaceOnUse">
          <stop offset="0%" stopColor="#FFFFFF" />
          <stop offset="100%" stopColor="#D0BCFC" stopOpacity="0.65" />
        </linearGradient>
        <linearGradient id={`${uid}-dial`} x1="12" y1="12" x2="36" y2="36" gradientUnits="userSpaceOnUse">
          <stop offset="0%" stopColor="#D0BCFC" />
          <stop offset="55%" stopColor="#A981FF" />
          <stop offset="100%" stopColor="#24212B" />
        </linearGradient>
      </defs>
      <rect x="4" y="5" width="40" height="40" rx="12" fill="#24212B" fillOpacity="0.08" />
      <rect x="4" y="4" width="40" height="40" rx="12" fill={`url(#${uid}-bg)`} stroke="#D0BCFC" strokeWidth="1.2" />
      <circle cx="24" cy="24.5" r="11.5" fill={`url(#${uid}-dial)`} />
      <circle cx="24" cy="24" r="8.2" fill="#FFFFFF" />
      <path
        d="M24 18.8V24.2L27.8 26.4"
        stroke="#24212B"
        strokeWidth="2.3"
        strokeLinecap="round"
        strokeLinejoin="round"
      />
      <circle cx="24" cy="24" r="1.5" fill="#A981FF" />
    </svg>
  );
};

export const VerifiedVendor3DIcon: React.FC<IconProps> = ({ className = 'w-10 h-10' }) => (
  <DeliverToMe3DIcon className={className} />
);

export const TransparentDetails3DIcon: React.FC<IconProps> = ({ className = 'w-10 h-10' }) => {
  const uid = useId().replace(/:/g, '');
  return (
    <svg viewBox="0 0 48 48" fill="none" className={className} aria-hidden="true">
      <defs>
        <linearGradient id={`${uid}-bg`} x1="4" y1="4" x2="44" y2="44" gradientUnits="userSpaceOnUse">
          <stop offset="0%" stopColor="#FFFFFF" />
          <stop offset="100%" stopColor="#D0BCFC" stopOpacity="0.6" />
        </linearGradient>
        <linearGradient id={`${uid}-doc`} x1="13" y1="11" x2="34" y2="37" gradientUnits="userSpaceOnUse">
          <stop offset="0%" stopColor="#FFFFFF" />
          <stop offset="100%" stopColor="#D0BCFC" />
        </linearGradient>
      </defs>
      <rect x="4" y="5" width="40" height="40" rx="12" fill="#24212B" fillOpacity="0.08" />
      <rect x="4" y="4" width="40" height="40" rx="12" fill={`url(#${uid}-bg)`} stroke="#D0BCFC" strokeWidth="1.2" />
      <rect x="14" y="11" width="20" height="26" rx="4" fill={`url(#${uid}-doc)`} stroke="#A981FF" strokeWidth="1.3" />
      <path d="M18.5 18H29.5M18.5 23H26.5" stroke="#24212B" strokeWidth="2" strokeLinecap="round" />
      <circle cx="28.5" cy="29.5" r="5.5" fill="#A981FF" stroke="#FFFFFF" strokeWidth="1.5" />
      <path d="M26.5 29.5L28 31L30.8 28.2" stroke="#FFFFFF" strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round" />
    </svg>
  );
};

export const StarterPack3DIcon: React.FC<IconProps> = ({ className = 'w-6 h-6' }) => {
  const uid = useId().replace(/:/g, '');
  return (
    <svg viewBox="0 0 48 48" fill="none" className={className} aria-hidden="true">
      <defs>
        <linearGradient id={`${uid}-bg`} x1="4" y1="4" x2="44" y2="44" gradientUnits="userSpaceOnUse">
          <stop offset="0%" stopColor="#FFFFFF" />
          <stop offset="100%" stopColor="#D0BCFC" stopOpacity="0.6" />
        </linearGradient>
        <linearGradient id={`${uid}-top`} x1="12" y1="11" x2="36" y2="23" gradientUnits="userSpaceOnUse">
          <stop offset="0%" stopColor="#D0BCFC" />
          <stop offset="100%" stopColor="#A981FF" />
        </linearGradient>
        <linearGradient id={`${uid}-side`} x1="12" y1="20" x2="26" y2="38" gradientUnits="userSpaceOnUse">
          <stop offset="0%" stopColor="#B796FE" />
          <stop offset="100%" stopColor="#24212B" />
        </linearGradient>
      </defs>
      <rect x="4" y="5" width="40" height="40" rx="12" fill="#24212B" fillOpacity="0.08" />
      <rect x="4" y="4" width="40" height="40" rx="12" fill={`url(#${uid}-bg)`} stroke="#D0BCFC" strokeWidth="1.2" />
      <path d="M24 11L36.5 17.5L24 24L11.5 17.5L24 11Z" fill={`url(#${uid}-top)`} />
      <path d="M11.5 17.5L24 24V37L11.5 30.5V17.5Z" fill={`url(#${uid}-side)`} />
      <path d="M36.5 17.5L24 24V37L36.5 30.5V17.5Z" fill="#24212B" />
      <path d="M18 14.3L30.2 20.8" stroke="#FFFFFF" strokeWidth="1.8" strokeLinecap="round" strokeOpacity="0.85" />
    </svg>
  );
};

export const ProtectedBag3DIcon: React.FC<IconProps> = ({ className = 'w-6 h-6' }) => {
  const uid = useId().replace(/:/g, '');
  return (
    <svg viewBox="0 0 48 48" fill="none" className={className} aria-hidden="true">
      <defs>
        <linearGradient id={`${uid}-bg`} x1="4" y1="4" x2="44" y2="44" gradientUnits="userSpaceOnUse">
          <stop offset="0%" stopColor="#FFFFFF" />
          <stop offset="100%" stopColor="#D0BCFC" stopOpacity="0.6" />
        </linearGradient>
        <linearGradient id={`${uid}-bag`} x1="12" y1="16" x2="36" y2="38" gradientUnits="userSpaceOnUse">
          <stop offset="0%" stopColor="#D0BCFC" />
          <stop offset="55%" stopColor="#A981FF" />
          <stop offset="100%" stopColor="#24212B" />
        </linearGradient>
      </defs>
      <rect x="4" y="5" width="40" height="40" rx="12" fill="#24212B" fillOpacity="0.08" />
      <rect x="4" y="4" width="40" height="40" rx="12" fill={`url(#${uid}-bg)`} stroke="#D0BCFC" strokeWidth="1.2" />
      <path d="M18 18V15C18 11.7 20.7 9 24 9C27.3 9 30 11.7 30 15V18" stroke="#24212B" strokeWidth="2.4" strokeLinecap="round" />
      <rect x="12" y="17.5" width="24" height="20" rx="5" fill={`url(#${uid}-bag)`} />
      <path d="M19.5 27.5L22.6 30.6L29 24.2" stroke="#FFFFFF" strokeWidth="2.3" strokeLinecap="round" strokeLinejoin="round" />
    </svg>
  );
};

export const AnnouncementMegaphone3DIcon: React.FC<IconProps> = ({ className = 'w-6 h-6' }) => {
  const uid = useId().replace(/:/g, '');
  return (
    <svg viewBox="0 0 48 48" fill="none" className={className} aria-hidden="true">
      <defs>
        <linearGradient id={`${uid}-bg`} x1="4" y1="4" x2="44" y2="44" gradientUnits="userSpaceOnUse">
          <stop offset="0%" stopColor="#FFFFFF" />
          <stop offset="100%" stopColor="#D0BCFC" stopOpacity="0.6" />
        </linearGradient>
        <linearGradient id={`${uid}-horn`} x1="11" y1="14" x2="35" y2="33" gradientUnits="userSpaceOnUse">
          <stop offset="0%" stopColor="#D0BCFC" />
          <stop offset="55%" stopColor="#A981FF" />
          <stop offset="100%" stopColor="#24212B" />
        </linearGradient>
      </defs>
      <rect x="4" y="5" width="40" height="40" rx="12" fill="#24212B" fillOpacity="0.08" />
      <rect x="4" y="4" width="40" height="40" rx="12" fill={`url(#${uid}-bg)`} stroke="#D0BCFC" strokeWidth="1.2" />
      <path d="M14.5 29.5L17.5 36.5C18 37.6 19.3 38.1 20.4 37.6C21.5 37.1 22 35.8 21.5 34.7L19 29H14.5Z" fill="#24212B" />
      <path d="M11 22C11 20.1 12.6 18.5 14.5 18.5H19L33.2 12.2C34.5 11.6 36 12.6 36 14V32C36 33.4 34.5 34.4 33.2 33.8L19 27.5H14.5C12.6 27.5 11 25.9 11 24V22Z" fill={`url(#${uid}-horn)`} />
      <path d="M38.5 18.5C40.2 20.8 40.2 25.2 38.5 27.5" stroke="#A981FF" strokeWidth="2.2" strokeLinecap="round" />
    </svg>
  );
};

export const LocationPin3DIcon: React.FC<IconProps> = ({ className = 'w-5 h-5' }) => (
  <InStorePickup3DIcon className={className} />
);

export const RatingStar3DIcon: React.FC<IconProps> = ({ className = 'w-6 h-6' }) => {
  const uid = useId().replace(/:/g, '');
  return (
    <svg viewBox="0 0 48 48" fill="none" className={className} aria-hidden="true">
      <defs>
        <linearGradient id={`${uid}-bg`} x1="4" y1="4" x2="44" y2="44" gradientUnits="userSpaceOnUse">
          <stop offset="0%" stopColor="#FFFFFF" />
          <stop offset="100%" stopColor="#D0BCFC" stopOpacity="0.6" />
        </linearGradient>
        <linearGradient id={`${uid}-star`} x1="12" y1="10" x2="36" y2="37" gradientUnits="userSpaceOnUse">
          <stop offset="0%" stopColor="#D0BCFC" />
          <stop offset="50%" stopColor="#A981FF" />
          <stop offset="100%" stopColor="#24212B" />
        </linearGradient>
      </defs>
      <rect x="4" y="5" width="40" height="40" rx="12" fill="#24212B" fillOpacity="0.08" />
      <rect x="4" y="4" width="40" height="40" rx="12" fill={`url(#${uid}-bg)`} stroke="#D0BCFC" strokeWidth="1.2" />
      <path
        d="M24 10.5L28 18.6L37 19.9L30.5 26.2L32 35.1L24 30.9L16 35.1L17.5 26.2L11 19.9L20 18.6L24 10.5Z"
        fill={`url(#${uid}-star)`}
      />
      <circle cx="22" cy="21" r="2.2" fill="#FFFFFF" fillOpacity="0.45" />
    </svg>
  );
};

export const DocumentActivity3DIcon: React.FC<IconProps> = ({ className = 'w-6 h-6' }) => {
  const uid = useId().replace(/:/g, '');
  return (
    <svg viewBox="0 0 48 48" fill="none" className={className} aria-hidden="true">
      <defs>
        <linearGradient id={`${uid}-bg`} x1="4" y1="4" x2="44" y2="44" gradientUnits="userSpaceOnUse">
          <stop offset="0%" stopColor="#FFFFFF" />
          <stop offset="100%" stopColor="#D0BCFC" stopOpacity="0.6" />
        </linearGradient>
        <linearGradient id={`${uid}-sheet`} x1="13" y1="10" x2="35" y2="38" gradientUnits="userSpaceOnUse">
          <stop offset="0%" stopColor="#FFFFFF" />
          <stop offset="100%" stopColor="#D0BCFC" />
        </linearGradient>
      </defs>
      <rect x="4" y="5" width="40" height="40" rx="12" fill="#24212B" fillOpacity="0.08" />
      <rect x="4" y="4" width="40" height="40" rx="12" fill={`url(#${uid}-bg)`} stroke="#D0BCFC" strokeWidth="1.2" />
      <rect x="13" y="10.5" width="22" height="27" rx="4" fill={`url(#${uid}-sheet)`} stroke="#A981FF" strokeWidth="1.3" />
      <rect x="18" y="8.5" width="12" height="4.5" rx="2" fill="#24212B" />
      <path d="M17.5 19H30.5M17.5 24.5H27.5M17.5 30H24" stroke="#24212B" strokeWidth="2.1" strokeLinecap="round" />
    </svg>
  );
};

export const VerifiedCheck3DIcon: React.FC<IconProps> = ({ className = 'w-5 h-5' }) => (
  <DeliverToMe3DIcon className={className} />
);

export const SpecsChip3DIcon: React.FC<IconProps> = ({ className = 'w-6 h-6' }) => {
  const uid = useId().replace(/:/g, '');
  return (
    <svg viewBox="0 0 48 48" fill="none" className={className} aria-hidden="true">
      <defs>
        <linearGradient id={`${uid}-bg`} x1="4" y1="4" x2="44" y2="44" gradientUnits="userSpaceOnUse">
          <stop offset="0%" stopColor="#FFFFFF" />
          <stop offset="100%" stopColor="#D0BCFC" stopOpacity="0.6" />
        </linearGradient>
        <linearGradient id={`${uid}-core`} x1="14" y1="14" x2="34" y2="34" gradientUnits="userSpaceOnUse">
          <stop offset="0%" stopColor="#24212B" />
          <stop offset="65%" stopColor="#A981FF" />
          <stop offset="100%" stopColor="#D0BCFC" />
        </linearGradient>
      </defs>
      <rect x="4" y="5" width="40" height="40" rx="12" fill="#24212B" fillOpacity="0.08" />
      <rect x="4" y="4" width="40" height="40" rx="12" fill={`url(#${uid}-bg)`} stroke="#D0BCFC" strokeWidth="1.2" />
      <path d="M19 10V13.5M24 10V13.5M29 10V13.5M19 34.5V38M24 34.5V38M29 34.5V38M10 19H13.5M10 24H13.5M10 29H13.5M34.5 19H38M34.5 24H38M34.5 29H38" stroke="#A981FF" strokeWidth="2.1" strokeLinecap="round" />
      <rect x="14" y="14" width="20" height="20" rx="4.5" fill={`url(#${uid}-core)`} />
      <rect x="19" y="19" width="10" height="10" rx="2.5" fill="#FFFFFF" fillOpacity="0.9" />
      <circle cx="24" cy="24" r="2.2" fill="#A981FF" />
    </svg>
  );
};

export const ProvenanceGlobe3DIcon: React.FC<IconProps> = ({ className = 'w-9 h-9' }) => {
  const uid = useId().replace(/:/g, '');
  return (
    <svg viewBox="0 0 48 48" fill="none" className={className} aria-hidden="true">
      <defs>
        <linearGradient id={`${uid}-bg`} x1="4" y1="4" x2="44" y2="44" gradientUnits="userSpaceOnUse">
          <stop offset="0%" stopColor="#FFFFFF" />
          <stop offset="100%" stopColor="#D0BCFC" stopOpacity="0.6" />
        </linearGradient>
        <linearGradient id={`${uid}-orb`} x1="12" y1="11" x2="36" y2="37" gradientUnits="userSpaceOnUse">
          <stop offset="0%" stopColor="#D0BCFC" />
          <stop offset="55%" stopColor="#A981FF" />
          <stop offset="100%" stopColor="#24212B" />
        </linearGradient>
      </defs>
      <rect x="4" y="5" width="40" height="40" rx="12" fill="#24212B" fillOpacity="0.08" />
      <rect x="4" y="4" width="40" height="40" rx="12" fill={`url(#${uid}-bg)`} stroke="#D0BCFC" strokeWidth="1.2" />
      <circle cx="23" cy="24.5" r="11.5" fill={`url(#${uid}-orb)`} />
      <ellipse cx="23" cy="24.5" rx="5.2" ry="11.5" stroke="#FFFFFF" strokeOpacity="0.7" strokeWidth="1.4" />
      <path d="M12 24.5H34M14 19.5H32M14 29.5H32" stroke="#FFFFFF" strokeOpacity="0.6" strokeWidth="1.3" />
      <circle cx="33.5" cy="14.5" r="5.5" fill="#24212B" stroke="#FFFFFF" strokeWidth="1.6" />
      <path d="M31.2 14.5L32.8 16.1L36 12.9" stroke="#D0BCFC" strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round" />
    </svg>
  );
};

export const FaultDisclosure3DIcon: React.FC<IconProps> = ({ className = 'w-9 h-9' }) => {
  const uid = useId().replace(/:/g, '');
  return (
    <svg viewBox="0 0 48 48" fill="none" className={className} aria-hidden="true">
      <defs>
        <linearGradient id={`${uid}-bg`} x1="4" y1="4" x2="44" y2="44" gradientUnits="userSpaceOnUse">
          <stop offset="0%" stopColor="#FFFFFF" />
          <stop offset="100%" stopColor="#FAF8F4" />
        </linearGradient>
        <linearGradient id={`${uid}-card`} x1="12" y1="10" x2="32" y2="37" gradientUnits="userSpaceOnUse">
          <stop offset="0%" stopColor="#FFFFFF" />
          <stop offset="100%" stopColor="#D0BCFC" />
        </linearGradient>
      </defs>
      <rect x="4" y="5" width="40" height="40" rx="12" fill="#24212B" fillOpacity="0.08" />
      <rect x="4" y="4" width="40" height="40" rx="12" fill={`url(#${uid}-bg)`} stroke="#D0BCFC" strokeWidth="1.2" />
      <rect x="11.5" y="10.5" width="21" height="27" rx="4" fill={`url(#${uid}-card)`} stroke="#24212B" strokeWidth="1.3" />
      <path d="M16 17.5H27M16 23H24M16 28.5H21.5" stroke="#24212B" strokeWidth="1.9" strokeLinecap="round" />
      <circle cx="31.5" cy="29.5" r="6.5" fill="#D9534F" stroke="#FFFFFF" strokeWidth="1.6" />
      <path d="M31.5 26.2V30M31.5 32.7H31.52" stroke="#FFFFFF" strokeWidth="2.1" strokeLinecap="round" />
    </svg>
  );
};

export const SecurityLock3DIcon: React.FC<IconProps> = ({ className = 'w-9 h-9' }) => {
  const uid = useId().replace(/:/g, '');
  return (
    <svg viewBox="0 0 48 48" fill="none" className={className} aria-hidden="true">
      <defs>
        <linearGradient id={`${uid}-bg`} x1="4" y1="4" x2="44" y2="44" gradientUnits="userSpaceOnUse">
          <stop offset="0%" stopColor="#FFFFFF" />
          <stop offset="100%" stopColor="#D0BCFC" stopOpacity="0.6" />
        </linearGradient>
        <linearGradient id={`${uid}-body`} x1="12" y1="20" x2="36" y2="38" gradientUnits="userSpaceOnUse">
          <stop offset="0%" stopColor="#D0BCFC" />
          <stop offset="50%" stopColor="#A981FF" />
          <stop offset="100%" stopColor="#24212B" />
        </linearGradient>
      </defs>
      <rect x="4" y="5" width="40" height="40" rx="12" fill="#24212B" fillOpacity="0.08" />
      <rect x="4" y="4" width="40" height="40" rx="12" fill={`url(#${uid}-bg)`} stroke="#D0BCFC" strokeWidth="1.2" />
      <path d="M17.5 21V16.5C17.5 12.9 20.4 10 24 10C27.6 10 30.5 12.9 30.5 16.5V21" stroke="#24212B" strokeWidth="2.8" strokeLinecap="round" />
      <rect x="13" y="20" width="22" height="17" rx="4.5" fill={`url(#${uid}-body)`} />
      <circle cx="24" cy="27.2" r="2.6" fill="#FFFFFF" />
      <path d="M24 29.5V32.5" stroke="#FFFFFF" strokeWidth="2" strokeLinecap="round" />
    </svg>
  );
};

export const InspectionChecklist3DIcon: React.FC<IconProps> = ({ className = 'w-9 h-9' }) => {
  const uid = useId().replace(/:/g, '');
  return (
    <svg viewBox="0 0 48 48" fill="none" className={className} aria-hidden="true">
      <defs>
        <linearGradient id={`${uid}-bg`} x1="4" y1="4" x2="44" y2="44" gradientUnits="userSpaceOnUse">
          <stop offset="0%" stopColor="#FFFFFF" />
          <stop offset="100%" stopColor="#D0BCFC" stopOpacity="0.6" />
        </linearGradient>
        <linearGradient id={`${uid}-screen`} x1="13" y1="10" x2="31" y2="37" gradientUnits="userSpaceOnUse">
          <stop offset="0%" stopColor="#FFFFFF" />
          <stop offset="100%" stopColor="#D0BCFC" />
        </linearGradient>
      </defs>
      <rect x="4" y="5" width="40" height="40" rx="12" fill="#24212B" fillOpacity="0.08" />
      <rect x="4" y="4" width="40" height="40" rx="12" fill={`url(#${uid}-bg)`} stroke="#D0BCFC" strokeWidth="1.2" />
      <rect x="13" y="10" width="19" height="28" rx="4" fill="#24212B" />
      <rect x="15.2" y="13" width="14.6" height="22" rx="2.5" fill={`url(#${uid}-screen)`} />
      <path d="M18.5 22L21.5 25L26.5 19.5" stroke="#24212B" strokeWidth="2.2" strokeLinecap="round" strokeLinejoin="round" />
      <circle cx="32" cy="31" r="6" fill="#A981FF" stroke="#FFFFFF" strokeWidth="1.6" />
      <path d="M29.8 31H34.2M32 28.8V33.2" stroke="#FFFFFF" strokeWidth="2" strokeLinecap="round" />
    </svg>
  );
};

