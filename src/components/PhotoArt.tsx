import React from 'react';

interface PhotoArtProps {
  variant?: 'lahore-sunset' | 'campus-library' | 'chai-table' | 'custom';
  dataUrl?: string;
  alt: string;
  className?: string;
}

export const PhotoArt: React.FC<PhotoArtProps> = ({
  variant = 'lahore-sunset',
  dataUrl,
  alt,
  className = 'w-full h-44',
}) => {
  if (dataUrl) {
    return (
      <img
        src={dataUrl}
        alt={alt}
        referrerPolicy="no-referrer"
        className={`${className} object-cover`}
      />
    );
  }

  if (variant === 'campus-library') {
    return (
      <svg
        viewBox="0 0 360 200"
        role="img"
        aria-label={alt}
        className={`${className} object-cover`}
      >
        <rect width="360" height="200" fill="#101114" />
        <circle cx="290" cy="48" r="24" fill="#C6A66B" opacity="0.85" />
        <path
          d="M0 160 L75 110 L145 140 L225 90 L310 135 L360 115 L360 200 L0 200 Z"
          fill="#FFFFFF"
          opacity="0.08"
        />
        <rect x="64" y="102" width="120" height="62" rx="6" fill="#FFFFFF" opacity="0.92" />
        <rect x="78" y="116" width="38" height="28" rx="3" fill="#C6A66B" opacity="0.7" />
        <rect x="128" y="116" width="42" height="28" rx="3" fill="#101114" opacity="0.8" />
        <rect x="196" y="88" width="96" height="76" rx="6" fill="#FFFFFF" opacity="0.14" stroke="#C6A66B" strokeOpacity="0.45" />
        <rect x="212" y="104" width="64" height="12" rx="2" fill="#FFFFFF" opacity="0.7" />
        <rect x="212" y="124" width="64" height="12" rx="2" fill="#C6A66B" opacity="0.85" />
      </svg>
    );
  }

  if (variant === 'chai-table') {
    return (
      <svg
        viewBox="0 0 360 200"
        role="img"
        aria-label={alt}
        className={`${className} object-cover`}
      >
        <rect width="360" height="200" fill="#101114" />
        <ellipse cx="180" cy="148" rx="115" ry="26" fill="#FFFFFF" opacity="0.1" />
        <circle cx="180" cy="126" r="42" fill="#FFFFFF" />
        <circle cx="180" cy="126" r="32" fill="#C6A66B" opacity="0.85" />
        <circle cx="180" cy="126" r="24" fill="#101114" />
        <path
          d="M168 68 Q174 52 168 38 M184 72 Q192 54 184 40"
          stroke="#C6A66B"
          strokeWidth="3"
          strokeLinecap="round"
          fill="none"
          opacity="0.95"
        />
      </svg>
    );
  }

  return (
    <svg
      viewBox="0 0 360 200"
      role="img"
      aria-label={alt}
      className={`${className} object-cover`}
    >
      <rect width="360" height="200" fill="#101114" />
      <circle cx="235" cy="84" r="30" fill="#FFFFFF" opacity="0.95" />
      <circle cx="235" cy="84" r="46" fill="#C6A66B" opacity="0.32" />
      <rect x="54" y="78" width="12" height="86" fill="#C6A66B" opacity="0.8" />
      <polygon points="52,78 60,64 68,78" fill="#FFFFFF" opacity="0.9" />
      <rect x="292" y="82" width="12" height="82" fill="#C6A66B" opacity="0.8" />
      <polygon points="290,82 298,68 306,82" fill="#FFFFFF" opacity="0.9" />
      <path d="M126 140 Q150 96 174 140 Z" fill="#FFFFFF" opacity="0.16" />
      <path d="M158 140 Q186 86 214 140 Z" fill="#C6A66B" opacity="0.35" />
      <path d="M198 140 Q220 98 242 140 Z" fill="#FFFFFF" opacity="0.16" />
      <rect x="44" y="138" width="272" height="62" fill="#FFFFFF" opacity="0.08" />
      <rect x="0" y="164" width="360" height="36" fill="#101114" />
      <line x1="0" y1="164" x2="360" y2="164" stroke="#C6A66B" strokeOpacity="0.45" strokeWidth="1.5" />
    </svg>
  );
};
