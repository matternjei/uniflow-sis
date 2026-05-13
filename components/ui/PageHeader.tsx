import React from 'react';

interface PageHeaderProps {
  title: string;
  subtitle?: React.ReactNode;
  icon?: string;
  actions?: React.ReactNode;
  breadcrumb?: React.ReactNode;
  className?: string;
}

const PageHeader: React.FC<PageHeaderProps> = ({
  title,
  subtitle,
  icon,
  actions,
  breadcrumb,
  className = '',
}) => {
  return (
    <div className={`mb-5 rounded-[28px] border border-[#bec9c5]/70 bg-white/95 p-4 shadow-soft dark:border-slate-700 dark:bg-slate-800 sm:p-5 ${className}`}>
      {breadcrumb && <div className="mb-2">{breadcrumb}</div>}
      <div className="flex min-w-0 flex-col gap-4 sm:flex-row sm:items-center sm:justify-between">
        <div className="flex min-w-0 items-center gap-3">
          {icon && (
            <div className="flex h-11 w-11 shrink-0 items-center justify-center rounded-2xl bg-brand-50 dark:bg-brand-900/20">
              <i className={`${icon} text-brand-600 dark:text-brand-400 text-lg`} />
            </div>
          )}
          <div className="min-w-0">
            <h1 className="text-2xl font-bold text-brand-900 dark:text-white tracking-tight lg:text-[28px]">
              {title}
            </h1>
            {subtitle && (
              <p className="text-sm text-slate-500 dark:text-slate-400 mt-0.5 break-words">
                {subtitle}
              </p>
            )}
          </div>
        </div>
        {actions && (
          <div className="flex w-full min-w-0 flex-wrap items-center gap-2 sm:w-auto sm:flex-nowrap sm:justify-end sm:[&>button]:whitespace-nowrap [&>button]:max-w-full [&>button]:whitespace-normal">
            {actions}
          </div>
        )}
      </div>
    </div>
  );
};

export default PageHeader;
