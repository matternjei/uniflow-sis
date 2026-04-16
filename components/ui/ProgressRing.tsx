import React from 'react';

interface ProgressRingProps {
  value: number;       // 0–100
  size?: number;       // diameter in px (default 64)
  strokeWidth?: number;
  color?: string;      // Tailwind stroke color class or hex
  label?: string;      // text inside ring
  sublabel?: string;
  className?: string;
}

const ProgressRing: React.FC<ProgressRingProps> = ({
  value,
  size = 64,
  strokeWidth = 6,
  color = '#7c6cc4',
  label,
  sublabel,
  className = '',
}) => {
  const clampedValue = Math.min(100, Math.max(0, value));
  const radius = (size - strokeWidth) / 2;
  const circumference = 2 * Math.PI * radius;
  const offset = circumference - (clampedValue / 100) * circumference;
  const center = size / 2;

  return (
    <div className={`inline-flex flex-col items-center gap-1 ${className}`}>
      <div className="relative" style={{ width: size, height: size }}>
        <svg width={size} height={size} className="-rotate-90" aria-hidden="true">
          {/* Track */}
          <circle
            cx={center}
            cy={center}
            r={radius}
            fill="none"
            stroke="currentColor"
            strokeWidth={strokeWidth}
            className="text-slate-100 dark:text-slate-700"
          />
          {/* Progress */}
          <circle
            cx={center}
            cy={center}
            r={radius}
            fill="none"
            stroke={color}
            strokeWidth={strokeWidth}
            strokeLinecap="round"
            strokeDasharray={circumference}
            strokeDashoffset={offset}
            style={{ transition: 'stroke-dashoffset 0.6s cubic-bezier(0.16, 1, 0.3, 1)' }}
          />
        </svg>
        {/* Center label */}
        {label !== undefined && (
          <div className="absolute inset-0 flex flex-col items-center justify-center">
            <span className="text-sm font-extrabold text-slate-800 dark:text-white leading-none">{label}</span>
            {sublabel && <span className="text-[9px] text-slate-400 font-medium mt-0.5">{sublabel}</span>}
          </div>
        )}
      </div>
    </div>
  );
};

export default ProgressRing;
