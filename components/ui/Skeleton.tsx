import React from 'react';

type SkeletonVariant = 'text' | 'circular' | 'rectangular' | 'card';

interface SkeletonProps {
  variant?: SkeletonVariant;
  width?: string;
  height?: string;
  className?: string;
  lines?: number;
}

const Skeleton: React.FC<SkeletonProps> = ({
  variant = 'text',
  width,
  height,
  className = '',
  lines = 1,
}) => {
  const base = 'animate-pulse bg-brand-100/70 dark:bg-slate-700 rounded';

  if (variant === 'text') {
    return (
      <div className={`space-y-2 ${className}`}>
        {Array.from({ length: lines }).map((_, i) => (
          <div
            key={i}
            className={`${base} rounded-md`}
            style={{
              width: i === lines - 1 && lines > 1 ? '75%' : width || '100%',
              height: height || '16px',
            }}
          />
        ))}
      </div>
    );
  }

  if (variant === 'circular') {
    return (
      <div
        className={`${base} rounded-full ${className}`}
        style={{ width: width || '40px', height: height || '40px' }}
      />
    );
  }

  if (variant === 'card') {
    return (
      <div
        className={`${base} rounded-[24px] ${className}`}
        style={{ width: width || '100%', height: height || '160px' }}
      />
    );
  }

  // rectangular
  return (
    <div
      className={`${base} rounded-xl ${className}`}
      style={{ width: width || '100%', height: height || '48px' }}
    />
  );
};

export default Skeleton;
