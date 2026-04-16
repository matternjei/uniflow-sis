import React from 'react';

interface StatCardProps {
  title: string;
  value: string | number;
  icon: string;
  trend?: string;
  trendUp?: boolean;
  color: 'blue' | 'green' | 'amber' | 'purple';
  variant?: 'flat' | 'gradient';
  sparkline?: number[];
}

const sparklineColors = {
  blue: '#7c6cc4',
  green: '#10b981',
  amber: '#f97316',
  purple: '#6366f1',
};

const Sparkline: React.FC<{ data: number[]; color: string }> = ({ data, color }) => {
  if (data.length < 2) return null;
  const min = Math.min(...data);
  const max = Math.max(...data);
  const range = max - min || 1;
  const W = 72, H = 24;
  const step = W / (data.length - 1);
  const pts = data.map((v, i) => `${i * step},${H - ((v - min) / range) * (H - 4) - 2}`).join(' ');
  return (
    <svg width={W} height={H} className="overflow-visible" aria-hidden="true">
      <polyline
        points={pts}
        fill="none"
        stroke={color}
        strokeWidth="1.5"
        strokeLinecap="round"
        strokeLinejoin="round"
        opacity="0.7"
      />
      <circle
        cx={(data.length - 1) * step}
        cy={H - ((data[data.length - 1] - min) / range) * (H - 4) - 2}
        r="2.5"
        fill={color}
      />
    </svg>
  );
};

// Soft pastel card backgrounds — matches reference design
const cardBgMap = {
  blue: 'bg-brand-50/80 dark:bg-brand-950/40 border-brand-100/60 dark:border-brand-900/40',
  green: 'bg-emerald-50 dark:bg-emerald-950/40 border-emerald-100 dark:border-emerald-900/40',
  amber: 'bg-orange-50 dark:bg-orange-950/40 border-orange-100 dark:border-orange-900/40',
  purple: 'bg-indigo-50 dark:bg-indigo-950/40 border-indigo-100 dark:border-indigo-900/40',
};

// Darker icon circle
const iconBgMap = {
  blue: 'bg-brand-500',
  green: 'bg-emerald-500',
  amber: 'bg-orange-500',
  purple: 'bg-indigo-500',
};

// Cutout geometry — larger circle matching reference proportions
const BTN_SIZE = 48;              // w-12 h-12 = 48px
const BTN_RADIUS = BTN_SIZE / 2;  // 24px
const GAP = 5;
const CUTOUT_R = BTN_RADIUS + GAP; // 29px
const OFFSET = 16;

const maskStyle: React.CSSProperties = {
  WebkitMaskImage: `radial-gradient(circle ${CUTOUT_R}px at calc(100% - ${OFFSET}px) ${OFFSET}px, transparent ${CUTOUT_R - 1}px, black ${CUTOUT_R}px)`,
  maskImage: `radial-gradient(circle ${CUTOUT_R}px at calc(100% - ${OFFSET}px) ${OFFSET}px, transparent ${CUTOUT_R - 1}px, black ${CUTOUT_R}px)`,
};

const StatCard: React.FC<StatCardProps> = ({ title, value, icon, trend, trendUp, color, sparkline }) => {
  return (
    <div className="relative">
      {/* ── Icon circle — overlaps card at top-right with concave cutout ── */}
      <div
        className={`absolute z-20 w-12 h-12 rounded-full flex items-center justify-center shadow-md shadow-black/10 ${iconBgMap[color]}`}
        style={{ top: -(BTN_RADIUS - OFFSET), right: -(BTN_RADIUS - OFFSET) }}
      >
        <i className={`${icon} text-lg text-white`} />
      </div>

      {/* ── Pastel card with concave cutout ── */}
      <div
        className={`rounded-2xl px-5 py-5 border ${cardBgMap[color]} hover:shadow-sm transition-shadow duration-200`}
        style={maskStyle}
      >
        <p className="text-xs font-semibold uppercase tracking-wide text-slate-500 dark:text-slate-400 leading-none">
          {title}
        </p>
        <h3 className="text-[26px] font-extrabold mt-3 leading-none text-slate-800 dark:text-white tracking-tight">
          {value}
        </h3>

        <div className="mt-3 flex items-end justify-between gap-2">
          {trend ? (
            <div className="flex items-center gap-1 text-[11px]">
              <span className={`font-semibold ${trendUp ? 'text-emerald-500' : 'text-red-500'}`}>
                <i className={`fa-solid fa-arrow-trend-${trendUp ? 'up' : 'down'} mr-0.5`} />
                {trend}
              </span>
              <span className="text-slate-400">vs last month</span>
            </div>
          ) : <span />}
          {sparkline && sparkline.length >= 2 && (
            <Sparkline data={sparkline} color={sparklineColors[color]} />
          )}
        </div>
      </div>
    </div>
  );
};

export default StatCard;
