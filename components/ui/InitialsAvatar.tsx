import React from 'react';

interface InitialsAvatarProps {
  name?: string;
  src?: string;
  className?: string;
  fallbackClassName?: string;
  decorative?: boolean;
}

export function isAvatarPhoto(src?: string): boolean {
  if (!src?.trim()) return false;
  try {
    const host = new URL(src, 'https://local.invalid').hostname.toLowerCase();
    return host !== 'ui-avatars.com' && !host.endsWith('.ui-avatars.com');
  } catch {
    return false;
  }
}

const InitialsAvatar: React.FC<InitialsAvatarProps> = ({ name = '', src, className = '', fallbackClassName = '', decorative = true }) => {
  const words = name.trim().split(/\s+/).filter(Boolean);
  const initials = (words.length > 1 ? [words[0], words[words.length - 1]] : words)
    .map(word => Array.from(word)[0]).join('').toUpperCase() || '?';
  if (isAvatarPhoto(src)) return <img src={src} alt={decorative ? '' : name || 'Profile photo'} className={className} />;
  return (
    <span
      className={`inline-flex shrink-0 items-center justify-center bg-brand-100 text-brand-900 font-semibold ${className} ${fallbackClassName}`.trim()}
      aria-hidden={decorative ? true : undefined}
      role={decorative ? undefined : 'img'}
      aria-label={decorative ? undefined : name || 'Profile photo'}
    >{initials}</span>
  );
};

export default InitialsAvatar;
