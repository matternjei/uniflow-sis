import React from 'react';
import { User, Student } from '../../types';
import { Card, Button } from '../../components/ui';

export interface ImportPreviewModalProps {
  importPreview: User[];
  importErrors: string[];
  onCancel: () => void;
  onCommit: () => void;
}

export const ImportPreviewModal: React.FC<ImportPreviewModalProps> = ({
  importPreview,
  importErrors,
  onCancel,
  onCommit,
}) => {
  return (
    <Card padding="none" className="shadow-lg animate-slide-up">
      <div className="p-4 bg-brand-50 dark:bg-brand-900/20 border-b border-brand-100 dark:border-brand-800 flex justify-between items-center">
        <div>
          <h3 className="font-bold text-brand-800 dark:text-brand-300">Import Preview</h3>
          <p className="text-xs text-brand-600 dark:text-brand-400">
            {importPreview.length} valid records ready. {importErrors.length} errors found.
          </p>
        </div>
        <div className="flex gap-2">
          <Button
            variant="ghost"
            size="sm"
            onClick={onCancel}
          >
            Cancel
          </Button>
          <Button
            variant="primary"
            size="sm"
            onClick={onCommit}
            disabled={importPreview.length === 0}
          >
            Commit Import
          </Button>
        </div>
      </div>

      <div className="grid grid-cols-1 md:grid-cols-2">
        <div className="p-4 border-r border-slate-200 dark:border-slate-700 max-h-60 overflow-y-auto">
          <h4 className="text-xs font-bold uppercase text-slate-500 mb-2">Valid Records ({importPreview.length})</h4>
          <table className="w-full text-xs text-left">
            <thead>
              <tr className="text-slate-400 border-b border-slate-100 dark:border-slate-800">
                <th className="py-1">Name</th>
                <th className="py-1">Sex</th>
                <th className="py-1">Program</th>
                <th className="py-1">DOB</th>
              </tr>
            </thead>
            <tbody>
              {importPreview.slice(0, 20).map((u, i) => (
                <tr key={i} className="border-b border-slate-50 dark:border-slate-800">
                  <td className="py-1 text-slate-900 dark:text-white truncate max-w-[100px]">{u.name}</td>
                  <td className="py-1 text-slate-500 truncate max-w-[80px]">{u.sex || '-'}</td>
                  <td className="py-1 text-slate-500 truncate max-w-[100px]">{u.program || '-'}</td>
                  <td className="py-1 text-slate-500 truncate max-w-[80px]">{(u as Student).dateOfBirth || '-'}</td>
                </tr>
              ))}
              {importPreview.length > 20 && (
                <tr><td colSpan={4} className="text-center py-2 text-slate-400 italic">...and {importPreview.length - 20} more</td></tr>
              )}
            </tbody>
          </table>
        </div>
        <div className="p-4 max-h-60 overflow-y-auto bg-red-50/50 dark:bg-red-900/10">
          <h4 className="text-xs font-bold uppercase text-red-500 mb-2">Validation Errors ({importErrors.length})</h4>
          {importErrors.length === 0 ? (
            <p className="text-slate-400 italic text-xs">No errors found.</p>
          ) : (
            <ul className="space-y-1">
              {importErrors.map((err, i) => (
                <li key={i} className="text-xs text-red-600 dark:text-red-400 flex items-start gap-1">
                  <i className="fa-solid fa-triangle-exclamation mt-0.5"></i>
                  {err}
                </li>
              ))}
            </ul>
          )}
        </div>
      </div>
    </Card>
  );
};
