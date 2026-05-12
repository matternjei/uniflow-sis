import React, { useState, useEffect } from 'react';
import {
  getPaymentCollectionSummary,
  PaymentCollectionSummary,
  fetchAcademicConfig,
} from '../../services/dataService';
import { Card, Skeleton } from '../ui';

const RING_SIZE = 120;
const STROKE = 12;
const RADIUS = (RING_SIZE - STROKE) / 2;
const CIRCUMFERENCE = 2 * Math.PI * RADIUS;

const RingProgress: React.FC<{ pct: number }> = ({ pct }) => {
  const offset = CIRCUMFERENCE - (Math.min(pct, 100) / 100) * CIRCUMFERENCE;
  const color = pct >= 75 ? '#10b981' : pct >= 50 ? '#f59e0b' : '#ef4444';

  return (
    <svg width={RING_SIZE} height={RING_SIZE} className="rotate-[-90deg]">
      <circle
        cx={RING_SIZE / 2}
        cy={RING_SIZE / 2}
        r={RADIUS}
        fill="none"
        stroke="#e2e8f0"
        strokeWidth={STROKE}
        className="dark:stroke-slate-700"
      />
      <circle
        cx={RING_SIZE / 2}
        cy={RING_SIZE / 2}
        r={RADIUS}
        fill="none"
        stroke={color}
        strokeWidth={STROKE}
        strokeDasharray={CIRCUMFERENCE}
        strokeDashoffset={offset}
        strokeLinecap="round"
      />
    </svg>
  );
};

const fmt = (amount: number) =>
  new Intl.NumberFormat('en-GH', { style: 'currency', currency: 'GHS', maximumFractionDigits: 0 }).format(amount);

const RevenueWidget: React.FC = () => {
  const [summary, setSummary] = useState<PaymentCollectionSummary | null>(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState(false);
  const [needsConfig, setNeedsConfig] = useState(false);

  useEffect(() => {
    const load = async () => {
      try {
        const config = await fetchAcademicConfig();
        if (!config) {
          setNeedsConfig(true);
          return;
        }
        const semesterId = `${config.academicYear}-${config.semester}`;
        const data = await getPaymentCollectionSummary(semesterId);
        setSummary(data);
      } catch (e) {
        console.error('RevenueWidget error:', e);
        setError(true);
      } finally {
        setLoading(false);
      }
    };
    load();
  }, []);

  const pct = summary?.collectionRate ?? 0;

  return (
    <Card>
      <h3 className="text-base font-semibold text-slate-800 dark:text-slate-100 mb-4">
        Fee Collection
      </h3>
      {loading ? (
        <div className="flex items-center gap-6">
          <Skeleton variant="circular" width="120px" height="120px" />
          <div className="flex-1 space-y-2">
            <Skeleton variant="text" lines={3} />
          </div>
        </div>
      ) : error ? (
        <p className="text-sm text-slate-500 dark:text-slate-400 text-center py-8">
          Unable to load fee collection data.
        </p>
      ) : needsConfig ? (
        <p className="text-sm text-slate-500 dark:text-slate-400 text-center py-8">
          Open an academic session to view fee collection data.
        </p>
      ) : (
        <div className="flex items-center gap-6">
          <div className="relative flex-shrink-0">
            <RingProgress pct={pct} />
            <div className="absolute inset-0 flex flex-col items-center justify-center">
              <span className="text-xl font-bold text-slate-800 dark:text-slate-100">{pct}%</span>
              <span className="text-xs text-slate-500 dark:text-slate-400">collected</span>
            </div>
          </div>
          <div className="space-y-2 min-w-0">
            <div>
              <p className="text-xs text-slate-500 dark:text-slate-400">Total Billed</p>
              <p className="text-sm font-semibold text-slate-800 dark:text-slate-100 truncate">
                {fmt(summary?.totalBilled ?? 0)}
              </p>
            </div>
            <div>
              <p className="text-xs text-slate-500 dark:text-slate-400">Total Collected</p>
              <p className="text-sm font-semibold text-emerald-600 dark:text-emerald-400 truncate">
                {fmt(summary?.totalCollected ?? 0)}
              </p>
            </div>
            <div>
              <p className="text-xs text-slate-500 dark:text-slate-400">Outstanding</p>
              <p className="text-sm font-semibold text-red-600 dark:text-red-400 truncate">
                {fmt(summary?.totalOutstanding ?? 0)}
              </p>
            </div>
          </div>
        </div>
      )}
    </Card>
  );
};

export default RevenueWidget;
