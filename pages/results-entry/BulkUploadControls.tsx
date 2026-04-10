import React, { RefObject } from 'react';
import { Button } from '../../components/ui';

export interface BulkUploadControlsProps {
  selectedBulkCourseId: string;
  selectedFile: File | null;
  setSelectedFile: (file: File | null) => void;
  csvInputRef: RefObject<HTMLInputElement | null>;
  isSaving: boolean;
  handleDownloadTemplate: () => void;
  handleConfirmUpload: () => void;
  handleImportOsceScore: () => void;
  osceImporting: boolean;
  isHODOrAdmin: boolean;
  assessmentComponents: any[];
  setEditingComponents: (comps: any[]) => void;
  setCompWeightError: (err: string | null) => void;
  setShowScoringConfig: (show: boolean) => void;
}

export const BulkUploadControls: React.FC<BulkUploadControlsProps> = ({
  selectedBulkCourseId,
  selectedFile,
  setSelectedFile,
  csvInputRef,
  isSaving,
  handleDownloadTemplate,
  handleConfirmUpload,
  handleImportOsceScore,
  osceImporting,
  isHODOrAdmin,
  assessmentComponents,
  setEditingComponents,
  setCompWeightError,
  setShowScoringConfig,
}) => {
  return (
    <div className="flex items-center gap-2 w-full lg:w-auto flex-wrap">
      <input type="file" ref={csvInputRef} onChange={(e) => e.target.files?.[0] && setSelectedFile(e.target.files[0])} className="hidden" accept=".csv" />
      <Button variant="outline" onClick={() => selectedBulkCourseId && handleDownloadTemplate()} disabled={!selectedBulkCourseId} icon="fa-solid fa-download">Template</Button>
      {!selectedFile ? <Button variant="secondary" onClick={() => selectedBulkCourseId && csvInputRef.current?.click()} disabled={!selectedBulkCourseId} icon="fa-solid fa-upload">Import CSV</Button> :
      <Button variant="primary" onClick={handleConfirmUpload} loading={isSaving} icon="fa-solid fa-check" className="bg-emerald-600 hover:bg-emerald-700">Confirm {selectedFile.name}</Button>}
      <Button
        variant="outline"
        onClick={handleImportOsceScore}
        disabled={!selectedBulkCourseId || osceImporting}
        loading={osceImporting}
        icon="fa-solid fa-stethoscope"
        className="bg-purple-100 dark:bg-purple-900/30 text-purple-700 dark:text-purple-300 border-purple-200 dark:border-purple-800 hover:bg-purple-200 dark:hover:bg-purple-900/50"
        title="Fetch OSCE totals for students in this course"
      >
        Import OSCE Score
      </Button>
      {isHODOrAdmin && selectedBulkCourseId && (
        <Button
          variant="outline"
          onClick={() => { setEditingComponents(assessmentComponents); setCompWeightError(null); setShowScoringConfig(true); }}
          icon="fa-solid fa-sliders"
          className="bg-brand-50 dark:bg-brand-900/20 text-brand-700 dark:text-brand-300 border-brand-200 dark:border-brand-800 hover:bg-brand-100"
          title="Configure assessment component weights for this course"
        >
          Configure Scoring
        </Button>
      )}
    </div>
  );
};
