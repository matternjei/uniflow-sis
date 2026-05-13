import React, { useCallback } from 'react';

interface Tab {
  key: string;
  label: string;
  icon?: string;
  count?: number;
}

interface TabsProps {
  tabs: Tab[];
  activeKey: string;
  onChange: (key: string) => void;
  variant?: 'underline' | 'pills';
  className?: string;
}

const Tabs: React.FC<TabsProps> = ({
  tabs,
  activeKey,
  onChange,
  variant = 'underline',
  className = '',
}) => {
  const handleKeyDown = useCallback(
    (e: React.KeyboardEvent, index: number) => {
      let nextIndex = index;
      if (e.key === 'ArrowRight') nextIndex = (index + 1) % tabs.length;
      else if (e.key === 'ArrowLeft') nextIndex = (index - 1 + tabs.length) % tabs.length;
      else if (e.key === 'Home') nextIndex = 0;
      else if (e.key === 'End') nextIndex = tabs.length - 1;
      else return;

      e.preventDefault();
      onChange(tabs[nextIndex].key);
      const container = (e.target as HTMLElement).parentElement;
      const buttons = container?.querySelectorAll<HTMLElement>('[role="tab"]');
      buttons?.[nextIndex]?.focus();
    },
    [tabs, onChange]
  );

  const renderTab = (tab: Tab, index: number, isActive: boolean, pillStyle: boolean) => (
    <button
      key={tab.key}
      role="tab"
      aria-selected={isActive}
      tabIndex={isActive ? 0 : -1}
      onClick={() => onChange(tab.key)}
      onKeyDown={(e) => handleKeyDown(e, index)}
      className={`
        inline-flex items-center gap-2 text-sm font-medium transition-all whitespace-nowrap
        ${pillStyle
          ? `px-4 py-2 rounded-xl ${isActive
              ? 'bg-brand-700 text-white shadow-sm shadow-brand-700/20'
              : 'bg-brand-50 text-brand-800 hover:bg-brand-100 dark:bg-slate-800 dark:text-slate-300 dark:hover:bg-slate-700'}`
          : `px-4 py-3 border-b-2 ${isActive
              ? 'border-brand-600 text-brand-600 dark:text-brand-400 dark:border-brand-400'
              : 'border-transparent text-slate-500 dark:text-slate-400 hover:text-slate-700 dark:hover:text-slate-300 hover:border-slate-300 dark:hover:border-slate-600'}`
        }
      `.trim()}
    >
      {tab.icon && <i className={tab.icon} />}
      {tab.label}
      {tab.count !== undefined && (
        <span
          className={`
            ml-1 px-2 py-0.5 rounded-full text-xs font-semibold
            ${isActive
              ? (pillStyle ? 'bg-white/20 text-white' : 'bg-brand-50 text-brand-700 dark:bg-brand-900/20 dark:text-brand-400')
              : 'bg-slate-100 text-slate-500 dark:bg-slate-800 dark:text-slate-400'}
          `.trim()}
        >
          {tab.count}
        </span>
      )}
    </button>
  );

  const isPills = variant === 'pills';
  const tabList = tabs.map((tab, i) => renderTab(tab, i, activeKey === tab.key, isPills));

  return isPills ? (
    <div role="tablist" className={`flex flex-wrap gap-2 ${className}`}>
      {tabList}
    </div>
  ) : (
    <div className={`border-b border-[#bec9c5]/70 dark:border-slate-700 ${className}`}>
      <div role="tablist" className="flex gap-0 -mb-px overflow-x-auto">
        {tabList}
      </div>
    </div>
  );
};

export default Tabs;
