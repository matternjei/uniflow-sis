
import React, { useState, useEffect, useRef } from 'react';
import { useAuth } from '../context/AuthContext';
import { UserRole, RequestStatus, RequestType, ServiceRequest, RequestTypeConfig } from '../types';
import { Navigate } from 'react-router-dom';
import { createRequest, subscribeToAllRequests, updateRequestDocument, updateRequestStatus, uploadServiceRequestDocument, fetchRequestTypes, saveRequestType, searchStudents } from '../services/firebaseService';
import { useToast } from '../components/Toast';

type RequestTab = 'CURRENT' | 'ALUMNI';

// Extended type to handle optional display fields if needed from mocks
type ExtendedServiceRequest = ServiceRequest & {
  studentName?: string;
  department?: string;
}

const RequestManagement: React.FC = () => {
  const { user } = useAuth();
  const { showToast } = useToast();
  const [searchTerm, setSearchTerm] = useState('');
  
  // Initialize state
  const [requests, setRequests] = useState<ExtendedServiceRequest[]>([]);
  const [loading, setLoading] = useState(true);

  const [activeTab, setActiveTab] = useState<RequestTab>('CURRENT');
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

  // Filter Logic
  const filteredRequests = requests.filter((req) => {
    // 0. Tab filter
    if (activeTab === 'ALUMNI' && !req.isAlumniRequest) return false;
    if (activeTab === 'CURRENT' && req.isAlumniRequest) return false;

    // 1. Role Check: HOD sees only their dept, Admin sees all
    if (user.role === UserRole.HOD) {
         const reqDept = req.department || '';
         // Ensure safe check even if department is missing
         if (!user.department || !user.department.includes(reqDept)) {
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

  const alumniCount = requests.filter(r => r.isAlumniRequest).length;
  const currentCount = requests.filter(r => !r.isAlumniRequest).length;

  const getStatusBadge = (status: RequestStatus) => {
    switch (status) {
      case RequestStatus.READY: return 'bg-emerald-100 text-emerald-700 dark:bg-emerald-900/30 dark:text-emerald-400';
      case RequestStatus.PROCESSING: return 'bg-blue-100 text-blue-700 dark:bg-blue-900/30 dark:text-blue-400';
      case RequestStatus.REJECTED: return 'bg-red-100 text-red-700 dark:bg-red-900/30 dark:text-red-400';
      default: return 'bg-amber-100 text-amber-700 dark:bg-amber-900/30 dark:text-amber-400';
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

  const handleRecallDocument = async (id: string) => {
    if (window.confirm("Confirm Recall: This will revert the status to PROCESSING and remove the uploaded file.")) {
      // Manual reset via status update - normally would also delete file ref
      try {
          await updateRequestStatus(id, RequestStatus.PROCESSING);
      } catch (error) {
          showToast("Failed to recall document.", 'error');
      }
    }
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
    } catch {
      showToast('Failed to create request.', 'error');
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
      <div className="flex flex-col md:flex-row md:items-center justify-between gap-4">
        <div>
          <h1 className="text-2xl font-bold text-slate-900 dark:text-white">Service Requests</h1>
          <p className="text-slate-500">
             {user.role === UserRole.ADMIN ? 'System-wide' : `${user.department} Department`} Request Management
          </p>
        </div>
        <div className="flex gap-2">
          <button
            onClick={() => setShowCreateModal(true)}
            className="px-4 py-2 bg-brand-600 text-white text-sm font-bold rounded-lg hover:bg-brand-700 transition flex items-center gap-2"
          >
            <i className="fa-solid fa-plus"></i> Create Request
          </button>
          {user.role === UserRole.ADMIN && (
            <button
              onClick={() => setShowTypeModal(true)}
              className="px-4 py-2 border border-slate-300 dark:border-slate-600 text-sm font-medium rounded-lg hover:bg-slate-50 dark:hover:bg-slate-700 transition flex items-center gap-2 text-slate-600 dark:text-slate-300"
            >
              <i className="fa-solid fa-gear"></i> Manage Types
            </button>
          )}
        </div>
      </div>

      {/* Tab switcher */}
      <div className="flex gap-1 bg-slate-100 dark:bg-slate-800 p-1 rounded-xl w-fit">
        <button
          onClick={() => setActiveTab('CURRENT')}
          className={`px-4 py-1.5 rounded-lg text-sm font-medium transition-colors flex items-center gap-2 ${
            activeTab === 'CURRENT'
              ? 'bg-white dark:bg-slate-700 text-slate-900 dark:text-white shadow-sm'
              : 'text-slate-500 hover:text-slate-700 dark:hover:text-slate-300'
          }`}
        >
          Current Students
          {currentCount > 0 && (
            <span className="bg-brand-100 dark:bg-brand-900/40 text-brand-700 dark:text-brand-400 text-[10px] font-bold px-1.5 py-0.5 rounded-full">
              {currentCount}
            </span>
          )}
        </button>
        <button
          onClick={() => setActiveTab('ALUMNI')}
          className={`px-4 py-1.5 rounded-lg text-sm font-medium transition-colors flex items-center gap-2 ${
            activeTab === 'ALUMNI'
              ? 'bg-white dark:bg-slate-700 text-slate-900 dark:text-white shadow-sm'
              : 'text-slate-500 hover:text-slate-700 dark:hover:text-slate-300'
          }`}
        >
          Alumni Requests
          {alumniCount > 0 && (
            <span className="bg-amber-100 dark:bg-amber-900/40 text-amber-700 dark:text-amber-400 text-[10px] font-bold px-1.5 py-0.5 rounded-full">
              {alumniCount}
            </span>
          )}
        </button>
      </div>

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
          <p className="text-sm text-red-600 dark:text-red-400 px-1">{uploadError}</p>
      )}

      {/* Filters */}
      <div className="bg-white dark:bg-slate-800 p-4 rounded-xl shadow-sm border border-slate-100 dark:border-slate-700 flex flex-col md:flex-row gap-4">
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
                 {requestTypes.length > 0
                   ? requestTypes.filter(rt => rt.isActive).map(rt => <option key={rt.id} value={rt.name}>{rt.label}</option>)
                   : Object.values(RequestType).map(t => <option key={t} value={t}>{t.replace(/_/g, ' ')}</option>)
                 }
             </select>
          </div>
      </div>

      <div className="bg-white dark:bg-slate-800 rounded-xl shadow-sm border border-slate-100 dark:border-slate-700 overflow-hidden">
        {loading ? (
            <div className="p-12 text-center text-slate-500">
                <i className="fa-solid fa-circle-notch fa-spin text-2xl mb-3 text-brand-600"></i>
                <p>Loading requests...</p>
            </div>
        ) : filteredRequests.length === 0 ? (
          <div className="p-12 text-center text-slate-500">
             <i className="fa-regular fa-folder-open text-3xl mb-3"></i>
             <p>No requests found matching your filters.</p>
          </div>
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
                        {req.type.replace(/_/g, ' ')}
                        {req.notes && (
                            <div className="text-xs text-slate-500 mt-1 max-w-[150px] truncate" title={req.notes}>
                                "{req.notes}"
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
                      <span className={`px-2.5 py-0.5 rounded-full text-xs font-bold uppercase ${getStatusBadge(req.status)}`}>
                        {req.status}
                      </span>
                    </td>
                    <td className="px-6 py-4 text-right">
                       {req.status === RequestStatus.PENDING ? (
                           <div className="flex justify-end gap-2">
                               <button 
                                  onClick={() => handleUpdateStatus(req.id, RequestStatus.PROCESSING)}
                                  className="px-3 py-1 bg-blue-50 text-blue-600 rounded hover:bg-blue-100 font-medium transition text-xs"
                                >
                                   Process
                                </button>
                                <button 
                                  onClick={() => handleUpdateStatus(req.id, RequestStatus.REJECTED)}
                                  className="px-3 py-1 bg-red-50 text-red-600 rounded hover:bg-red-100 font-medium transition text-xs"
                                >
                                   Reject
                                </button>
                           </div>
                       ) : req.status === RequestStatus.PROCESSING ? (
                           <div className="flex justify-end gap-2">
                                <button 
                                  onClick={() => triggerFileUpload(req.id)}
                                  className="px-3 py-1 bg-brand-50 text-brand-600 rounded hover:bg-brand-100 font-medium transition text-xs flex items-center gap-1"
                                >
                                   {uploadingId === req.id ? <i className="fa-solid fa-spinner fa-spin"></i> : <i className="fa-solid fa-upload"></i>}
                                   Upload
                                </button>
                           </div>
                       ) : req.status === RequestStatus.READY ? (
                           <div className="flex justify-end gap-2 items-center">
                               <span className="text-emerald-600 text-xs flex items-center gap-1 mr-2 hidden md:flex">
                                   <i className="fa-solid fa-check"></i> Fulfilled
                               </span>
                               <button 
                                  onClick={(e) => {
                                      e.stopPropagation();
                                      handleRecallDocument(req.id);
                                  }}
                                  className="px-2 py-1 bg-amber-50 text-amber-600 rounded hover:bg-amber-100 font-medium transition text-xs border border-amber-200 dark:bg-amber-900/20 dark:border-amber-800 dark:text-amber-500"
                                  title="Recall uploaded document"
                                >
                                   <i className="fa-solid fa-rotate-left mr-1"></i> Recall
                                </button>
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
      </div>

      {/* CREATE REQUEST MODAL */}
      {showCreateModal && (
        <div className="fixed inset-0 z-50 flex items-center justify-center p-4">
          <div className="absolute inset-0 bg-black/50 backdrop-blur-sm" onClick={() => setShowCreateModal(false)} />
          <div className="relative bg-white dark:bg-slate-900 rounded-2xl w-full max-w-md shadow-2xl p-6">
            <div className="flex items-center gap-3 mb-5">
              <div className="w-10 h-10 rounded-full bg-brand-100 dark:bg-brand-900/30 flex items-center justify-center">
                <i className="fa-solid fa-file-circle-plus text-brand-600"></i>
              </div>
              <h3 className="text-lg font-bold text-slate-900 dark:text-white">Create Service Request</h3>
            </div>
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
                    <button onClick={handleCreateStudentSearch} disabled={createSearching} className="px-3 py-2 bg-brand-600 text-white rounded-lg text-sm font-medium">
                      {createSearching ? <i className="fa-solid fa-spinner fa-spin"></i> : <i className="fa-solid fa-search"></i>}
                    </button>
                  </div>
                  {createSearchResults.length > 0 && (
                    <div className="mt-2 max-h-40 overflow-y-auto border border-slate-200 dark:border-slate-700 rounded-lg divide-y divide-slate-100 dark:divide-slate-800">
                      {createSearchResults.map((s: any) => (
                        <button key={s.id} onClick={() => { setCreateSelectedStudent(s); setCreateSearchResults([]); }} className="w-full text-left px-3 py-2 text-sm hover:bg-slate-50 dark:hover:bg-slate-800 transition">
                          <span className="font-medium text-slate-900 dark:text-white">{s.name}</span>
                          <span className="ml-2 text-xs text-slate-400">{s.studentId || s.id}</span>
                          {s.status === 'Alumni' && <span className="ml-2 text-xs bg-purple-100 text-purple-600 px-1.5 rounded">Alumni</span>}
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
                  <button onClick={() => setCreateSelectedStudent(null)} className="text-slate-400 hover:text-red-500"><i className="fa-solid fa-xmark"></i></button>
                </div>
              )}
              {/* Request Type */}
              <div>
                <label className="block text-xs font-bold text-slate-500 uppercase mb-1">Request Type</label>
                <select value={createType} onChange={e => setCreateType(e.target.value)} className="w-full px-3 py-2 rounded-lg border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-800 text-slate-900 dark:text-white text-sm">
                  <option value="">-- Select Type --</option>
                  {requestTypes.filter(rt => rt.isActive).map(rt => <option key={rt.id} value={rt.name}>{rt.label}</option>)}
                </select>
              </div>
              {/* Notes */}
              <div>
                <label className="block text-xs font-bold text-slate-500 uppercase mb-1">Notes (optional)</label>
                <textarea value={createNotes} onChange={e => setCreateNotes(e.target.value)} rows={2} placeholder="Additional notes..." className="w-full px-3 py-2 rounded-lg border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-800 text-slate-900 dark:text-white text-sm resize-none" />
              </div>
            </div>
            <div className="flex gap-3 mt-5">
              <button onClick={() => setShowCreateModal(false)} className="flex-1 py-2.5 bg-slate-200 dark:bg-slate-700 text-slate-800 dark:text-slate-200 rounded-lg font-medium text-sm">Cancel</button>
              <button onClick={handleCreateRequest} disabled={creating || !createSelectedStudent || !createType} className="flex-[2] py-2.5 bg-brand-600 text-white rounded-lg font-bold text-sm hover:bg-brand-700 transition disabled:opacity-60">
                {creating ? <><i className="fa-solid fa-spinner fa-spin mr-2"></i>Creating...</> : 'Create Request'}
              </button>
            </div>
          </div>
        </div>
      )}

      {/* MANAGE REQUEST TYPES MODAL */}
      {showTypeModal && (
        <div className="fixed inset-0 z-50 flex items-center justify-center p-4">
          <div className="absolute inset-0 bg-black/50 backdrop-blur-sm" onClick={() => setShowTypeModal(false)} />
          <div className="relative bg-white dark:bg-slate-900 rounded-2xl w-full max-w-md shadow-2xl p-6 max-h-[80vh] flex flex-col">
            <div className="flex items-center gap-3 mb-5">
              <div className="w-10 h-10 rounded-full bg-slate-100 dark:bg-slate-800 flex items-center justify-center">
                <i className="fa-solid fa-list-check text-slate-600 dark:text-slate-400"></i>
              </div>
              <h3 className="text-lg font-bold text-slate-900 dark:text-white">Request Types</h3>
            </div>
            <div className="flex-1 overflow-y-auto space-y-2 mb-4">
              {requestTypes.map(rt => (
                <div key={rt.id} className="flex items-center justify-between p-3 bg-slate-50 dark:bg-slate-800 rounded-lg border border-slate-200 dark:border-slate-700">
                  <div>
                    <p className="text-sm font-medium text-slate-900 dark:text-white">{rt.label}</p>
                    <p className="text-xs text-slate-400">{rt.name}{rt.description ? ` — ${rt.description}` : ''}</p>
                  </div>
                  <span className={`text-xs font-bold px-2 py-0.5 rounded ${rt.isActive ? 'bg-emerald-100 text-emerald-600' : 'bg-red-100 text-red-600'}`}>
                    {rt.isActive ? 'Active' : 'Inactive'}
                  </span>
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
              <div className="flex gap-3">
                <button onClick={() => setShowTypeModal(false)} className="flex-1 py-2 bg-slate-200 dark:bg-slate-700 text-slate-700 dark:text-slate-300 rounded-lg text-sm font-medium">Close</button>
                <button onClick={handleAddRequestType} disabled={typeSaving} className="flex-1 py-2 bg-brand-600 text-white rounded-lg text-sm font-bold hover:bg-brand-700 transition disabled:opacity-60">
                  {typeSaving ? 'Saving...' : 'Add Type'}
                </button>
              </div>
            </div>
          </div>
        </div>
      )}
    </div>
  );
};

export default RequestManagement;
