
import React, { useState, useEffect, useRef } from 'react';
import { useAuth } from '../context/AuthContext';
import { UserRole, RequestStatus, RequestType, ServiceRequest, RequestTypeConfig } from '../types';
import { Navigate } from 'react-router-dom';
import { PageHeader, Badge, Button, Card, Modal, Tabs, EmptyState, ConfirmDialog } from '../components/ui';
import {
    createRequest,
    updateRequestDocument,
    updateRequestStatus,
    fetchRequestTypes,
    saveRequestType,
    searchStudents,
    subscribeToAllRequests,
    uploadServiceRequestDocument,
} from '../services/dataService';
import { useToast } from '../components/Toast';

type RequestTab = 'CURRENT' | 'ALUMNI';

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

// Extended type to handle optional display fields if needed from mocks
type ExtendedServiceRequest = ServiceRequest & {
  studentName?: string;
  department?: string;
  studentStatus?: string;
}

const RequestManagement: React.FC = () => {
  const { user } = useAuth();
  const { showToast } = useToast();
  const [searchTerm, setSearchTerm] = useState('');
  
  // Initialize state
  const [requests, setRequests] = useState<ExtendedServiceRequest[]>([]);
  const [loading, setLoading] = useState(true);

  const [activeTab, setActiveTab] = useState<RequestTab>('CURRENT');
  const [pendingAction, setPendingAction] = useState<(() => void) | null>(null);
  const [confirmConfig, setConfirmConfig] = useState<{title: string; message: string; variant: 'danger' | 'warning' | 'info'} | null>(null);
  const [filterStatus, setFilterStatus] = useState<string>('ALL');
  const [filterType, setFilterType] = useState<string>('ALL');
  const [uploadingId, setUploadingId] = useState<string | null>(null);
  const [uploadProgress, setUploadProgress] = useState<number | null>(null);

  // Dynamic request types
  const [requestTypes, setRequestTypes] = useState<RequestTypeConfig[]>([]);

  // Create request modal
  const [showCreateModal, setShowCreateModal] = useState(false);
  const [createStudentSearch, setCreateStudentSearch] = useState('');
  const [createSearchResults, setCreateSearchResults] = useState<any[]>([]);
  const [createSelectedStudent, setCreateSelectedStudent] = useState<any | null>(null);
  const [createType, setCreateType] = useState('');
  const [createNotes, setCreateNotes] = useState('');
  const [creating, setCreating] = useState(false);
  const [createSearching, setCreateSearching] = useState(false);
  const [rejectTarget, setRejectTarget] = useState<ExtendedServiceRequest | null>(null);
  const [rejectReason, setRejectReason] = useState('');
  const [rejecting, setRejecting] = useState(false);

  // Request type management
  const [showTypeModal, setShowTypeModal] = useState(false);
  const [newTypeName, setNewTypeName] = useState('');
  const [newTypeLabel, setNewTypeLabel] = useState('');
  const [newTypeDesc, setNewTypeDesc] = useState('');
  const [typeSaving, setTypeSaving] = useState(false);
  const [uploadError, setUploadError] = useState<string | null>(null);

  const fileInputRef = useRef<HTMLInputElement>(null);
  
  // Load Requests from Firebase Realtime Subscription
  useEffect(() => {
    if (!user) return;

    const unsubscribe = subscribeToAllRequests((data) => {
      setRequests(data as ExtendedServiceRequest[]);
      setLoading(false);
    });

    // Load dynamic request types
    fetchRequestTypes().then(rts => setRequestTypes(rts));

    return () => unsubscribe();
  }, [user]);

  // Security Check
  if (user?.role !== UserRole.HOD && user?.role !== UserRole.ADMIN) {
    return <Navigate to="/" replace />;
  }

  const isAlumniRequest = (req: ExtendedServiceRequest) =>
    Boolean(req.isAlumniRequest) || req.studentStatus === 'Alumni';

  // Filter Logic
  const filteredRequests = requests.filter((req) => {
    // 0. Tab filter
    const alumniRequest = isAlumniRequest(req);
    if (activeTab === 'ALUMNI' && !alumniRequest) return false;
    if (activeTab === 'CURRENT' && alumniRequest) return false;

    // 1. Role Check: HOD sees only their dept, Admin sees all
    if (user.role === UserRole.HOD) {
         const reqDept = (req.department || '').trim().toLowerCase();
         const userDept = (user.department || '').trim().toLowerCase();
         if (!reqDept || !userDept || reqDept !== userDept) {
             return false;
         }
    }
    // 2. Status Check
    if (filterStatus !== 'ALL' && req.status !== filterStatus) return false;
    // 3. Type Check
    if (filterType !== 'ALL' && req.type !== filterType) return false;

    // 4. Search Term Check
    if (searchTerm) {
        const lowerTerm = searchTerm.toLowerCase();
        const matchesStudent = req.studentName?.toLowerCase().includes(lowerTerm) || false;
        const matchesId = req.studentId?.toLowerCase().includes(lowerTerm) || false;
        const matchesReqId = req.id?.toLowerCase().includes(lowerTerm) || false;

        if (!matchesStudent && !matchesId && !matchesReqId) return false;
    }

    return true;
  });

  const alumniCount = requests.filter(isAlumniRequest).length;
  const currentCount = requests.filter(r => !isAlumniRequest(r)).length;

  const getStatusBadgeVariant = (status: RequestStatus): 'success' | 'info' | 'danger' | 'warning' => {
    switch (status) {
      case RequestStatus.READY: return 'success';
      case RequestStatus.PROCESSING: return 'info';
      case RequestStatus.REJECTED: return 'danger';
      default: return 'warning';
    }
  };

  const handleUpdateStatus = async (id: string, newStatus: RequestStatus) => {
    try {
      await updateRequestStatus(id, newStatus);
      // No manual state update needed, listener handles it
    } catch (error) {
      showToast("Failed to update status.", 'error');
    }
  };

  const requestTypeOptions = requestTypes.length > 0
    ? requestTypes.filter(rt => rt.isActive)
    : FALLBACK_REQUEST_TYPES;

  const getRequestTypeLabel = (type: string) =>
    requestTypeOptions.find(rt => rt.name === type)?.label || type.replace(/_/g, ' ');

  const handleRejectRequest = async () => {
    if (!rejectTarget || !rejectReason.trim()) return;
    setRejecting(true);
    try {
      await updateRequestStatus(String(rejectTarget.id), RequestStatus.REJECTED, undefined, rejectReason.trim());
      setRejectTarget(null);
      setRejectReason('');
      showToast('Request rejected with reason.', 'success');
    } catch (error) {
      showToast("Failed to reject request.", 'error');
    } finally {
      setRejecting(false);
    }
  };

  const triggerFileUpload = (id: string) => {
    setUploadingId(id);
    setTimeout(() => {
        if (fileInputRef.current) {
            fileInputRef.current.click();
        }
    }, 50);
  };

  const handleFileChange = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    if (file && uploadingId) {
        setUploadError(null);
        setUploadProgress(0);
        try {
            // Upload to Firebase Storage and get a real download URL
            setUploadProgress(30);
            const downloadUrl = await uploadServiceRequestDocument(uploadingId, file);
            setUploadProgress(80);
            await updateRequestDocument(uploadingId, downloadUrl);
            setUploadProgress(100);
        } catch (error) {
            console.error("Document upload failed:", error);
            setUploadError(error instanceof Error ? error.message : "Failed to upload document.");
        } finally {
            setUploadingId(null);
            setUploadProgress(null);
            if (fileInputRef.current) fileInputRef.current.value = '';
        }
    }
  };

  const handleRecallDocument = (id: string) => {
    setPendingAction(() => async () => {
      try {
          await updateRequestStatus(id, RequestStatus.PROCESSING);
      } catch (error) {
          showToast("Failed to recall document.", 'error');
      }
    });
    setConfirmConfig({ title: 'Recall Document', message: 'This will revert the status to PROCESSING and remove the uploaded file.', variant: 'warning' });
  };

  const formatTimestamp = (isoString?: string) => {
      if (!isoString) return '-';
      const date = new Date(isoString);
      return date.toLocaleString('en-GB', { day: 'numeric', month: 'short', hour: '2-digit', minute: '2-digit' });
  };

  const handleCreateStudentSearch = async () => {
    if (!createStudentSearch.trim()) return;
    setCreateSearching(true);
    try {
      const results = await searchStudents(createStudentSearch.trim());
      setCreateSearchResults(results.slice(0, 8));
    } catch { /* silent */ }
    finally { setCreateSearching(false); }
  };

  const handleCreateRequest = async () => {
    if (!createSelectedStudent || !createType) return;
    setCreating(true);
    try {
      const isAlumni = createSelectedStudent.status === 'Alumni';
      const req: ExtendedServiceRequest = {
        id: `req_${Date.now()}_${createSelectedStudent.id}`,
        studentId: createSelectedStudent.id,
        studentName: createSelectedStudent.name,
        department: createSelectedStudent.department || '',
        type: createType as RequestType,
        status: RequestStatus.PENDING,
        dateRequested: new Date().toISOString(),
        notes: createNotes || `Created by ${user!.name}`,
        isAlumniRequest: isAlumni,
      };
      await createRequest(req);
      showToast('Request created successfully.', 'success');
      setShowCreateModal(false);
      setCreateSelectedStudent(null);
      setCreateStudentSearch('');
      setCreateSearchResults([]);
      setCreateType('');
      setCreateNotes('');
    } catch (error) {
      showToast(error instanceof Error ? error.message : 'Failed to create request.', 'error');
    } finally {
      setCreating(false);
    }
  };

  const handleAddRequestType = async () => {
    if (!newTypeName.trim() || !newTypeLabel.trim()) {
      showToast('Name and label are required.', 'warning');
      return;
    }
    setTypeSaving(true);
    try {
      const rt: RequestTypeConfig = {
        id: `rt_${newTypeName.trim().toLowerCase().replace(/\s+/g, '_')}`,
        name: newTypeName.trim().toUpperCase().replace(/\s+/g, '_'),
        label: newTypeLabel.trim(),
        description: newTypeDesc.trim(),
        isActive: true,
        createdAt: new Date().toISOString(),
      };
      await saveRequestType(rt);
      setRequestTypes(prev => [...prev, rt]);
      setShowTypeModal(false);
      setNewTypeName('');
      setNewTypeLabel('');
      setNewTypeDesc('');
      showToast('Request type added.', 'success');
    } catch {
      showToast('Failed to add request type.', 'error');
    } finally {
      setTypeSaving(false);
    }
  };

  return (
    <div className="space-y-6">
      <PageHeader
        title="Service Requests"
        subtitle={`${user.role === UserRole.ADMIN ? 'System-wide' : `${user.department} Department`} Request Management`}
        icon="fa-solid fa-file-lines"
        actions={
          <>
            <Button variant="primary" icon="fa-solid fa-plus" onClick={() => setShowCreateModal(true)}>
              Create Request
            </Button>
            {user.role === UserRole.ADMIN && (
              <Button variant="outline" icon="fa-solid fa-gear" onClick={() => setShowTypeModal(true)}>
                Manage Types
              </Button>
            )}
          </>
        }
      />

      {/* Tab switcher */}
      <Tabs
        tabs={[
          { key: 'CURRENT', label: 'Current Students', count: currentCount || undefined },
          { key: 'ALUMNI', label: 'Alumni Requests', count: alumniCount || undefined },
        ]}
        activeKey={activeTab}
        onChange={(key) => setActiveTab(key as RequestTab)}
        variant="pills"
      />

      {/* Hidden File Input for Uploads */}
      <input
        type="file"
        ref={fileInputRef}
        onChange={handleFileChange}
        className="hidden"
        accept="application/pdf,image/*"
        disabled={uploadProgress !== null}
      />
      {uploadProgress !== null && (
          <div className="flex items-center gap-3 px-4 py-2 bg-brand-50 dark:bg-brand-900/20 rounded-lg border border-brand-200 dark:border-brand-800 text-sm text-brand-700 dark:text-brand-400">
              <i className="fa-solid fa-circle-notch fa-spin"></i>
              <span>Uploading… {uploadProgress}%</span>
          </div>
      )}
      {uploadError && (
          <p role="alert" className="text-sm text-red-600 dark:text-red-400 px-1">{uploadError}</p>
      )}

      {/* Filters */}
      <Card padding="sm">
        <div className="flex flex-col md:flex-row gap-4">
          <div className="flex-1 relative">
              <i className="fa-solid fa-magnifying-glass absolute left-3 top-3 text-slate-400"></i>
              <input
                type="text"
                placeholder="Search by name, ID or Request ID..."
                value={searchTerm}
                onChange={(e) => setSearchTerm(e.target.value)}
                className="w-full pl-10 pr-4 py-2 rounded-lg border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-900 dark:text-white focus:outline-none focus:ring-2 focus:ring-brand-500"
              />
          </div>
          <div className="w-full md:w-48">
             <select
                value={filterStatus}
                onChange={(e) => setFilterStatus(e.target.value)}
                className="w-full p-2 rounded-lg border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-900 text-slate-900 dark:text-white"
             >
                 <option value="ALL">All Statuses</option>
                 {Object.values(RequestStatus).map(s => <option key={s} value={s}>{s}</option>)}
             </select>
          </div>
          <div className="w-full md:w-48">
             <select
                value={filterType}
                onChange={(e) => setFilterType(e.target.value)}
                className="w-full p-2 rounded-lg border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-900 text-slate-900 dark:text-white"
             >
                 <option value="ALL">All Types</option>
                 {requestTypeOptions.map(rt => <option key={rt.id} value={rt.name}>{rt.label}</option>)}
             </select>
          </div>
        </div>
      </Card>

      <Card padding="none">
        {loading ? (
            <div className="p-12 text-center text-slate-500">
                <i className="fa-solid fa-circle-notch fa-spin text-2xl mb-3 text-brand-600"></i>
                <p>Loading requests...</p>
            </div>
        ) : filteredRequests.length === 0 ? (
          <EmptyState
            icon="fa-regular fa-folder-open"
            title="No Requests Found"
            description="No requests found matching your filters."
          />
        ) : (
          <div className="overflow-x-auto">
            <table className="w-full text-left text-sm">
              <thead className="bg-slate-50 dark:bg-slate-900/50 text-slate-500 dark:text-slate-400 font-medium">
                <tr>
                  <th className="px-6 py-4">Req ID</th>
                  <th className="px-6 py-4">Student</th>
                  <th className="px-6 py-4">Department</th>
                  <th className="px-6 py-4">Type</th>
                  <th className="px-6 py-4">Date</th>
                  <th className="px-6 py-4">Status</th>
                  <th className="px-6 py-4 text-right">Actions</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-100 dark:divide-slate-700">
                {filteredRequests.map((req) => (
                  <tr key={req.id} className="hover:bg-slate-50 dark:hover:bg-slate-800/50 transition">
                    <td className="px-6 py-4 font-mono text-xs text-slate-500">{req.id}</td>
                    <td className="px-6 py-4">
                        <div className="font-bold text-slate-900 dark:text-white">{req.studentName || 'Unknown'}</div>
                        <div className="text-xs text-slate-500">{req.studentId}</div>
                    </td>
                    <td className="px-6 py-4 text-slate-600 dark:text-slate-400">
                        {req.department || '-'}
                    </td>
                    <td className="px-6 py-4 font-medium text-slate-900 dark:text-white">
                        {getRequestTypeLabel(req.type)}
                        {req.notes && (
                            <div className="text-xs text-slate-500 mt-1 max-w-[150px] truncate" title={req.notes}>
                                "{req.notes}"
                            </div>
                        )}
                        {req.status === RequestStatus.REJECTED && req.rejectionReason && (
                            <div className="text-xs text-red-600 dark:text-red-400 mt-1 max-w-[180px] whitespace-pre-wrap">
                                {req.rejectionReason}
                            </div>
                        )}
                        {req.uploadedAt && (
                            <div className="text-[10px] text-emerald-600 dark:text-emerald-400 mt-1 flex items-center gap-1">
                                <i className="fa-solid fa-cloud-arrow-up"></i>
                                {formatTimestamp(req.uploadedAt)}
                            </div>
                        )}
                    </td>
                    <td className="px-6 py-4 text-slate-600 dark:text-slate-400">
                        {new Date(req.dateRequested).toLocaleDateString()}
                    </td>
                    <td className="px-6 py-4">
                      <Badge variant={getStatusBadgeVariant(req.status)}>
                        {req.status}
                      </Badge>
                    </td>
                    <td className="px-6 py-4 text-right">
                       {req.status === RequestStatus.PENDING ? (
                           <div className="flex justify-end gap-2">
                               <Button
                                  variant="ghost"
                                  size="sm"
                                  onClick={() => handleUpdateStatus(req.id, RequestStatus.PROCESSING)}
                                  className="bg-blue-50 text-blue-600 hover:bg-blue-100"
                                >
                                   Process
                                </Button>
                                <Button
                                  variant="ghost"
                                  size="sm"
                                  onClick={() => {
                                    setRejectTarget(req);
                                    setRejectReason('');
                                  }}
                                  className="bg-red-50 text-red-600 hover:bg-red-100"
                                >
                                   Reject
                                </Button>
                           </div>
                       ) : req.status === RequestStatus.PROCESSING ? (
                           <div className="flex justify-end gap-2">
                                <Button
                                  variant="ghost"
                                  size="sm"
                                  icon={uploadingId === req.id ? 'fa-solid fa-spinner fa-spin' : 'fa-solid fa-upload'}
                                  onClick={() => triggerFileUpload(req.id)}
                                  className="bg-brand-50 text-brand-600 hover:bg-brand-100"
                                >
                                   Upload
                                </Button>
                           </div>
                       ) : req.status === RequestStatus.READY ? (
                           <div className="flex justify-end gap-2 items-center">
                               <Badge variant="success" className="hidden md:inline-flex mr-2">
                                   <i className="fa-solid fa-check mr-1"></i> Fulfilled
                               </Badge>
                               <Button
                                  variant="outline"
                                  size="sm"
                                  icon="fa-solid fa-rotate-left"
                                  onClick={(e) => {
                                      e.stopPropagation();
                                      handleRecallDocument(req.id);
                                  }}
                                  title="Recall uploaded document"
                                  className="text-amber-600 border-amber-200 hover:bg-amber-50"
                                >
                                   Recall
                                </Button>
                           </div>
                       ) : (
                           <span className="text-slate-400 text-xs italic">Closed</span>
                       )}
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
      </Card>

      {/* CREATE REQUEST MODAL */}
      <Modal
        isOpen={showCreateModal}
        onClose={() => setShowCreateModal(false)}
        title="Create Service Request"
        size="md"
        footer={
          <>
            <Button variant="secondary" onClick={() => setShowCreateModal(false)}>Cancel</Button>
            <Button variant="primary" onClick={handleCreateRequest} disabled={!createSelectedStudent || !createType} loading={creating}>
              {creating ? 'Creating...' : 'Create Request'}
            </Button>
          </>
        }
      >
        <div className="space-y-4">
          {/* Student Search */}
          {!createSelectedStudent ? (
            <div>
              <label className="block text-xs font-bold text-slate-500 uppercase mb-1">Search Student</label>
              <div className="flex gap-2">
                <input
                  value={createStudentSearch}
                  onChange={e => setCreateStudentSearch(e.target.value)}
                  onKeyDown={e => e.key === 'Enter' && handleCreateStudentSearch()}
                  placeholder="Name or Student ID"
                  className="flex-1 px-3 py-2 rounded-lg border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-800 text-slate-900 dark:text-white text-sm"
                />
                <Button variant="primary" size="sm" onClick={handleCreateStudentSearch} loading={createSearching} icon="fa-solid fa-search" />
              </div>
              {createSearchResults.length > 0 && (
                <div className="mt-2 max-h-40 overflow-y-auto border border-slate-200 dark:border-slate-700 rounded-lg divide-y divide-slate-100 dark:divide-slate-800">
                  {createSearchResults.map((s: any) => (
                    <button key={s.id} onClick={() => { setCreateSelectedStudent(s); setCreateSearchResults([]); }} className="w-full text-left px-3 py-2 text-sm hover:bg-slate-50 dark:hover:bg-slate-800 transition">
                      <span className="font-medium text-slate-900 dark:text-white">{s.name}</span>
                      <span className="ml-2 text-xs text-slate-400">{s.studentId || s.id}</span>
                      {s.status === 'Alumni' && <Badge variant="info" className="ml-2">Alumni</Badge>}
                    </button>
                  ))}
                </div>
              )}
            </div>
          ) : (
            <div className="flex items-center justify-between p-3 bg-brand-50 dark:bg-brand-900/20 rounded-lg border border-brand-200 dark:border-brand-800">
              <div>
                <p className="font-medium text-slate-900 dark:text-white text-sm">{createSelectedStudent.name}</p>
                <p className="text-xs text-slate-500">{createSelectedStudent.studentId || createSelectedStudent.id}{createSelectedStudent.status === 'Alumni' ? ' (Alumni)' : ''}</p>
              </div>
              <Button variant="ghost" size="sm" icon="fa-solid fa-xmark" onClick={() => setCreateSelectedStudent(null)} className="text-slate-400 hover:text-red-500" />
            </div>
          )}
          {/* Request Type */}
          <div>
            <label className="block text-xs font-bold text-slate-500 uppercase mb-1">Request Type</label>
            <select value={createType} onChange={e => setCreateType(e.target.value)} className="w-full px-3 py-2 rounded-lg border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-800 text-slate-900 dark:text-white text-sm">
              <option value="">-- Select Type --</option>
              {requestTypeOptions.map(rt => <option key={rt.id} value={rt.name}>{rt.label}</option>)}
            </select>
          </div>
          {/* Notes */}
          <div>
            <label className="block text-xs font-bold text-slate-500 uppercase mb-1">Notes (optional)</label>
            <textarea value={createNotes} onChange={e => setCreateNotes(e.target.value)} rows={2} placeholder="Additional notes..." className="w-full px-3 py-2 rounded-lg border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-800 text-slate-900 dark:text-white text-sm resize-none" />
          </div>
        </div>
      </Modal>

      {/* REJECT REQUEST MODAL */}
      <Modal
        isOpen={!!rejectTarget}
        onClose={() => {
          if (!rejecting) {
            setRejectTarget(null);
            setRejectReason('');
          }
        }}
        title="Reject Request"
        size="md"
        footer={
          <>
            <Button
              variant="secondary"
              onClick={() => {
                setRejectTarget(null);
                setRejectReason('');
              }}
              disabled={rejecting}
            >
              Cancel
            </Button>
            <Button
              variant="danger"
              onClick={handleRejectRequest}
              disabled={!rejectReason.trim()}
              loading={rejecting}
            >
              Reject Request
            </Button>
          </>
        }
      >
        <div className="space-y-3">
          <p className="text-sm text-slate-600 dark:text-slate-400">
            Provide the reason the student or alumnus will see on their request.
          </p>
          {rejectTarget && (
            <div className="rounded-lg border border-slate-200 dark:border-slate-700 p-3 text-sm">
              <p className="font-medium text-slate-900 dark:text-white">{rejectTarget.studentName || rejectTarget.studentId || 'Selected request'}</p>
              <p className="text-xs text-slate-500">{getRequestTypeLabel(rejectTarget.type)}</p>
            </div>
          )}
          <textarea
            value={rejectReason}
            onChange={(e) => setRejectReason(e.target.value)}
            rows={4}
            placeholder="Reason for rejection"
            className="w-full px-3 py-2 rounded-lg border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-800 text-slate-900 dark:text-white text-sm resize-none"
          />
        </div>
      </Modal>

      {/* MANAGE REQUEST TYPES MODAL */}
      <Modal
        isOpen={showTypeModal}
        onClose={() => setShowTypeModal(false)}
        title="Request Types"
        size="md"
        footer={
          <>
            <Button variant="secondary" onClick={() => setShowTypeModal(false)}>Close</Button>
            <Button variant="primary" onClick={handleAddRequestType} loading={typeSaving}>
              {typeSaving ? 'Saving...' : 'Add Type'}
            </Button>
          </>
        }
      >
        <div className="space-y-2 mb-4">
          {requestTypes.map(rt => (
            <div key={rt.id} className="flex items-center justify-between p-3 bg-slate-50 dark:bg-slate-800 rounded-lg border border-slate-200 dark:border-slate-700">
              <div>
                <p className="text-sm font-medium text-slate-900 dark:text-white">{rt.label}</p>
                <p className="text-xs text-slate-400">{rt.name}{rt.description ? ` — ${rt.description}` : ''}</p>
              </div>
              <Badge variant={rt.isActive ? 'success' : 'danger'}>
                {rt.isActive ? 'Active' : 'Inactive'}
              </Badge>
            </div>
          ))}
        </div>
        <div className="border-t border-slate-200 dark:border-slate-700 pt-4 space-y-3">
          <p className="text-xs font-bold text-slate-500 uppercase">Add New Type</p>
          <div className="grid grid-cols-2 gap-2">
            <input value={newTypeName} onChange={e => setNewTypeName(e.target.value)} placeholder="Name (e.g. CURRICULUM)" className="px-3 py-2 rounded-lg border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-800 text-slate-900 dark:text-white text-xs font-mono" />
            <input value={newTypeLabel} onChange={e => setNewTypeLabel(e.target.value)} placeholder="Label (e.g. Curriculum Request)" className="px-3 py-2 rounded-lg border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-800 text-slate-900 dark:text-white text-xs" />
          </div>
          <input value={newTypeDesc} onChange={e => setNewTypeDesc(e.target.value)} placeholder="Description (optional)" className="w-full px-3 py-2 rounded-lg border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-800 text-slate-900 dark:text-white text-xs" />
        </div>
      </Modal>
      <ConfirmDialog
        isOpen={!!confirmConfig}
        onConfirm={() => { pendingAction?.(); setPendingAction(null); setConfirmConfig(null); }}
        onCancel={() => { setPendingAction(null); setConfirmConfig(null); }}
        title={confirmConfig?.title || ''}
        message={confirmConfig?.message || ''}
        variant={confirmConfig?.variant || 'warning'}
        confirmLabel="Confirm"
      />
    </div>
  );
};

export default RequestManagement;
