import React from 'react';

export interface BulkImportZoneProps {
  isDragging: boolean;
  isProcessing: boolean;
  onDrop: (e: React.DragEvent) => void;
  onDragOver: (e: React.DragEvent) => void;
  onDragLeave: (e: React.DragEvent) => void;
  onClickUpload: () => void;
}

export const BulkImportZone: React.FC<BulkImportZoneProps> = ({
  isDragging,
  isProcessing,
  onDrop,
  onDragOver,
  onDragLeave,
  onClickUpload,
}) => {
  return (
    <div
      onDrop={onDrop}
      onDragOver={onDragOver}
      onDragLeave={onDragLeave}
      onClick={onClickUpload}
      className={`
        relative cursor-pointer rounded-xl border-2 border-dashed p-6 text-center transition-all duration-200
        ${isDragging
          ? 'border-brand-500 bg-brand-50 dark:bg-brand-900/20 scale-[1.01]'
          : 'border-slate-200 dark:border-slate-700 hover:border-brand-400 hover:bg-slate-50 dark:hover:bg-slate-800/50'}
      `}
    >
      <div className="flex flex-col items-center gap-2">
        <div className={`w-12 h-12 rounded-full flex items-center justify-center transition-colors ${isDragging ? 'bg-brand-100 dark:bg-brand-900/40 text-brand-600' : 'bg-slate-100 dark:bg-slate-800 text-slate-400'}`}>
          <i className="fa-solid fa-cloud-arrow-up text-xl"></i>
        </div>
        <div>
          <p className="text-sm font-semibold text-slate-700 dark:text-slate-200">
            {isDragging ? 'Drop CSV file here' : 'Drag & drop a CSV file, or click to browse'}
          </p>
          <p className="text-xs text-slate-400 mt-1">Supports .csv files with Name, Email, Student ID columns</p>
        </div>
      </div>
      {isProcessing && (
        <div className="absolute inset-0 bg-white/80 dark:bg-slate-900/80 rounded-xl flex items-center justify-center">
          <i className="fa-solid fa-spinner animate-spin text-brand-600 text-xl mr-2"></i>
          <span className="text-sm font-medium text-slate-600 dark:text-slate-300">Processing...</span>
        </div>
      )}
    </div>
  );
};
