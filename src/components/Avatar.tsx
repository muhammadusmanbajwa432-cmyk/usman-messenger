import React, { useState } from 'react';

interface AvatarProps {
  name: string;
  initials: string;
  src?: string;
  size?: 'sm' | 'md' | 'lg' | 'xl';
  isOnline?: boolean;
  ringColor?: 'none' | 'unread' | 'viewed';
}

const SIZE_CLASSES: Record<NonNullable<AvatarProps['size']>, string> = {
  sm: 'w-9 h-9 text-label-md',
  md: 'w-12 h-12 text-title-md',
  lg: 'w-14 h-14 text-title-lg',
  xl: 'w-20 h-20 text-headline-md',
};

export const Avatar: React.FC<AvatarProps> = ({
  name,
  initials,
  src,
  size = 'md',
  isOnline = false,
  ringColor = 'none',
}) => {
  const [imgFailed, setImgFailed] = useState(false);
  const showImage = Boolean(src && !imgFailed);

  const ringClass =
    ringColor === 'unread'
      ? 'p-[2px] ring-2 ring-[#C6A66B]'
      : ringColor === 'viewed'
        ? 'p-[2px] ring-2 ring-white/30'
        : 'border border-white/20';

  return (
    <div className="relative shrink-0">
      <div
        role="img"
        aria-label={name}
        className={`${SIZE_CLASSES[size]} ${ringClass} rounded-full overflow-hidden flex items-center justify-center bg-white/[0.08] text-white font-title tracking-wide`}
      >
        {showImage ? (
          <img
            src={src}
            alt={name}
            referrerPolicy="no-referrer"
            onError={() => setImgFailed(true)}
            className="w-full h-full object-cover rounded-full"
          />
        ) : (
          <span>{initials}</span>
        )}
      </div>

      {isOnline && (
        <span
          role="status"
          aria-label="Online"
          className="absolute bottom-0 right-0 w-3 h-3 rounded-full bg-[#C6A66B] ring-2 ring-[#101114] border border-white/40"
        />
      )}
    </div>
  );
};
