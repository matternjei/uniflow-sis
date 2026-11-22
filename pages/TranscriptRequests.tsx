
import React, { useState, useEffect, useRef } from 'react';
import { RequestStatus, RequestType, ServiceRequest, RequestTypeConfig } from '../types';
import { useAuth } from '../context/AuthContext';
import {
    createRequest,
    fetchStudentResults,
    checkHoldsForAction,
    fetchRequestTypes,
    subscribeToStudentRequests,
    uploadServiceRequestDocument,
} from '../services/dataService';
import { useToast } from '../components/Toast';
import { PageHeader, Badge, Button, PageLoader, EmptyState, Card, Modal } from '../components/ui';

const FALLBACK_REQUEST_TYPES: RequestTypeConfig[] = [
  {
    id: 'rt_international_transcript',
    name: RequestType.INTERNATIONAL_TRANSCRIPT,
    label: 'International Transcript',
    description: 'Transcript for international use',
    isActive: true,
    createdAt: new Date().toISOString(),
  },
  {
    id: 'rt_local_transcript',
    name: RequestType.LOCAL_TRANSCRIPT,
    label: 'Local Transcript',
    description: 'Transcript for local use',
    isActive: true,
    createdAt: new Date().toISOString(),
  },
  {
    id: 'rt_recommendation',
    name: RequestType.RECOMMENDATION,
    label: 'Verification Letter',
    description: 'Certificate of completion or verification letter',
    isActive: true,
    createdAt: new Date().toISOString(),
  },
  {
    id: 'rt_english_proficiency',
    name: RequestType.ENGLISH_PROFICIENCY,
    label: 'English Proficiency',
    description: 'English proficiency certificate',
    isActive: true,
    createdAt: new Date().toISOString(),
  },
];

const TranscriptRequests: React.FC = () => {
  const { user } = useAuth();
  const { showToast } = useToast();
  const [requests, setRequests] = useState<ServiceRequest[]>([]);
  const [showNewModal, setShowNewModal] = useState(false);
  const [newRequestType, setNewRequestType] = useState<string>(RequestType.INTERNATIONAL_TRANSCRIPT);
  const [notes, setNotes] = useState('');
  const [loading, setLoading] = useState(true);
  const [dynamicTypes, setDynamicTypes] = useState<RequestTypeConfig[]>([]);
  const [processing, setProcessing] = useState(false);
  const [selectedFile, setSelectedFile] = useState<File | null>(null);
  const [uploadProgress, setUploadProgress] = useState<number>(0);
  const [uploadError, setUploadError] = useState<string>('');
  const fileInputRef = useRef<HTMLInputElement>(null);

  useEffect(() => {
    if (!user) return;

    // Use Real-time listener
    const unsubscribe = subscribeToStudentRequests(user.id, (data) => {
      setRequests(data);
      setLoading(false);
    });

    fetchRequestTypes().then(rts => setDynamicTypes(rts));

    return () => unsubscribe();
  }, [user]);

  const getStatusBadge = (status: RequestStatus) => {
    switch (status) {
      case RequestStatus.READY: return 'bg-emerald-100 text-emerald-700 dark:bg-emerald-900/30 dark:text-emerald-400';
      case RequestStatus.PROCESSING: return 'bg-blue-100 text-blue-700 dark:bg-blue-900/30 dark:text-blue-400';
      case RequestStatus.REJECTED: return 'bg-red-100 text-red-700 dark:bg-red-900/30 dark:text-red-400';
      default: return 'bg-slate-100 text-slate-700 dark:bg-slate-700 dark:text-slate-400';
    }
  };

  const requestTypeOptions = dynamicTypes.length > 0
    ? dynamicTypes.filter(rt => rt.isActive)
    : FALLBACK_REQUEST_TYPES;

  const getRequestTypeLabel = (type: string) =>
    requestTypeOptions.find(rt => rt.name === type)?.label || type.replace(/_/g, ' ');

  const handleDownload = async (req: ServiceRequest) => {
    if (req.documentUrl) {
      window.open(req.documentUrl, '_blank', 'noopener,noreferrer');
      return;
    }
    try {
      const results = await fetchStudentResults(req.studentId);
      const published = results.filter(r => r.status === 'PUBLISHED' || r.status === 'APPROVED');
      const header = 'Student ID,Course Code,Grade,Score,Semester ID,Status\n';
      const rows = published.map(r =>
        `${r.studentId},${r.courseCode},${r.grade},${r.score},${r.semesterId || ''},${r.status}`
      ).join('\n');
      const blob = new Blob([header + rows], { type: 'text/csv' });
      const url = URL.createObjectURL(blob);
      const a = document.createElement('a');
      a.href = url;
      a.download = `transcript_${req.studentId}.csv`;
      document.body.appendChild(a);
      a.click();
      document.body.removeChild(a);
      URL.revokeObjectURL(url);
    } catch (e) {
      console.error('Download failed', e);
    }
  };

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!user) return;

    // Check for active holds that block transcript requests
    const holdCheck = await checkHoldsForAction(user.id, 'TRANSCRIPT');
    if (holdCheck.blocked) {
      const holdTypes = holdCheck.holds.map(h => h.type).join(', ');
      showToast(`Request blocked by active hold (${holdTypes}). Contact the registrar's office.`, 'warning');
      return;
    }

    setProcessing(true);
    setUploadError('');
    const requestId = `req_${Date.now()}`;

    let documentUrl: string | undefined;
    // If a file is attached, upload it before creating the Firestore document
    if (selectedFile) {
      setUploadProgress(10);
      try {
        documentUrl = await uploadServiceRequestDocument(requestId, selectedFile);
        setUploadProgress(100);
      } catch (uploadErr: any) {
        setUploadError(uploadErr.message || 'File upload failed.');
        setProcessing(false);
        setUploadProgress(0);
        return;
      }
    }

    const newRequest: ServiceRequest & { studentName: string; department: string } = {
      id: requestId,
      studentId: user.id,
      studentName: user.name,
      department: user.department || 'General',
      type: newRequestType,
      status: RequestStatus.PENDING,
      dateRequested: new Date().toISOString(),
      notes: notes,
      ...(documentUrl ? { documentUrl, uploadedAt: new Date().toISOString() } : {}),
    };

    try {
      await createRequest(newRequest);
      // No need to manually update state, the listener will catch it
      setShowNewModal(false);
      setNotes('');
      setSelectedFile(null);
      setUploadProgress(0);
      if (fileInputRef.current) fileInputRef.current.value = '';
    } catch (error) {
      console.error("Failed to submit request", error);
      showToast(error instanceof Error ? error.message : "Failed to submit request. Please try again.", 'error');
    } finally {
      setProcessing(false);
    }
  };

  return (
    <div className="space-y-6">
      <PageHeader
        title="Document Requests"
        subtitle="Manage transcripts and official letters."
        actions={
          <Button
            variant="primary"
            size="sm"
            icon={<i className="fa-solid fa-plus"></i>}
            onClick={() => setShowNewModal(true)}
          >
            <span className="hidden sm:inline">New Request</span>
          </Button>
        }
      />

      <Card padding="none">
        {loading ? (
          <PageLoader />
        ) : requests.length === 0 ? (
          <EmptyState
            icon={<i className="fa-regular fa-folder-open text-2xl text-slate-400"></i>}
            title="No requests found"
            description="Start a new request to get your documents."
          />
        ) : (
          <div className="overflow-x-auto">
            <table className="w-full text-left text-sm">
              <thead className="bg-slate-50 dark:bg-slate-900/50 text-slate-500 dark:text-slate-400 font-medium">
                <tr>
                  <th className="px-6 py-4">Request Type</th>
                  <th className="px-6 py-4">Date</th>
                  <th className="px-6 py-4">Notes / Reason</th>
                  <th className="px-6 py-4">Status</th>
                  <th className="px-6 py-4 text-right">Action</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-100 dark:divide-slate-700">
                {requests.map((req) => (
                  <tr key={req.id} className="hover:bg-slate-50 dark:hover:bg-slate-800/50 transition-colors">
                    <td className="px-6 py-4 font-medium text-slate-900 dark:text-white">
                      {getRequestTypeLabel(req.type)}
                    </td>
                    <td className="px-6 py-4 text-slate-600 dark:text-slate-400">
                      {new Date(req.dateRequested).toLocaleDateString()}
                    </td>
                    <td className={`px-6 py-4 text-slate-500 max-w-xs ${req.status === RequestStatus.REJECTED ? 'whitespace-pre-wrap' : 'truncate'}`}>
                      {req.status === RequestStatus.REJECTED && req.rejectionReason
                        ? `Rejection reason: ${req.rejectionReason}`
                        : req.notes || '-'}
                    </td>
                    <td className="px-6 py-4">
                      <Badge
                        size="sm"
                        variant={
                          req.status === RequestStatus.READY ? 'success'
                          : req.status === RequestStatus.PROCESSING ? 'info'
                          : req.status === RequestStatus.REJECTED ? 'danger'
                          : 'neutral'
                        }
                      >
                        {req.status}
                      </Badge>
                    </td>
                    <td className="px-6 py-4 text-right">
                      {req.status === RequestStatus.READY && (
                        <Button
                          variant="ghost"
                          size="sm"
                          icon={<i className={`fa-solid ${req.documentUrl ? 'fa-arrow-up-right-from-square' : 'fa-download'}`}></i>}
                          onClick={() => handleDownload(req)}
                          className="ml-auto"
                        >
                          {req.documentUrl ? 'Open' : 'Download'}
                        </Button>
                      )}
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
      </Card>

      {/* New Request Modal */}
      <Modal
        isOpen={showNewModal}
        onClose={() => setShowNewModal(false)}
        title="New Service Request"
        size="md"
      >
            <form onSubmit={handleSubmit} className="p-6 space-y-4">
              <div>
                <label className="block text-sm font-medium text-slate-700 dark:text-slate-300 mb-2">
                  Document Type
                </label>
                <div className="grid grid-cols-1 gap-2">
                  {requestTypeOptions.map((type) => (
                    <label
                      key={type.name}
                      className={`flex items-center p-3 rounded-lg border cursor-pointer transition-all ${
                        newRequestType === type.name
                          ? 'border-brand-500 bg-brand-50 dark:bg-brand-900/20 ring-1 ring-brand-500'
                          : 'border-slate-200 dark:border-slate-700 hover:bg-slate-50 dark:hover:bg-slate-800'
                      }`}
                    >
                      <input
                        type="radio"
                        name="type"
                        value={type.name}
                        checked={newRequestType === type.name}
                        onChange={() => setNewRequestType(type.name)}
                        className="hidden"
                      />
                      <div className="flex-1">
                        <span className="block font-medium text-slate-900 dark:text-white">
                          {type.label}
                        </span>
                      </div>
                      {newRequestType === type.name && <i className="fa-solid fa-check text-brand-600"></i>}
                    </label>
                  ))}
                </div>
              </div>

              <div>
                <label className="block text-sm font-medium text-slate-700 dark:text-slate-300 mb-2">
                  Notes / Purpose
                </label>
                <textarea 
                  value={notes}
                  onChange={(e) => setNotes(e.target.value)}
                  className="w-full px-4 py-3 rounded-lg border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-800 focus:outline-none focus:ring-2 focus:ring-brand-500 dark:text-white"
                  rows={3}
                  placeholder="E.g. For visa application..."
                />
              </div>

              {/* Supporting Document Upload */}
              <div>
                <label className="block text-sm font-medium text-slate-700 dark:text-slate-300 mb-2">
                  Supporting Document <span className="text-slate-400 font-normal">(optional — PDF or image, max 10 MB)</span>
                </label>
                <input
                  ref={fileInputRef}
                  type="file"
                  accept="application/pdf,image/*"
                  onChange={(e) => {
                    setSelectedFile(e.target.files?.[0] ?? null);
                    setUploadError('');
                    setUploadProgress(0);
                  }}
                  className="w-full text-sm text-slate-500 dark:text-slate-400 file:mr-4 file:py-2 file:px-4 file:rounded-lg file:border-0 file:text-sm file:font-medium file:bg-brand-50 file:text-brand-700 hover:file:bg-brand-100 dark:file:bg-slate-700 dark:file:text-slate-300"
                />
                {selectedFile && (
                  <p className="mt-1 text-xs text-slate-500">
                    Selected: {selectedFile.name} ({(selectedFile.size / 1024).toFixed(0)} KB)
                  </p>
                )}
                {uploadProgress > 0 && uploadProgress < 100 && (
                  <div className="mt-2 h-1.5 bg-slate-200 rounded-full overflow-hidden">
                    <div
                      className="h-full bg-brand-600 transition-all"
                      style={{ width: `${uploadProgress}%` }}
                    />
                  </div>
                )}
                {uploadError && (
                  <p role="alert" className="mt-1 text-xs text-red-600 dark:text-red-400">{uploadError}</p>
                )}
              </div>

              <div className="pt-4 flex gap-3">
                <Button
                  type="button"
                  variant="secondary"
                  onClick={() => setShowNewModal(false)}
                  className="flex-1"
                >
                  Cancel
                </Button>
                <Button
                  type="submit"
                  variant="primary"
                  disabled={processing}
                  loading={processing}
                  className="flex-1"
                >
                  {processing && selectedFile ? 'Uploading…' : 'Submit Request'}
                </Button>
              </div>
            </form>
      </Modal>
    </div>
  );
};

export default TranscriptRequests;
