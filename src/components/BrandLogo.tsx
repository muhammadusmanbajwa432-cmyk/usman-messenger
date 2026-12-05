import React from 'react';

interface BrandLogoProps {
  size?: 'xs' | 'sm' | 'md' | 'lg' | 'xl';
  className?: string;
}

const SIZE_MAP: Record<NonNullable<BrandLogoProps['size']>, string> = {
  xs: 'w-7 h-7',
  sm: 'w-9 h-9',
  md: 'w-11 h-11',
  lg: 'w-12 h-12',
  xl: 'w-16 h-16',
};

export const BrandLogo: React.FC<BrandLogoProps> = ({
  size = 'md',
  className = '',
}) => {
  return (
    <svg
      viewBox="0 0 48 48"
      fill="none"
      xmlns="http://www.w3.org/2000/svg"
      role="img"
      aria-label="Usman Messenger logo"
      className={`${SIZE_MAP[size]} shrink-0 ${className}`}
    >
      <rect
        x="1.5"
        y="1.5"
        width="45"
        height="45"
        rx="12"
        fill="#101114"
        stroke="#C6A66B"
        strokeWidth="1.5"
      />
      {/* Interconnected back speech bubble (Champagne Gold) */}
      <path
        d="M21 11H34.5C37.26 11 39.5 13.24 39.5 16V24C39.5 26.76 37.26 29 34.5 29H33.2L36.5 33.2L29.2 29H21C18.24 29 16 26.76 16 24V16C16 13.24 18.24 11 21 11Z"
        fill="#C6A66B"
      />
      {/* Interconnected foreground speech bubble (White with Black cutout separation) */}
      <path
        d="M13.5 19H27C29.76 19 32 21.24 32 24V31C32 33.76 29.76 36 27 36H19L12.5 40.2L14.5 36H13.5C10.74 36 8.5 33.76 8.5 31V24C8.5 21.24 10.74 19 13.5 19Z"
        fill="#FFFFFF"
        stroke="#101114"
        strokeWidth="2.4"
        strokeLinejoin="round"
      />
    </svg>
  );
};
