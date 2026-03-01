
import React, { useState, useEffect, useRef } from 'react';
import { RequestStatus, RequestType, ServiceRequest, RequestTypeConfig } from '../types';
import { useAuth } from '../context/AuthContext';
import { createRequest, subscribeToStudentRequests, fetchStudentResults, checkHoldsForAction, uploadServiceRequestDocument, fetchRequestTypes } from '../services/firebaseService';
import { useToast } from '../components/Toast';

const TranscriptRequests: React.FC = () => {
  const { user } = useAuth();
  const { showToast } = useToast();
  const [requests, setRequests] = useState<ServiceRequest[]>([]);
  const [showNewModal, setShowNewModal] = useState(false);
  const [newRequestType, setNewRequestType] = useState<string>(RequestType.TRANSCRIPT);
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

  const handleDownload = async (req: ServiceRequest) => {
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
      showToast("Failed to submit request. Please try again.", 'error');
    } finally {
      setProcessing(false);
    }
  };

  return (
    <div className="space-y-6">
      <div className="flex items-center justify-between">
        <div>
          <h1 className="text-2xl font-bold text-slate-900 dark:text-white">Document Requests</h1>
          <p className="text-slate-500">Manage transcripts and official letters.</p>
        </div>
        <button 
          onClick={() => setShowNewModal(true)}
          className="px-4 py-2 bg-brand-600 text-white rounded-lg hover:bg-brand-700 transition shadow-sm flex items-center gap-2"
        >
          <i className="fa-solid fa-plus"></i>
          <span className="hidden sm:inline">New Request</span>
        </button>
      </div>

      <div className="bg-white dark:bg-slate-800 rounded-xl shadow-sm border border-slate-100 dark:border-slate-700 overflow-hidden">
        {loading ? (
          <div className="p-12 text-center text-slate-500">
             <i className="fa-solid fa-circle-notch fa-spin text-2xl mb-3 text-brand-600"></i>
             <p>Loading your requests...</p>
          </div>
        ) : requests.length === 0 ? (
          <div className="p-12 text-center">
            <div className="w-16 h-16 bg-slate-100 dark:bg-slate-700 rounded-full flex items-center justify-center mx-auto mb-4">
              <i className="fa-regular fa-folder-open text-2xl text-slate-400"></i>
            </div>
            <h3 className="text-lg font-medium text-slate-900 dark:text-white">No requests found</h3>
            <p className="text-slate-500">Start a new request to get your documents.</p>
          </div>
        ) : (
          <div className="overflow-x-auto">
            <table className="w-full text-left text-sm">
              <thead className="bg-slate-50 dark:bg-slate-900/50 text-slate-500 dark:text-slate-400 font-medium">
                <tr>
                  <th className="px-6 py-4">Request Type</th>
                  <th className="px-6 py-4">Date</th>
                  <th className="px-6 py-4">Notes</th>
                  <th className="px-6 py-4">Status</th>
                  <th className="px-6 py-4 text-right">Action</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-100 dark:divide-slate-700">
                {requests.map((req) => (
                  <tr key={req.id} className="hover:bg-slate-50 dark:hover:bg-slate-800/50 transition-colors">
                    <td className="px-6 py-4 font-medium text-slate-900 dark:text-white">
                      {req.type.replace(/_/g, ' ')}
                    </td>
                    <td className="px-6 py-4 text-slate-600 dark:text-slate-400">
                      {new Date(req.dateRequested).toLocaleDateString()}
                    </td>
                    <td className="px-6 py-4 text-slate-500 max-w-xs truncate">{req.notes || '-'}</td>
                    <td className="px-6 py-4">
                      <span className={`px-2.5 py-0.5 rounded-full text-xs font-bold uppercase tracking-wide ${getStatusBadge(req.status)}`}>
                        {req.status}
                      </span>
                    </td>
                    <td className="px-6 py-4 text-right">
                      {req.status === RequestStatus.READY && (
                        <button onClick={() => handleDownload(req)} className="text-brand-600 hover:text-brand-800 font-medium flex items-center justify-end gap-1 ml-auto">
                          <i className="fa-solid fa-download"></i> Download
                        </button>
                      )}
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
      </div>

      {/* New Request Modal */}
      {showNewModal && (
        <div className="fixed inset-0 z-50 flex items-center justify-center p-4">
          <div className="absolute inset-0 bg-black/50 backdrop-blur-sm" onClick={() => setShowNewModal(false)} />
          <div className="relative bg-white dark:bg-slate-900 rounded-2xl w-full max-w-lg shadow-2xl overflow-hidden animate-zoom-in">
            <div className="px-6 py-4 border-b border-slate-100 dark:border-slate-800 flex justify-between items-center">
              <h3 className="text-lg font-bold text-slate-900 dark:text-white">New Service Request</h3>
              <button onClick={() => setShowNewModal(false)} className="text-slate-400 hover:text-slate-600">
                <i className="fa-solid fa-xmark text-xl"></i>
              </button>
            </div>
            
            <form onSubmit={handleSubmit} className="p-6 space-y-4">
              <div>
                <label className="block text-sm font-medium text-slate-700 dark:text-slate-300 mb-2">
                  Document Type
                </label>
                <div className="grid grid-cols-1 gap-2">
                  {(dynamicTypes.length > 0 ? dynamicTypes.filter(rt => rt.isActive) : Object.values(RequestType).map(t => ({ name: t, label: t.replace(/_/g, ' ') }))).map((type) => (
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
                  <p className="mt-1 text-xs text-red-600 dark:text-red-400">{uploadError}</p>
                )}
              </div>

              <div className="pt-4 flex gap-3">
                <button
                  type="button"
                  onClick={() => setShowNewModal(false)}
                  className="flex-1 px-4 py-2 text-slate-600 dark:text-slate-300 bg-slate-100 dark:bg-slate-800 rounded-lg hover:bg-slate-200 transition"
                >
                  Cancel
                </button>
                <button
                  type="submit"
                  disabled={processing}
                  className="flex-1 px-4 py-2 text-white bg-brand-600 rounded-lg hover:bg-brand-700 transition flex items-center justify-center gap-2 disabled:opacity-60"
                >
                  {processing && <i className="fa-solid fa-spinner fa-spin"></i>}
                  {processing && selectedFile ? 'Uploading…' : 'Submit Request'}
                </button>
              </div>
            </form>
          </div>
        </div>
      )}
    </div>
  );
};

export default TranscriptRequests;
