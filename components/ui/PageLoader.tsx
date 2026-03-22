import React from 'react';

const PageLoader: React.FC = () => {
  return (
    <div className="flex flex-col items-center justify-center min-h-[60vh] gap-4">
      <div className="relative">
        {/* Outer ring */}
        <div className="w-14 h-14 rounded-full border-4 border-brand-100 dark:border-brand-900/30" />
        {/* Spinning arc */}
        <div className="absolute inset-0 w-14 h-14 rounded-full border-4 border-transparent border-t-brand-600 animate-spin" />
      </div>
      <p className="text-sm text-slate-400 dark:text-slate-500 font-medium animate-pulse">
        Loading...
      </p>
    </div>
  );
};

export default PageLoader;
