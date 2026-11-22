import { useInstitution } from '../../services/api/institutionService';
import React, { useState, useEffect, useRef, useMemo } from 'react';
import { User, UserRole, Student, Department, Programme } from '../../types';
import { useAuth } from '../../context/AuthContext';
import { Navigate, useNavigate, useLocation } from 'react-router-dom';
import { userFormSchema, validate } from '../../services/validation';
import {
    fetchStudents,
    fetchStaffUsers,
    updateStudentProfile,
    updateUserProfile,
    bulkCreateUsers,
    purgeAllStudents,
    SystemIntegrity,
    fetchRegisteredStudentIds,
    fetchDepartments,
    fetchProgrammes,
} from '../../services/dataService';
import { adminResetUserPassword } from '../../services/firebaseService';
import type { CreatedUserCredential, BulkCreateUsersResult } from '../../services/tempPassword';
import { useToast } from '../../components/Toast';
import { Card, Button, Input, Select, Modal, ConfirmDialog } from '../../components/ui';
import { extractErrorMessage } from '../../utils/errorMessages';

// Sub-components
import { SystemHealthCard } from './SystemHealthCard';
import { BulkImportZone } from './BulkImportZone';
import { UserDataTable } from './UserDataTable';
import { ResetPasswordModal } from './ResetPasswordModal';
import { PurgeConfirmModal } from './PurgeConfirmModal';
import { ImportPreviewModal } from './ImportPreviewModal';
import { UserFormModal } from './UserFormModal';
import { UserTabHeader } from './UserTabHeader';

const TemporaryCredentialsModal: React.FC<{
  credentials: CreatedUserCredential[];
  onClose: () => void;
  onAfterClose?: () => void;
}> = ({ credentials, onClose, onAfterClose }) => {
  const copyAll = async () => {
    const text = credentials
      .map(item => `${item.id}\t${item.email}\t${item.tempPassword}`)
      .join('\n');
    await navigator.clipboard?.writeText(text);
  };

  return (
    <Modal
      isOpen={credentials.length > 0}
      onClose={onClose}
      onAfterClose={onAfterClose}
      title="Temporary Passwords"
      size="xl"
      footer={(
        <div className="flex justify-end gap-3">
          <Button variant="secondary" onClick={copyAll}>Copy All</Button>
          <Button onClick={onClose}>Done</Button>
        </div>
      )}
    >
      <div className="overflow-x-auto">
        <table className="min-w-full text-sm">
          <thead>
            <tr className="border-b border-slate-200 dark:border-slate-700 text-left text-slate-500 dark:text-slate-400">
              <th className="py-2 pr-4 font-medium">ID</th>
              <th className="py-2 pr-4 font-medium">Email</th>
              <th className="py-2 pr-4 font-medium">Temporary Password</th>
            </tr>
          </thead>
          <tbody>
            {credentials.map(item => (
              <tr key={`${item.id}-${item.email}`} className="border-b border-slate-100 dark:border-slate-800">
                <td className="py-2 pr-4 font-medium text-slate-900 dark:text-white">{item.id}</td>
                <td className="py-2 pr-4 text-slate-700 dark:text-slate-300">{item.email}</td>
                <td className="py-2 pr-4 font-mono text-slate-900 dark:text-white">{item.tempPassword}</td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>
    </Modal>
  );
};

const UserManagement: React.FC = () => {
  const branding = useInstitution();
  const { user } = useAuth();
  const navigate = useNavigate();
  const location = useLocation();
  const { showToast } = useToast();
  const [users, setUsers] = useState<User[]>([]);
  const [searchTerm, setSearchTerm] = useState('');
  const [registeredIds, setRegisteredIds] = useState<string[]>([]);

  // Tab State
  const [activeTab, setActiveTab] = useState<'STUDENTS' | 'STAFF'>('STUDENTS');
  const [showUnregisteredOnly, setShowUnregisteredOnly] = useState(false);

  const [showModal, setShowModal] = useState(false);
  const [showTemplateMenu, setShowTemplateMenu] = useState(false);
  const templateMenuRef = useRef<HTMLDivElement>(null);

  // Template Generation State
  const [selectedProgramForTemplate, setSelectedProgramForTemplate] = useState('');

  // Departments & programmes
  const [departments, setDepartments] = useState<Department[]>([]);
  const [allPrograms, setAllPrograms] = useState<string[]>([]);

  // Bulk Upload State
  const fileInputRef = useRef<HTMLInputElement>(null);
  const addUserButtonRef = useRef<HTMLButtonElement>(null);
  const restoreAddUserFocus = () => addUserButtonRef.current?.focus();
  const [isProcessing, setIsProcessing] = useState(false);
  const [importStep, setImportStep] = useState<'IDLE' | 'PREVIEW' | 'COMMITTING'>('IDLE');
  const [importPreview, setImportPreview] = useState<User[]>([]);
  const [importErrors, setImportErrors] = useState<string[]>([]);
  const [createdCredentials, setCreatedCredentials] = useState<CreatedUserCredential[]>([]);

  // Purge State
  const [showPurgeModal, setShowPurgeModal] = useState(false);
  const [purgeConfirmationText, setPurgeConfirmationText] = useState('');

  // Password Reset State
  const [showResetPasswordModal, setShowResetPasswordModal] = useState(false);
  const [resetPasswordUser, setResetPasswordUser] = useState<User | null>(null);
  const [resetPasswordValue, setResetPasswordValue] = useState('');
  const [isResettingPassword, setIsResettingPassword] = useState(false);

  // Form State
  const [isEditing, setIsEditing] = useState(false);
  const [editingUserId, setEditingUserId] = useState<string | null>(null);
  const [editingOriginalUser, setEditingOriginalUser] = useState<User | null>(null);
  const [formData, setFormData] = useState({
    id: '',
    name: '',
    email: '',
    role: UserRole.STUDENT,
    program: '',
    sex: '',
    dateOfBirth: ''
  });
  const [selectedDepartments, setSelectedDepartments] = useState<string[]>([]);

  // Confirmation Dialog State
  const [confirmAction, setConfirmAction] = useState<{
    type: 'delete' | 'promote' | 'scan' | 'purgeGhosts';
    target?: User;
    targetId?: string;
  } | null>(null);

  // Drag-and-drop state
  const [isDragging, setIsDragging] = useState(false);

  // Pagination
  const [currentPage, setCurrentPage] = useState(1);
  const pageSize = 25;

  // Security Check
  if (user?.role !== UserRole.ADMIN && user?.role !== UserRole.HOD) {
    return <Navigate to="/" replace />;
  }

  const reloadUsers = async () => {
    const [students, staff] = await Promise.all([fetchStudents(), fetchStaffUsers()]);
    const all = [...students, ...staff];
    if (user && !all.some(u => u.id === user.id && u.role === user.role)) all.push(user);
    setUsers(all);
  };

  const reportCreationResult = (result: BulkCreateUsersResult) => {
    if (result.credentials.length > 0) setCreatedCredentials(result.credentials);
    const skipped = result.skipped || [];
    const unknown = (result.results || []).filter(r => r.status === 'unknown');
    const details = skipped.map(r => `Row ${r.row}: ${r.reason}`);
    if (result.orphanLogins?.length) details.push(`Login created but profile refused: ${result.orphanLogins.join(', ')}. Contact administration to remove the unused login.`);
    if (unknown.length) details.push(`${unknown.length} outcome(s) unknown, reload to check.`);
    if (result.unknownLogins?.length) details.push(`Login created, profile status unknown: ${result.unknownLogins.join(', ')}.`);
    showToast(`${result.created} created, ${skipped.length} skipped. ${details.join(' ')}${result.credentials.length ? ' Temporary passwords shown in the dialog.' : ''}`,
      unknown.length || (result.created > 0 && skipped.length > 0) ? 'warning' : result.created > 0 ? 'success' : 'error');
  };

  // Handle incoming registration filter state
  useEffect(() => {
      if (location.state?.filter === 'unregistered') {
          setActiveTab('STUDENTS');
          setShowUnregisteredOnly(true);
      }
  }, [location.state]);

  useEffect(() => {
    const initData = async () => {
        try {
          const [students, staff] = await Promise.all([
            fetchStudents(),
            fetchStaffUsers()
          ]);
          const allUsers: User[] = [...students, ...staff];
          if (user && !allUsers.find(u => u.id === user.id)) {
            allUsers.push(user);
          }
          setUsers(allUsers);
        } catch (err) {
          console.error("Failed to fetch users:", err);
          setUsers(user ? [user] : []);
        }

        const [regIdsResult, deptsResult, progsResult] = await Promise.allSettled([
            fetchRegisteredStudentIds(),
            fetchDepartments(),
            fetchProgrammes(),
        ]);
        if (regIdsResult.status === 'fulfilled') {
            setRegisteredIds(regIdsResult.value);
        }
        if (deptsResult.status === 'fulfilled') {
            setDepartments(deptsResult.value);
        } else {
            showToast('Departments could not be loaded. Create or reload departments before adding staff.', 'error');
        }
        if (progsResult.status === 'fulfilled') {
            setAllPrograms(progsResult.value.map(p => p.name).sort());
        }
    };

    initData();

    const handleClickOutside = (event: MouseEvent) => {
      if (templateMenuRef.current && !templateMenuRef.current.contains(event.target as Node)) {
        setShowTemplateMenu(false);
      }
    };
    document.addEventListener('mousedown', handleClickOutside);
    return () => document.removeEventListener('mousedown', handleClickOutside);
  }, []);

  // ─── Handlers ──────────────────────────────────────────────────────────────

  const loadDepartmentsForForm = async (): Promise<Department[]> => {
    try {
      const latestDepartments = await fetchDepartments();
      setDepartments(latestDepartments);
      if (latestDepartments.length === 0) {
        showToast('Create a department before adding staff.', 'warning');
      }
      return latestDepartments;
    } catch (err) {
      showToast('Departments could not be loaded. Create or reload departments before adding staff.', 'error');
      return departments;
    }
  };

  const resetForm = (departmentOptions: Department[] = departments) => {
    setFormData({
       id: '', name: '', email: '',
       role: activeTab === 'STUDENTS' ? UserRole.STUDENT : UserRole.TUTOR,
       program: '', sex: '', dateOfBirth: ''
    });
    setSelectedDepartments(departmentOptions.length > 0 ? [departmentOptions[0].name] : []);
    setIsEditing(false);
    setEditingUserId(null);
    setEditingOriginalUser(null);
  };

  const openCreateModal = async () => {
    const latestDepartments = await loadDepartmentsForForm();
    resetForm(latestDepartments);
    setShowModal(true);
  };

  const openEditModal = async (userToEdit: User) => {
    const latestDepartments = await loadDepartmentsForForm();
    setFormData({
        id: userToEdit.id, name: userToEdit.name, email: userToEdit.email,
        role: userToEdit.role, program: userToEdit.program || '',
        sex: userToEdit.sex || '',
        dateOfBirth: (userToEdit as Student).dateOfBirth || ''
    });
    const depts = userToEdit.department ? userToEdit.department.split(',').map(d => d.trim()) : [];
    setSelectedDepartments(depts.length > 0 ? depts : (latestDepartments.length > 0 ? [latestDepartments[0].name] : []));
    setEditingUserId(userToEdit.id);
    setEditingOriginalUser(userToEdit);
    setIsEditing(true);
    setShowModal(true);
  };

  const handleSubmitUser = async (e: React.FormEvent) => {
    e.preventDefault();
    const v = validate(userFormSchema, formData);
    if (!v.success) { showToast((v as { success: false; error: string }).error, 'error'); return; }

    const departmentString = selectedDepartments.join(', ');
    if (formData.role === UserRole.HOD && !departmentString) {
        showToast('Select a department for the HOD.', 'warning');
        return;
    }
    if (formData.role === UserRole.HOD) {
        const selectedDept = departments.find(dept => dept.name === selectedDepartments[0]);
        const editingUserDjangoId = String((editingOriginalUser as any)?.userId || '');
        if (selectedDept?.hodId && String(selectedDept.hodId) !== editingUserDjangoId) {
            showToast(`${selectedDept.name} already has an HOD. Choose a vacant department or create a new department first.`, 'warning');
            return;
        }
    }

    if (isEditing && editingUserId) {
        const origStudent = editingOriginalUser as Student | null;
        const updates: any = {
            name: formData.name, email: formData.email, role: formData.role,
            department: departmentString, program: formData.program || undefined,
            sex: formData.sex,
            ...(!origStudent?.dateOfBirth && formData.dateOfBirth ? { dateOfBirth: formData.dateOfBirth } : {}),
        };
        try {
            const profileId = (editingOriginalUser as any)?.djangoPk || editingUserId;
            if (formData.role === UserRole.STUDENT) {
                await updateStudentProfile(profileId, updates);
            } else {
                await updateUserProfile(profileId, updates);
            }
            setUsers(prev => prev.map(u => u.id === editingUserId ? { ...u, ...updates, avatarUrl: u.avatarUrl } as User : u));
            showToast(`User updated successfully.`, 'success');
        } catch (err: unknown) {
            showToast(`Failed to update user: ${err instanceof Error ? err.message : 'Unknown error'}`, 'error');
            return;
        }
    } else {
        let uniqueId = formData.id;
        if (!uniqueId) {
             const prefix = formData.role === UserRole.STUDENT ? 'S' : 'U';
             uniqueId = `${prefix}${Date.now().toString().slice(-6)}${Math.floor(Math.random() * 99)}`;
        }
        if (formData.role === UserRole.STUDENT && users.some(u => u.role === UserRole.STUDENT && u.id === uniqueId)) {
            showToast("Error: User ID already exists.", 'error');
            return;
        }
        const createdUser: any = {
          id: uniqueId, name: formData.name, email: formData.email,
          role: formData.role, department: departmentString, program: formData.program,
          sex: formData.sex,
          dateOfBirth: formData.dateOfBirth,
          avatarUrl: '',
          mustChangePassword: true
        };
        if (formData.role === UserRole.STUDENT) {
            Object.assign(createdUser, {
              studentId: uniqueId, gpa: 0, cgpa: 0, creditsEarned: 0,
              status: 'Active', academicStanding: 'GOOD_STANDING',
              attendanceDaysMissed: 0, failedCoursesCount: 0, isDeferred: false,
            });
        }
        try {
            const result = await bulkCreateUsers([createdUser]);
            reportCreationResult(result);
            try { await reloadUsers(); } catch {
              showToast('Confirmed accounts are saved. User list could not be reloaded; reload before deleting.', 'warning');
            }
            if (result.created === 0) return;
        } catch (err: unknown) {
            console.error('Failed to create user:', err);
            showToast(extractErrorMessage(err, 'Failed to create user. Please contact IT support.'), 'error');
            return;
        }
    }
    setShowModal(false);
    resetForm();
  };

  const toggleDepartment = (deptName: string) => {
      if (formData.role === UserRole.HOD) {
          setSelectedDepartments(prev => prev.includes(deptName) ? [] : [deptName]);
          return;
      }
      setSelectedDepartments(prev =>
          prev.includes(deptName) ? prev.filter(d => d !== deptName) : [...prev, deptName]
      );
  };

  const openResetPasswordModal = (targetUser: User) => {
    setResetPasswordUser(targetUser);
    setResetPasswordValue('');
    setShowResetPasswordModal(true);
  };

  const handleResetPassword = async () => {
    if (!resetPasswordUser || resetPasswordValue.length < 6) return;
    setIsResettingPassword(true);
    try {
      await adminResetUserPassword(resetPasswordUser.id, resetPasswordValue);
      showToast(`Password for ${resetPasswordUser.name} has been reset. They will be prompted to change it on next login.`, 'success');
      setShowResetPasswordModal(false);
    } catch (error: any) {
      showToast(error?.message || 'Failed to reset password. The user may not have logged in yet.', 'error');
    } finally {
      setIsResettingPassword(false);
    }
  };

  const executeConfirmAction = async () => {
    if (!confirmAction) return;
    const { type, target, targetId } = confirmAction;
    setConfirmAction(null);

    switch (type) {
      case 'delete': {
        const delId = targetId || target?.id;
        if (!delId) return;
        try {
          if (!target) throw new Error('User identity unavailable; reload before deleting.');
          const result = await SystemIntegrity.deleteUserFullProfile(target);
          setUsers(prev => prev.filter(u => !(u.id === target.id && u.role === target.role)));
          if (result.reason === 'login_kept_shared_profile') {
            showToast('Profile deleted. Login retained because another profile still uses it.', 'info');
          } else if (result.reason === 'no_login_found') {
            showToast('Profile deleted. No sign-in account was linked to it; if this person had a login, remove it in the Firebase console.', 'warning');
          } else if (!result.authAccountRemoved) {
            showToast(`Profile deleted. Login could not be removed; contact administration with UID ${result.firebaseUid || ''}.`, 'warning');
          } else if (result.accountDeactivated) {
            showToast('Staff member removed and login deleted. Their past records and course assignments are kept; reassign their courses.', 'success');
          } else {
            showToast('User profile and login deleted successfully.', 'success');
          }
        } catch (error) {
          console.error('Delete failed:', error);
          showToast(extractErrorMessage(error, 'Failed to remove user. Please contact IT support.'), 'error');
        }
        break;
      }
      case 'promote':
        if (target) {
          setUsers(prev => prev.map(u => u.id === target.id ? { ...u, role: UserRole.HOD } : u));
          showToast(`${target.name} is now an HOD.`, 'success');
        }
        break;
      case 'scan':
        setIsProcessing(true);
        try {
          const report = await SystemIntegrity.runDataIntegrityScan();
          let msg = [
            'Scan Complete!',
            '',
            `Orphaned Results (Invalid Courses): ${report.orphanedResults.length}`,
            `Ghost Registrations (Missing Courses): ${report.ghostRegistrations}`,
            `Duplicate Emails: ${report.duplicateEmails.length}`,
            `Missing Auth/Profile Mappings: ${report.missingAuthMappings.length + report.missingProfileMappings.length}`,
            `Identity Conflicts: ${report.identityConflicts.length}`,
            `Multiple Active Published Results: ${report.counts.multipleActiveResults}`,
          ].join('\n');
          if (report.orphanedResults.length > 0) {
            msg += `\n\nFirst 5 Orphans:\n${report.orphanedResults.slice(0,5).join('\n')}`;
          }
          if (report.multipleActiveResults.length > 0) {
            msg += `\n\nMultiple Active Published Results (up to 20):\n${report.multipleActiveResults.join('\n')}`;
          }
          showToast(msg, 'success');
        } catch (e) {
          console.error('System integrity scan failed:', e);
          showToast(extractErrorMessage(e, 'System scan failed. Please contact IT support.'), 'error');
        } finally {
          setIsProcessing(false);
        }
        break;
      case 'purgeGhosts':
        setIsProcessing(true);
        try {
          const count = await SystemIntegrity.purgeOrphanedResults();
          showToast(`Cleanup Success! Deleted ${count} safe ghost records.`, 'success');
        } catch (e) {
          console.error('Ghost record cleanup failed:', e);
          showToast(extractErrorMessage(e, 'Failed to remove user data. Please contact IT support.'), 'error');
        } finally {
          setIsProcessing(false);
        }
        break;
    }
  };

  // ─── CSV / Bulk Upload ─────────────────────────────────────────────────────

  const downloadTemplate = (role: 'STUDENT' | 'TUTOR' | 'HOD') => {
    let headers = "Name,Email,Student ID,Role,Department";
    let sampleRow = "";
    switch(role) {
      case 'STUDENT':
        if (!selectedProgramForTemplate) {
            showToast("Please select a Target Program first to generate a valid student template.", 'warning');
            return;
        }
        headers = "Name,Email,Index Number,Role,Department,Program,Date_of_Birth (YYYY-MM-DD),Admission Number,National ID,Sex (MALE/FEMALE),Address,Sponsor Type,Admission Year,NMC Index Number";
        sampleRow = `"Doe, John",john.doe@${branding.accountEmailDomain},2024001,STUDENT,Nursing,"${selectedProgramForTemplate}",2000-01-31,ADM/2024/001,,FEMALE,,GOVERNMENT,2024,`;
        break;
      case 'TUTOR':
        headers = "Name,Email,Staff ID,Role,Department,Sex (MALE/FEMALE)";
        sampleRow = `"Smith, Jane",jane.smith@${branding.accountEmailDomain},,TUTOR,Midwifery,FEMALE`;
        break;
      case 'HOD':
        headers = "Name,Email,Staff ID,Role,Department,Sex (MALE/FEMALE)";
        sampleRow = `"Grant, Alan",alan.grant@${branding.accountEmailDomain},,HOD,Public Health,MALE`;
        break;
    }
    const csvContent = `data:text/csv;charset=utf-8,${headers}\n${sampleRow}`;
    const link = document.createElement("a");
    link.setAttribute("href", encodeURI(csvContent));
    link.setAttribute("download", role === UserRole.STUDENT
        ? `uniflow_student_template_${selectedProgramForTemplate.replace(/[^a-z0-9]/gi, '_').toLowerCase()}.csv`
        : `uniflow_template_${role.toLowerCase()}.csv`);
    document.body.appendChild(link);
    link.click();
    document.body.removeChild(link);
    setShowTemplateMenu(false);
  };

  const handleBulkUploadClick = () => { fileInputRef.current?.click(); };

  const handleFileChange = (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    if (!file) return;
    setIsProcessing(true);
    setImportErrors([]);
    setImportPreview([]);
    setImportStep('IDLE');

    const reader = new FileReader();
    reader.onload = (event) => {
      try {
        const text = event.target?.result as string;
        const lines = text.split(/\r\n|\n|\r/).filter(l => l.trim().length > 0);
        if (lines.length < 2) { showToast("File is empty or missing headers.", 'warning'); setIsProcessing(false); return; }

        const headers = lines[0].split(',').map(h => h.trim().toLowerCase().replace(/[^a-z0-9]/g, ''));
        const idxName = headers.findIndex(h => h === 'name' || h === 'fullname');
        const idxEmail = headers.findIndex(h => h === 'email' || h === 'emailaddress');
        const idxId = headers.findIndex(h => h === 'id' || h === 'studentid' || h === 'indexnumber' || h === 'staffid');
        const idxRole = headers.findIndex(h => h === 'role' || h === 'position');
        const idxDept = headers.findIndex(h => h === 'department' || h === 'dept');
        const idxProgram = headers.findIndex(h => h === 'program' || h === 'programme');
        const idxDob = headers.findIndex(h => h.includes('birth') || h === 'dob' || h === 'dateofbirthyyyymmdd');
        const idxAdmissionNumber = headers.findIndex(h => h.includes('admissionnumber') || h === 'admno');
        const idxNationalId = headers.findIndex(h => h.includes('nationalid') || h === 'natid');
        const idxSex = headers.findIndex(h => h === 'sex' || h === 'sexmalefemale' || h === 'gender');
        const idxAddress = headers.findIndex(h => h === 'address');
        const idxSponsor = headers.findIndex(h => h.includes('sponsor'));
        const idxAdmYear = headers.findIndex(h => h.includes('admissionyear') || h === 'admyear');
        const idxNmc = headers.findIndex(h => h.includes('nmc'));

        if (idxName === -1 || idxEmail === -1) { showToast("Error: CSV must contain at least 'Name' and 'Email' columns.", 'warning'); setIsProcessing(false); return; }

        const validUsers: User[] = [];
        const errors: string[] = [];
        const existingEmails = new Set(users.map(u => u.email.toLowerCase()));
        const existingIds = new Set(users.map(u => u.id.toLowerCase()));

        const parseCSVLine = (line: string) => {
            const regex = /(?:^|,)(\s*"(?:[^"]|"")*"\s*|[^,]*)/g;
            const matches = [];
            let match;
            while ((match = regex.exec(line)) !== null) {
                let val = match[1] || '';
                if (val.startsWith(',')) val = val.substring(1);
                val = val.trim().replace(/^"|"$/g, '').replace(/""/g, '"');
                matches.push(val);
            }
            return matches.filter(m => m !== undefined);
        };

        for (let i = 1; i < lines.length; i++) {
            const parts = parseCSVLine(lines[i]);
            const rawName = parts[idxName];
            const rawEmail = parts[idxEmail];
            if (!rawName || !rawEmail) { errors.push(`Row ${i + 1}: Missing Name or Email`); continue; }
            if (existingEmails.has(rawEmail.toLowerCase())) { errors.push(`Row ${i + 1}: Duplicate Email (${rawEmail})`); continue; }
            const sex = idxSex !== -1 && parts[idxSex] ? parts[idxSex].trim().toUpperCase() : '';
            if (sex !== 'MALE' && sex !== 'FEMALE') {
                errors.push(`Row ${i + 1}: Sex must be MALE or FEMALE`);
                continue;
            }

            let role = UserRole.STUDENT;
            if (idxRole !== -1 && parts[idxRole]) {
                const r = parts[idxRole].toUpperCase();
                if (Object.values(UserRole).includes(r as UserRole)) role = r as UserRole;
            }

            let id = '';
            if (idxId !== -1 && parts[idxId]) {
                id = parts[idxId];
                if (existingIds.has(id.toLowerCase())) { errors.push(`Row ${i + 1}: Duplicate ID (${id})`); continue; }
            } else {
                const prefix = role === UserRole.STUDENT ? 'S' : 'U';
                id = `${prefix}${Date.now().toString().slice(-6)}${Math.floor(Math.random() * 999)}`;
            }

            const newUser: any = {
                id, name: rawName, email: rawEmail, role,
                department: (idxDept !== -1 && parts[idxDept]) ? parts[idxDept] : '',
                program: (idxProgram !== -1 && parts[idxProgram]) ? parts[idxProgram] : '',
                ...((idxDob !== -1 && parts[idxDob]) && { dateOfBirth: parts[idxDob] }),
                ...((idxAdmissionNumber !== -1 && parts[idxAdmissionNumber]) && { admissionNumber: parts[idxAdmissionNumber] }),
                ...((idxNationalId !== -1 && parts[idxNationalId]) && { nationalId: parts[idxNationalId] }),
                sex,
                ...((idxAddress !== -1 && parts[idxAddress]) && { address: parts[idxAddress] }),
                ...((idxSponsor !== -1 && parts[idxSponsor]) && { sponsorType: parts[idxSponsor].toUpperCase() }),
                ...((idxAdmYear !== -1 && parts[idxAdmYear]) && { admissionYear: parseInt(parts[idxAdmYear]) || undefined }),
                ...((idxNmc !== -1 && parts[idxNmc]) && { nmcIndexNumber: parts[idxNmc] }),
                avatarUrl: '',
                mustChangePassword: true
            };
            if (role === UserRole.STUDENT) {
                Object.assign(newUser, {
                  studentId: id, gpa: 0, cgpa: 0, creditsEarned: 0,
                  status: 'Active', academicStanding: 'GOOD_STANDING',
                  attendanceDaysMissed: 0, failedCoursesCount: 0, isDeferred: false,
                });
            }
            validUsers.push(newUser);
        }
        setImportPreview(validUsers);
        setImportErrors(errors);
        setImportStep('PREVIEW');
      } catch (error) {
        showToast("Failed to parse CSV file.", 'error');
      } finally {
        setIsProcessing(false);
      }
    };
    reader.readAsText(file);
  };

  const handleCommitImport = async () => {
      setIsProcessing(true);
      try {
          const result = await bulkCreateUsers(importPreview);
          reportCreationResult(result);
          try { await reloadUsers(); } catch {
            showToast('Confirmed accounts are saved. User list could not be reloaded; reload before deleting.', 'warning');
          }
          setImportStep('IDLE');
          setImportPreview([]);
          setImportErrors([]);
      } catch (e) {
          console.error('User import failed:', e);
          showToast(extractErrorMessage(e, 'User import failed. Please contact IT support.'), 'error');
      } finally {
          setIsProcessing(false);
          if (fileInputRef.current) fileInputRef.current.value = '';
      }
  };

  const handleDrop = (e: React.DragEvent) => {
    e.preventDefault();
    setIsDragging(false);
    const file = e.dataTransfer.files?.[0];
    if (file && file.name.endsWith('.csv')) {
      const dt = new DataTransfer();
      dt.items.add(file);
      if (fileInputRef.current) {
        fileInputRef.current.files = dt.files;
        fileInputRef.current.dispatchEvent(new Event('change', { bubbles: true }));
      }
    } else {
      showToast('Please drop a .csv file.', 'warning');
    }
  };

  const handleDragOver = (e: React.DragEvent) => { e.preventDefault(); setIsDragging(true); };
  const handleDragLeave = (e: React.DragEvent) => { e.preventDefault(); setIsDragging(false); };

  const handleSystemPurge = async () => {
      setIsProcessing(true);
      try {
          const { deletedCount } = await purgeAllStudents();
          setUsers(prev => prev.filter(u => u.role !== UserRole.STUDENT));
          setShowPurgeModal(false);
          setPurgeConfirmationText('');
          showToast(`System Purge Complete. Removed ${deletedCount} student records and associated data.`, 'success');
      } catch (e) {
          console.error('System purge failed:', e);
          showToast(extractErrorMessage(e, 'System purge failed. Please contact IT support.'), 'error');
      } finally {
          setIsProcessing(false);
      }
  };

  // ─── Computed Values ───────────────────────────────────────────────────────

  const filteredUsers = users.filter(u => {
    let matchesTab = activeTab === 'STUDENTS' ? u.role === UserRole.STUDENT : u.role !== UserRole.STUDENT;
    if (!matchesTab) return false;
    if (activeTab === 'STUDENTS' && showUnregisteredOnly) {
        if (registeredIds.includes((u as Student).studentId || u.id)) return false;
    }
    if (user?.role === UserRole.HOD && u.department !== user.department) return false;
    return u.name.toLowerCase().includes(searchTerm.toLowerCase()) ||
           u.email.toLowerCase().includes(searchTerm.toLowerCase()) ||
           u.id.toLowerCase().includes(searchTerm.toLowerCase());
  });

  useEffect(() => { setCurrentPage(1); }, [searchTerm, activeTab, showUnregisteredOnly]);

  const totalPages = Math.max(1, Math.ceil(filteredUsers.length / pageSize));
  const paginatedUsers = filteredUsers.slice((currentPage - 1) * pageSize, currentPage * pageSize);

  // ─── Render ────────────────────────────────────────────────────────────────

  return (
    <div className="space-y-6 pb-24">
      {user?.role === UserRole.ADMIN && (
        <SystemHealthCard
          onIntegrityScan={() => setConfirmAction({ type: 'scan' })}
          onPurgeGhosts={() => setConfirmAction({ type: 'purgeGhosts' })}
          isProcessing={isProcessing}
        />
      )}

      <input type="file" ref={fileInputRef} onChange={handleFileChange} accept=".csv" className="hidden" />

      <TemporaryCredentialsModal
        credentials={createdCredentials}
        onClose={() => setCreatedCredentials([])}
        onAfterClose={restoreAddUserFocus}
      />

      {user?.role === UserRole.ADMIN && importStep === 'IDLE' && (
        <BulkImportZone
          isDragging={isDragging}
          isProcessing={isProcessing}
          onDrop={handleDrop}
          onDragOver={handleDragOver}
          onDragLeave={handleDragLeave}
          onClickUpload={handleBulkUploadClick}
        />
      )}

      {importStep === 'PREVIEW' && (
        <ImportPreviewModal
          importPreview={importPreview}
          importErrors={importErrors}
          onCommit={handleCommitImport}
          onCancel={() => { setImportStep('IDLE'); setImportPreview([]); setImportErrors([]); }}
        />
      )}

      <UserTabHeader
        addUserButtonRef={addUserButtonRef}
        user={user!}
        activeTab={activeTab}
        onTabChange={setActiveTab}
        searchTerm={searchTerm}
        onSearchChange={setSearchTerm}
        showUnregisteredOnly={showUnregisteredOnly}
        onShowUnregisteredChange={setShowUnregisteredOnly}
        showTemplateMenu={showTemplateMenu}
        onToggleTemplateMenu={() => setShowTemplateMenu(prev => !prev)}
        templateMenuRef={templateMenuRef}
        selectedProgramForTemplate={selectedProgramForTemplate}
        onProgramForTemplateChange={setSelectedProgramForTemplate}
        allPrograms={allPrograms}
        onDownloadTemplate={downloadTemplate}
        isProcessing={isProcessing}
        onBulkUploadClick={handleBulkUploadClick}
        onCreateUser={openCreateModal}
      />

      <UserDataTable
        activeTab={activeTab}
        paginatedUsers={paginatedUsers}
        filteredUsersCount={filteredUsers.length}
        registeredIds={registeredIds}
        currentUser={user!}
        currentPage={currentPage}
        totalPages={totalPages}
        pageSize={pageSize}
        onPageChange={setCurrentPage}
        onEdit={openEditModal}
        onResetPassword={openResetPasswordModal}
        onPromote={(u) => setConfirmAction({ type: 'promote', target: u })}
        onDelete={(id) => setConfirmAction({ type: 'delete', target: users.find(u => u.id === id), targetId: id })}
      />

      {/* Purge Danger Zone */}
      {activeTab === 'STUDENTS' && user?.role === UserRole.ADMIN && (
        <Card className="mt-12 border-2 border-red-100 dark:border-red-900/30 bg-red-50/50 dark:bg-red-900/10">
          <div className="flex items-start gap-4">
            <div className="p-3 bg-red-100 dark:bg-red-900/50 rounded-full text-red-600 dark:text-red-400">
              <i className="fa-solid fa-triangle-exclamation text-xl"></i>
            </div>
            <div className="flex-1">
              <h3 className="text-lg font-bold text-red-800 dark:text-red-300">System Danger Zone</h3>
              <p className="text-sm text-red-700 dark:text-red-400 mt-1">
                Ready to Go Live? Use this feature to wipe all <strong>Student</strong> data while keeping Admin and HOD accounts intact.
              </p>
              <Button variant="danger" onClick={() => setShowPurgeModal(true)} disabled={isProcessing}
                loading={isProcessing} icon="fa-solid fa-trash-can" className="mt-4 shadow-lg shadow-red-500/20">
                Purge Student Database
              </Button>
            </div>
          </div>
        </Card>
      )}

      {/* Modals */}
      <UserFormModal
        onAfterClose={() => { if (createdCredentials.length === 0) restoreAddUserFocus(); }}
        isOpen={showModal}
        onClose={() => setShowModal(false)}
        isEditing={isEditing}
        editingOriginalUser={editingOriginalUser}
        activeTab={activeTab}
        formData={formData}
        onFormDataChange={setFormData}
        selectedDepartments={selectedDepartments}
        onToggleDepartment={toggleDepartment}
        departments={departments}
        allPrograms={allPrograms}
        onSubmit={handleSubmitUser}
      />

      <PurgeConfirmModal
        isOpen={showPurgeModal}
        onClose={() => { setShowPurgeModal(false); setPurgeConfirmationText(''); }}
        purgeConfirmationText={purgeConfirmationText}
        onConfirmationTextChange={setPurgeConfirmationText}
        onPurge={handleSystemPurge}
        isProcessing={isProcessing}
      />

      <ResetPasswordModal
        isOpen={showResetPasswordModal}
        onClose={() => setShowResetPasswordModal(false)}
        resetPasswordUser={resetPasswordUser}
        resetPasswordValue={resetPasswordValue}
        onPasswordChange={setResetPasswordValue}
        onResetPassword={handleResetPassword}
        isResettingPassword={isResettingPassword}
      />

      {/* Confirmation Dialogs */}
      <ConfirmDialog isOpen={confirmAction?.type === 'delete'} onConfirm={executeConfirmAction} onCancel={() => setConfirmAction(null)}
        title="Delete User Permanently" message={`This will permanently remove ${confirmAction?.target?.name || 'this user'} and ALL their records. This cannot be undone.`}
        confirmLabel="Delete User" variant="danger" />
      <ConfirmDialog isOpen={confirmAction?.type === 'promote'} onConfirm={executeConfirmAction} onCancel={() => setConfirmAction(null)}
        title="Promote to HOD" message={`Promote ${confirmAction?.target?.name} to Head of Department (HOD)?`}
        confirmLabel="Promote" variant="info" />
      <ConfirmDialog isOpen={confirmAction?.type === 'scan'} onConfirm={executeConfirmAction} onCancel={() => setConfirmAction(null)}
        title="Run Integrity Scan" message="This will scan the database for orphaned results and ghost registrations."
        confirmLabel="Run Scan" variant="warning" />
      <ConfirmDialog isOpen={confirmAction?.type === 'purgeGhosts'} onConfirm={executeConfirmAction} onCancel={() => setConfirmAction(null)}
        title="Purge Orphaned Records" message="This will permanently delete orphaned results. Ensure you have run the integrity scan first."
        confirmLabel="Purge Records" variant="danger" />
    </div>
  );
};

export default UserManagement;
