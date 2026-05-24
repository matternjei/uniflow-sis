import React, { useState, useEffect, useRef, useMemo } from 'react';
import { User, UserRole, Student, Department, Programme } from '../types';
import { useAuth } from '../context/AuthContext';
import { Navigate, useNavigate, useLocation } from 'react-router-dom';
import { userFormSchema, validate } from '../services/validation';
import {
    fetchStudents,
    fetchStaffUsers,
    updateStudentProfile,
    bulkCreateUsers,
    purgeAllStudents,
    SystemIntegrity,
    fetchRegisteredStudentIds,
    fetchDepartments,
    fetchProgrammes,
} from '../services/dataService';
import { adminResetUserPassword } from '../services/firebaseService';
import GuardedUI from '../components/GuardedUI';
import { useToast } from '../components/Toast';
import { PageHeader, Badge, Button, Modal, Input, Select, Card, EmptyState, ConfirmDialog } from '../components/ui';
import { extractErrorMessage } from '../utils/errorMessages';

type CreatedUserCredential = {
  id: string;
  email: string;
  tempPassword: string;
};

const TemporaryCredentialsModal: React.FC<{
  credentials: CreatedUserCredential[];
  onClose: () => void;
}> = ({ credentials, onClose }) => {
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
  const { user, login } = useAuth();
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

  // Departments & programmes from Firestore
  const [departments, setDepartments] = useState<Department[]>([]);
  const [allPrograms, setAllPrograms] = useState<string[]>([]);

  // Bulk Upload State
  const fileInputRef = useRef<HTMLInputElement>(null);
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
    dateOfBirth: ''
  });
  const [selectedDepartments, setSelectedDepartments] = useState<string[]>([]);

  // Confirmation Dialog State
  const [confirmAction, setConfirmAction] = useState<{
    type: 'impersonate' | 'delete' | 'promote' | 'scan' | 'purgeGhosts';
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

  // Handle incoming registration filter state
  useEffect(() => {
      if (location.state?.filter === 'unregistered') {
          setActiveTab('STUDENTS');
          setShowUnregisteredOnly(true);
      }
  }, [location.state]);

  useEffect(() => {
    const initData = async () => {
        // Fetch real users from Firestore
        try {
          const [students, staff] = await Promise.all([
            fetchStudents(),
            fetchStaffUsers()
          ]);
          // Include the current admin user if not already in staff list
          const allUsers: User[] = [...students, ...staff];
          if (user && !allUsers.find(u => u.id === user.id)) {
            allUsers.push(user);
          }
          setUsers(allUsers);
        } catch (err) {
          console.error("Failed to fetch users:", err);
          setUsers(user ? [user] : []);
        }

        // Fetch registration IDs for filtering
        const [regIds, depts, progs] = await Promise.all([
            fetchRegisteredStudentIds(),
            fetchDepartments(),
            fetchProgrammes(),
        ]);
        setRegisteredIds(regIds);
        setDepartments(depts);
        setAllPrograms(progs.map(p => p.name).sort());
    };

    initData();

    // Click outside handler for template menu
    const handleClickOutside = (event: MouseEvent) => {
      if (templateMenuRef.current && !templateMenuRef.current.contains(event.target as Node)) {
        setShowTemplateMenu(false);
      }
    };
    document.addEventListener('mousedown', handleClickOutside);
    return () => document.removeEventListener('mousedown', handleClickOutside);
  }, []);

  const resetForm = () => {
    setFormData({
       id: '',
       name: '',
       email: '',
       role: activeTab === 'STUDENTS' ? UserRole.STUDENT : UserRole.TUTOR,
       program: '',
       dateOfBirth: ''
    });
    setSelectedDepartments(departments.length > 0 ? [departments[0].name] : []);
    setIsEditing(false);
    setEditingUserId(null);
    setEditingOriginalUser(null);
  };

  const openCreateModal = () => {
    resetForm();
    setShowModal(true);
  };

  const openEditModal = (userToEdit: User) => {
    setFormData({
        id: userToEdit.id,
        name: userToEdit.name,
        email: userToEdit.email,
        role: userToEdit.role,
        program: userToEdit.program || '',
        dateOfBirth: (userToEdit as Student).dateOfBirth || ''
    });
    // Parse comma-separated departments
    const depts = userToEdit.department ? userToEdit.department.split(',').map(d => d.trim()) : [];
    setSelectedDepartments(depts.length > 0 ? depts : (departments.length > 0 ? [departments[0].name] : []));
    
    setEditingUserId(userToEdit.id);
    setEditingOriginalUser(userToEdit);
    setIsEditing(true);
    setShowModal(true);
  };

  const handleSubmitUser = async (e: React.FormEvent) => {
    e.preventDefault();

    const v = validate(userFormSchema, formData);
    if (!v.success) { showToast((v as { success: false; error: string }).error, 'error'); return; }
    const safe = v.data;

    const departmentString = selectedDepartments.join(', ');

    if (isEditing && editingUserId) {
        // Update Existing — write to Firestore
        const origStudent = editingOriginalUser as Student | null;
        const updates: any = {
            name: formData.name,
            email: formData.email,
            role: formData.role,
            department: departmentString,
            program: formData.program || undefined,
            // Data integrity locks: only include dateOfBirth if it wasn't already set
            ...(!origStudent?.dateOfBirth && formData.dateOfBirth ? { dateOfBirth: formData.dateOfBirth } : {}),
        };
        try {
            await updateStudentProfile(editingUserId, updates);
            const updatedUsers = users.map(u => {
                if (u.id === editingUserId) {
                    return { ...u, ...updates, avatarUrl: u.avatarUrl } as User;
                }
                return u;
            });
            setUsers(updatedUsers);
            showToast(`User updated successfully.`, 'success');
        } catch (err: unknown) {
            console.error("Failed to update user:", err);
            showToast(`Failed to update user: ${err instanceof Error ? err.message : 'Unknown error'}`, 'error');
            return;
        }
    } else {
        // Create New
        let uniqueId = formData.id;
        if (!uniqueId) {
             const prefix = formData.role === UserRole.STUDENT ? 'S' : 'U';
             uniqueId = `${prefix}${Date.now().toString().slice(-6)}${Math.floor(Math.random() * 99)}`;
        }
        
        if (users.some(u => u.id === uniqueId)) {
            showToast("Error: User ID already exists.", 'error');
            return;
        }

        const createdUser: any = {
          id: uniqueId,
          name: formData.name,
          email: formData.email,
          role: formData.role,
          department: departmentString,
          program: formData.program,
          dateOfBirth: formData.dateOfBirth,
          avatarUrl: `https://ui-avatars.com/api/?name=${formData.name.replace(' ', '+')}&background=random`,
          
          // DEFAULT SECURITY SETTINGS
          mustChangePassword: true
        };

        if (formData.role === UserRole.STUDENT) {
            createdUser.studentId = uniqueId;
            createdUser.gpa = 0;
            createdUser.cgpa = 0;
            createdUser.creditsEarned = 0;
            createdUser.status = 'Active';
            createdUser.academicStanding = 'GOOD_STANDING';
            createdUser.attendanceDaysMissed = 0;
            createdUser.failedCoursesCount = 0;
            createdUser.isDeferred = false;
        }
    
        // Create in Firebase Auth + Firestore
        try {
            const result = await bulkCreateUsers([createdUser]);
            const updatedUsers = [createdUser, ...users];
            setUsers(updatedUsers);
            if (result.credentials.length > 0) {
              setCreatedCredentials(result.credentials);
              showToast(`User ${createdUser.name} created successfully with ID: ${createdUser.id}. Temporary password: ${result.credentials[0].tempPassword}`, 'success');
            } else {
              showToast(`User ${createdUser.name} created successfully with ID: ${createdUser.id}. Existing auth account was not changed.`, 'success');
            }
        } catch (err: unknown) {
            console.error("Failed to create user:", err);
            showToast(`Failed to create user: ${err instanceof Error ? err.message : 'Unknown error'}`, 'error');
            return;
        }
    }

    setShowModal(false);
    resetForm();
  };

  const toggleDepartment = (deptName: string) => {
      setSelectedDepartments(prev => {
          if (prev.includes(deptName)) {
              return prev.filter(d => d !== deptName);
          } else {
              return [...prev, deptName];
          }
      });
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
      console.error('Password reset failed:', error);
      showToast(error?.message || 'Failed to reset password. The user may not have logged in yet.', 'error');
    } finally {
      setIsResettingPassword(false);
    }
  };

  const handleImpersonate = (targetUser: User) => {
    setConfirmAction({ type: 'impersonate', target: targetUser });
  };

  const executeConfirmAction = async () => {
    if (!confirmAction) return;
    const { type, target, targetId } = confirmAction;
    setConfirmAction(null);

    switch (type) {
      case 'impersonate':
        if (target) { login(target); navigate('/'); }
        break;
      case 'delete': {
        const delId = targetId || target?.id;
        if (!delId) return;
        try {
          await SystemIntegrity.deleteStudentFullProfile(delId);
          setUsers(prev => prev.filter(u => u.id !== delId));
          showToast("User profile and all associated data deleted successfully.", 'success');
        } catch (error) {
          console.error("Delete failed", error);
          showToast(extractErrorMessage(error, 'Failed to remove user. Please contact IT support.'), 'error');
        }
        break;
      }
      case 'promote':
        if (target) {
          const updatedUsers = users.map(u => u.id === target.id ? { ...u, role: UserRole.HOD } : u);
          setUsers(updatedUsers);
          localStorage.setItem('uniflow_all_users', JSON.stringify(updatedUsers));
          showToast(`${target.name} is now an HOD.`, 'success');
        }
        break;
      case 'scan':
        setIsProcessing(true);
        try {
          const report = await SystemIntegrity.runDataIntegrityScan();
          let msg = `Scan Complete!\n\nOrphaned Results (Invalid Courses): ${report.orphanedResults.length}\nGhost Registrations (Missing Courses): ${report.ghostRegistrations}`;
          if (report.orphanedResults.length > 0) {
            msg += `\n\nFirst 5 Orphans:\n${report.orphanedResults.slice(0,5).join('\n')}`;
          }
          showToast(msg, 'success');
        } catch (e) {
          console.error(e);
          showToast(extractErrorMessage(e, 'System scan failed. Please contact IT support.'), 'error');
        } finally {
          setIsProcessing(false);
        }
        break;
      case 'purgeGhosts':
        setIsProcessing(true);
        try {
          const count = await SystemIntegrity.purgeOrphanedResults();
          showToast(`Cleanup Success! Deleted ${count} ghost records.`, 'success');
        } catch (e) {
          console.error("Purge Error:", e);
          showToast(extractErrorMessage(e, 'Failed to remove user data. Please contact IT support.'), 'error');
        } finally {
          setIsProcessing(false);
        }
        break;
    }
  };

  const handleDelete = (userId: string) => {
    const target = users.find(u => u.id === userId);
    setConfirmAction({ type: 'delete', target, targetId: userId });
  };

  const handlePromoteToHOD = (targetUser: User) => {
    setConfirmAction({ type: 'promote', target: targetUser });
  };

  // --- INTEGRITY SCAN ---
  const handleIntegrityScan = () => {
    setConfirmAction({ type: 'scan' });
  };

  // --- PURGE GHOSTS ---
  const handlePurgeGhosts = () => {
    setConfirmAction({ type: 'purgeGhosts' });
  };

  // --- CSV TEMPLATE DOWNLOAD ---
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
        sampleRow = `"Doe, John",john.doe@ntcbolga.edu,2024001,STUDENT,Nursing,"${selectedProgramForTemplate}",2000-01-31,ADM/2024/001,,FEMALE,,GOVERNMENT,2024,`;
        break;
      case 'TUTOR':
        sampleRow = `"Smith, Jane",jane.smith@ntcbolga.edu,,TUTOR,Midwifery,,`;
        break;
      case 'HOD':
        sampleRow = `"Grant, Alan",alan.grant@ntcbolga.edu,,HOD,Public Health,,`;
        break;
    }

    const csvContent = `data:text/csv;charset=utf-8,${headers}\n${sampleRow}`;
    const encodedUri = encodeURI(csvContent);
    const link = document.createElement("a");
    link.setAttribute("href", encodedUri);
    const fileName = role === 'STUDENT' 
        ? `uniflow_student_template_${selectedProgramForTemplate.replace(/[^a-z0-9]/gi, '_').toLowerCase()}.csv` 
        : `uniflow_template_${role.toLowerCase()}.csv`;
    
    link.setAttribute("download", fileName);
    document.body.appendChild(link);
    link.click();
    document.body.removeChild(link);
    setShowTemplateMenu(false);
  };

  // --- BULK UPLOAD LOGIC ---
  const handleBulkUploadClick = () => {
    fileInputRef.current?.click();
  };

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
        
        if (lines.length < 2) {
            showToast("File is empty or missing headers.", 'warning');
            setIsProcessing(false);
            return;
        }

        const headerLine = lines[0];
        const headers = headerLine.split(',').map(h => h.trim().toLowerCase().replace(/[^a-z0-9]/g, ''));
        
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

        if (idxName === -1 || idxEmail === -1) {
            showToast("Error: CSV must contain at least 'Name' and 'Email' columns.", 'warning');
            setIsProcessing(false);
            return;
        }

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
            const line = lines[i];
            const parts = parseCSVLine(line);
            
            const rawName = parts[idxName];
            const rawEmail = parts[idxEmail];
            
            if (!rawName || !rawEmail) {
                errors.push(`Row ${i + 1}: Missing Name or Email`);
                continue;
            }

            if (existingEmails.has(rawEmail.toLowerCase())) {
                errors.push(`Row ${i + 1}: Duplicate Email (${rawEmail})`);
                continue;
            }

            let role = UserRole.STUDENT;
            if (idxRole !== -1 && parts[idxRole]) {
                const r = parts[idxRole].toUpperCase();
                if (Object.values(UserRole).includes(r as UserRole)) {
                    role = r as UserRole;
                }
            }

            let id = '';
            if (idxId !== -1 && parts[idxId]) {
                id = parts[idxId];
                if (existingIds.has(id.toLowerCase())) {
                    errors.push(`Row ${i + 1}: Duplicate ID (${id})`);
                    continue;
                }
            } else {
                const prefix = role === UserRole.STUDENT ? 'S' : 'U';
                id = `${prefix}${Date.now().toString().slice(-6)}${Math.floor(Math.random() * 999)}`;
            }

            const dept = (idxDept !== -1 && parts[idxDept]) ? parts[idxDept] : 'General';
            const program = (idxProgram !== -1 && parts[idxProgram]) ? parts[idxProgram] : '';
            const dob = (idxDob !== -1 && parts[idxDob]) ? parts[idxDob] : undefined;
            const admissionNumber = (idxAdmissionNumber !== -1 && parts[idxAdmissionNumber]) ? parts[idxAdmissionNumber] : undefined;
            const nationalId = (idxNationalId !== -1 && parts[idxNationalId]) ? parts[idxNationalId] : undefined;
            const sex = (idxSex !== -1 && parts[idxSex]) ? parts[idxSex].toUpperCase() as 'MALE' | 'FEMALE' : undefined;
            const address = (idxAddress !== -1 && parts[idxAddress]) ? parts[idxAddress] : undefined;
            const sponsorType = (idxSponsor !== -1 && parts[idxSponsor]) ? parts[idxSponsor].toUpperCase() as Student['sponsorType'] : undefined;
            const admissionYear = (idxAdmYear !== -1 && parts[idxAdmYear]) ? parseInt(parts[idxAdmYear]) || undefined : undefined;
            const nmcIndexNumber = (idxNmc !== -1 && parts[idxNmc]) ? parts[idxNmc] : undefined;

            const newUser: any = {
                id,
                name: rawName,
                email: rawEmail,
                role,
                department: dept,
                program,
                ...(dob && { dateOfBirth: dob }),
                ...(admissionNumber && { admissionNumber }),
                ...(nationalId && { nationalId }),
                ...(sex && { sex }),
                ...(address && { address }),
                ...(sponsorType && { sponsorType }),
                ...(admissionYear && { admissionYear }),
                ...(nmcIndexNumber && { nmcIndexNumber }),
                avatarUrl: `https://ui-avatars.com/api/?name=${rawName.replace(' ', '+')}&background=random`,
                mustChangePassword: true
            };

            if (role === UserRole.STUDENT) {
                newUser.studentId = id;
                newUser.gpa = 0;
                newUser.cgpa = 0;
                newUser.creditsEarned = 0;
                newUser.status = 'Active';
                newUser.academicStanding = 'GOOD_STANDING';
                newUser.attendanceDaysMissed = 0;
                newUser.failedCoursesCount = 0;
                newUser.isDeferred = false;
            }

            validUsers.push(newUser); 
        }

        setImportPreview(validUsers);
        setImportErrors(errors);
        setImportStep('PREVIEW');

      } catch (error) {
        console.error("Parse error", error);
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
          const updatedUsers = [...importPreview, ...users];
          setUsers(updatedUsers);
          localStorage.setItem('uniflow_all_users', JSON.stringify(updatedUsers));
          
          if (result.credentials.length > 0) {
              setCreatedCredentials(result.credentials);
          }
          showToast(`Successfully imported ${importPreview.length} users. Temporary passwords generated for ${result.credentials.length} new auth accounts.`, 'success');
          setImportStep('IDLE');
          setImportPreview([]);
          setImportErrors([]);
      } catch (e) {
          console.error(e);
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
      // Reuse existing file handler by creating a synthetic event-like call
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
          
          const nonStudentUsers = users.filter(u => u.role !== UserRole.STUDENT);
          setUsers(nonStudentUsers);
          localStorage.setItem('uniflow_all_users', JSON.stringify(nonStudentUsers));
          
          const keysToRemove: string[] = [];
          for (let i = 0; i < localStorage.length; i++) {
              const key = localStorage.key(i);
              if (key && key.startsWith('uniflow_')) {
                  if (key !== 'uniflow_all_users' && key !== 'uniflow_academic_config' && key !== 'uniflow_theme') {
                      keysToRemove.push(key);
                  }
              }
          }
          keysToRemove.forEach(k => localStorage.removeItem(k));

          setShowPurgeModal(false);
          setPurgeConfirmationText('');
          showToast(`System Purge Complete. Removed ${deletedCount} student records and associated data.`, 'success');
      } catch (e) {
          console.error("Purge failed", e);
          showToast(extractErrorMessage(e, 'System purge failed. Please contact IT support.'), 'error');
      } finally {
          setIsProcessing(false);
      }
  };

  const filteredUsers = users.filter(u => {
    // Basic Tab Filter
    let matchesTab = activeTab === 'STUDENTS' ? u.role === UserRole.STUDENT : u.role !== UserRole.STUDENT;
    if (!matchesTab) return false;

    // Registration Progress Filter (Incoming Interaction)
    if (activeTab === 'STUDENTS' && showUnregisteredOnly) {
        const sId = (u as Student).studentId || u.id;
        if (registeredIds.includes(sId)) return false;
    }

    // Role-based scope (HOD)
    if (user?.role === UserRole.HOD) {
        if (u.department !== user.department) return false;
    }

    // Search Term
    const matchesSearch = u.name.toLowerCase().includes(searchTerm.toLowerCase()) || 
                          u.email.toLowerCase().includes(searchTerm.toLowerCase()) ||
                          u.id.toLowerCase().includes(searchTerm.toLowerCase());
    
    return matchesSearch;
  });

  // Reset page when filters change
  useEffect(() => { setCurrentPage(1); }, [searchTerm, activeTab, showUnregisteredOnly]);

  const totalPages = Math.max(1, Math.ceil(filteredUsers.length / pageSize));
  const paginatedUsers = filteredUsers.slice((currentPage - 1) * pageSize, currentPage * pageSize);

  const getRoleBadge = (role: UserRole) => {
      switch (role) {
          case UserRole.ADMIN: return 'bg-red-100 text-red-700 dark:bg-red-900/30 dark:text-red-400';
          case UserRole.HOD: return 'bg-purple-100 text-purple-700 dark:bg-purple-900/30 dark:text-purple-400';
          case UserRole.TUTOR: return 'bg-blue-100 text-blue-700 dark:bg-blue-900/30 dark:text-blue-400';
          case UserRole.STUDENT: return 'bg-emerald-100 text-emerald-700 dark:bg-emerald-900/30 dark:text-emerald-400';
          default: return 'bg-slate-100 text-slate-700';
      }
  };

  const formatDate = (isoString?: string) => {
      if (!isoString) return '-';
      const d = new Date(isoString);
      if (isNaN(d.getTime())) return isoString; 
      return d.toLocaleDateString('en-GB', { day: '2-digit', month: '2-digit', year: 'numeric' });
  };

  return (
    <div className="space-y-5 pb-24">
      {/* SYSTEM HEALTH SECTION */}
      {user?.role === UserRole.ADMIN && (
          <Card variant="panel">
              <div className="flex flex-col md:flex-row justify-between items-center gap-4">
                  <div>
                      <h3 className="text-lg font-bold text-slate-900 dark:text-white flex items-center gap-2">
                          <i className="fa-solid fa-stethoscope text-emerald-600"></i> System Health & Integrity
                      </h3>
                      <p className="text-sm text-slate-500">Scan database for orphaned results and missing course references.</p>
                  </div>
                  <div className="flex gap-3">
                      <Button
                          onClick={handleIntegrityScan}
                          disabled={isProcessing}
                          loading={isProcessing}
                          icon="fa-solid fa-check-double"
                          className="bg-emerald-600 hover:bg-emerald-700 border-transparent"
                      >
                          Run Integrity Scan
                      </Button>
                      <Button
                          onClick={handlePurgeGhosts}
                          disabled={isProcessing}
                          icon="fa-solid fa-broom"
                          className="bg-amber-600 hover:bg-amber-700 border-transparent"
                      >
                          Purge Ghosts
                      </Button>
                  </div>
              </div>
          </Card>
      )}

      <input
          type="file"
          ref={fileInputRef}
          onChange={handleFileChange}
          accept=".csv"
          className="hidden"
      />

      <TemporaryCredentialsModal
        credentials={createdCredentials}
        onClose={() => setCreatedCredentials([])}
      />

      {/* Drag-and-Drop Upload Zone (visible when IDLE, admin only) */}
      {user?.role === UserRole.ADMIN && importStep === 'IDLE' && (
        <div
          onDrop={handleDrop}
          onDragOver={handleDragOver}
          onDragLeave={handleDragLeave}
          onClick={handleBulkUploadClick}
          className={`
            relative cursor-pointer rounded-[24px] border-2 border-dashed bg-white/95 dark:bg-slate-800 p-6 text-center shadow-soft transition-all duration-200
            ${isDragging
              ? 'border-brand-500 bg-brand-50 dark:bg-brand-900/20 scale-[1.01]'
              : 'border-[#bec9c5] dark:border-slate-700 hover:border-brand-400 hover:bg-[#f1f8f7] dark:hover:bg-slate-800/50'}
          `}
        >
          <div className="flex flex-col items-center gap-2">
            <div className={`w-12 h-12 rounded-2xl flex items-center justify-center transition-colors ${isDragging ? 'bg-brand-100 dark:bg-brand-900/40 text-brand-600' : 'bg-[#f1f8f7] dark:bg-slate-800 text-slate-400'}`}>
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
            <div className="absolute inset-0 bg-white/85 dark:bg-slate-900/80 rounded-[24px] flex items-center justify-center">
              <i className="fa-solid fa-spinner animate-spin text-brand-600 text-xl mr-2"></i>
              <span className="text-sm font-medium text-slate-600 dark:text-slate-300">Processing...</span>
            </div>
          )}
        </div>
      )}

      <PageHeader
        title="User Management"
        icon="fa-solid fa-users-gear"
        subtitle={user?.role === UserRole.HOD ? `Managing ${user.department} Department` : 'Manage and configure system users.'}
        actions={
          <div className="flex flex-wrap gap-3">
             {user?.role === UserRole.ADMIN && (
                <div className="relative" ref={templateMenuRef}>
                    <Button
                        variant="outline"
                        onClick={() => setShowTemplateMenu(!showTemplateMenu)}
                        icon="fa-solid fa-file-arrow-down"
                        iconRight="fa-solid fa-chevron-down"
                    >
                        <span className="hidden sm:inline">Templates</span>
                    </Button>

                    {showTemplateMenu && (
                        <div className="absolute right-0 mt-2 w-72 bg-white dark:bg-slate-800 rounded-2xl shadow-soft-lg border border-[#bec9c5]/70 dark:border-slate-700 z-50 overflow-hidden">
                            <div className="py-1">
                            <div className="px-4 py-2 text-xs font-bold text-slate-400 uppercase tracking-wider bg-[#f1f8f7] dark:bg-slate-900 border-b border-[#bec9c5]/60 dark:border-slate-800">
                                Data Integrity Mode
                            </div>

                            <div className="p-3 border-b border-[#bec9c5]/60 dark:border-slate-800">
                                <Select
                                    label="Select Target Program (Required)"
                                    value={selectedProgramForTemplate}
                                    onChange={(e) => setSelectedProgramForTemplate(e.target.value)}
                                    placeholder="-- Choose Program --"
                                    options={allPrograms.map(p => ({ value: p, label: p }))}
                                />
                            </div>

                            <button
                                onClick={() => downloadTemplate('STUDENT')}
                                className="w-full text-left px-4 py-3 text-sm flex items-center transition hover:bg-[#f1f8f7] dark:hover:bg-slate-700 text-slate-700 dark:text-slate-300"
                            >
                                <i className="fa-solid fa-graduation-cap w-5 text-center mr-2 text-emerald-600"></i>
                                <div>
                                    <span className="block font-medium">Download Student Template</span>
                                    <span className="text-xs text-slate-500">Includes Program & DOB</span>
                                </div>
                            </button>

                            <div className="border-t border-[#bec9c5]/60 dark:border-slate-800 my-1"></div>

                            <button onClick={() => downloadTemplate('TUTOR')} className="w-full text-left px-4 py-2 text-sm text-slate-700 dark:text-slate-300 hover:bg-[#f1f8f7] dark:hover:bg-slate-700 flex items-center">
                                <i className="fa-solid fa-chalkboard-user w-5 text-center mr-2 text-blue-600"></i>
                                Tutor Template
                            </button>
                            <button onClick={() => downloadTemplate('HOD')} className="w-full text-left px-4 py-2 text-sm text-slate-700 dark:text-slate-300 hover:bg-[#f1f8f7] dark:hover:bg-slate-700 flex items-center">
                                <i className="fa-solid fa-user-tie w-5 text-center mr-2 text-purple-600"></i>
                                HOD Template
                            </button>
                            </div>
                        </div>
                    )}
                </div>
             )}

             {user?.role === UserRole.ADMIN && (
                <Button
                    variant="outline"
                    onClick={handleBulkUploadClick}
                    disabled={isProcessing}
                    loading={isProcessing}
                    icon="fa-solid fa-file-csv"
                >
                    <span className="hidden sm:inline">Bulk Import</span>
                </Button>
             )}

            <Button
                variant="primary"
                onClick={openCreateModal}
                icon="fa-solid fa-user-plus"
            >
                Add User
            </Button>
          </div>
        }
      />

      {importStep === 'PREVIEW' && (
          <Card padding="none" variant="panel" className="shadow-soft-lg animate-slide-up">
              <div className="p-4 bg-[#f1f8f7] dark:bg-brand-900/20 border-b border-[#bec9c5]/70 dark:border-brand-800 flex justify-between items-center">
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
                        onClick={() => { setImportStep('IDLE'); setImportPreview([]); setImportErrors([]); }}
                      >
                          Cancel
                      </Button>
                      <Button
                        variant="primary"
                        size="sm"
                        onClick={handleCommitImport}
                        disabled={importPreview.length === 0}
                      >
                          Commit Import
                      </Button>
                  </div>
              </div>

              <div className="grid grid-cols-1 md:grid-cols-2">
                  <div className="p-4 border-r border-[#bec9c5]/70 dark:border-slate-700 max-h-60 overflow-y-auto">
                      <h4 className="text-xs font-bold uppercase text-slate-500 mb-2">Valid Records ({importPreview.length})</h4>
                      <table className="w-full text-xs text-left">
                          <thead>
                              <tr className="text-slate-400 border-b border-[#bec9c5]/60 dark:border-slate-800">
                                  <th className="py-1">Name</th>
                                  <th className="py-1">Program</th>
                                  <th className="py-1">DOB</th>
                              </tr>
                          </thead>
                          <tbody>
                              {importPreview.slice(0, 20).map((u, i) => (
                                  <tr key={i} className="border-b border-slate-50 dark:border-slate-800">
                                      <td className="py-1 text-slate-900 dark:text-white truncate max-w-[100px]">{u.name}</td>
                                      <td className="py-1 text-slate-500 truncate max-w-[100px]">{u.program || '-'}</td>
                                      <td className="py-1 text-slate-500 truncate max-w-[80px]">{(u as Student).dateOfBirth || '-'}</td>
                                  </tr>
                              ))}
                              {importPreview.length > 20 && (
                                  <tr><td colSpan={3} className="text-center py-2 text-slate-400 italic">...and {importPreview.length - 20} more</td></tr>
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
      )}

      {/* TABS & SEARCH */}
      <div className="space-y-4">
          <div className="flex max-w-full overflow-x-auto rounded-2xl border border-[#bec9c5]/70 bg-white p-1 shadow-soft dark:border-slate-700 dark:bg-slate-800">
              <button
                  onClick={() => setActiveTab('STUDENTS')}
                  className={`shrink-0 px-4 sm:px-6 py-3 text-sm font-bold uppercase tracking-wide transition-all border-b-2 ${
                      activeTab === 'STUDENTS'
                      ? 'border-transparent rounded-xl bg-brand-600 text-white shadow-soft dark:text-white'
                      : 'border-transparent text-slate-500 hover:text-slate-700 hover:bg-[#f1f8f7] dark:text-slate-400 dark:hover:bg-slate-700'
                  }`}
              >
                  <i className="fa-solid fa-user-graduate mr-2"></i> Student Management
              </button>
              <button
                  onClick={() => setActiveTab('STAFF')}
                  className={`shrink-0 px-4 sm:px-6 py-3 text-sm font-bold uppercase tracking-wide transition-all border-b-2 ${
                      activeTab === 'STAFF'
                      ? 'border-transparent rounded-xl bg-brand-600 text-white shadow-soft dark:text-white'
                      : 'border-transparent text-slate-500 hover:text-slate-700 hover:bg-[#f1f8f7] dark:text-slate-400 dark:hover:bg-slate-700'
                  }`}
              >
                  <i className="fa-solid fa-chalkboard-user mr-2"></i> Staff Management
              </button>
          </div>

          <Card variant="panel">
              <div className="flex flex-col md:flex-row gap-4 items-center">
                  <div className="flex-1">
                      <Input
                        type="text"
                        icon="fa-solid fa-magnifying-glass"
                        placeholder={activeTab === 'STUDENTS' ? "Search Students by Name, Index Number or Email..." : "Search Staff..."}
                        value={searchTerm}
                        onChange={(e) => setSearchTerm(e.target.value)}
                      />
                  </div>
                  {activeTab === 'STUDENTS' && (
                      <label className="flex items-center gap-2 cursor-pointer bg-[#f1f8f7] dark:bg-slate-900 px-3 py-2 rounded-xl border border-[#bec9c5] dark:border-slate-700">
                          <input
                            type="checkbox"
                            checked={showUnregisteredOnly}
                            onChange={(e) => setShowUnregisteredOnly(e.target.checked)}
                            className="rounded text-brand-600 focus:ring-brand-500"
                          />
                          <span className="text-sm font-medium text-slate-700 dark:text-slate-300">Show Unregistered Only</span>
                          {showUnregisteredOnly && (
                              <span className="ml-1 flex h-2 w-2 rounded-full bg-amber-500"></span>
                          )}
                      </label>
                  )}
              </div>
          </Card>
      </div>

      <Card padding="none" variant="panel">
        <div className="overflow-x-auto">
          <table className="w-full text-left text-sm">
            <thead className="bg-[#f1f8f7] dark:bg-slate-900/50 text-slate-500 dark:text-slate-400 font-medium">
              <tr>
                {activeTab === 'STUDENTS' ? (
                    <>
                        <th className="px-6 py-4">Index Number</th>
                        <th className="px-6 py-4">Full Name</th>
                        <th className="px-6 py-4">Date of Birth</th>
                        <th className="px-6 py-4">Department / Program</th>
                        <th className="px-6 py-4">Status</th>
                    </>
                ) : (
                    <>
                        <th className="px-6 py-4">Staff User</th>
                        <th className="px-6 py-4">Role</th>
                        <th className="px-6 py-4">Department</th>
                    </>
                )}
                <th className="px-6 py-4 text-right">Actions</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-[#bec9c5]/50 dark:divide-slate-700">
              {filteredUsers.length === 0 ? (
                  <tr>
                      <td colSpan={6}>
                          <EmptyState
                            icon="fa-solid fa-user-slash"
                            title="No matching users found"
                            description="Try adjusting your search or filters."
                          />
                      </td>
                  </tr>
              ) : (
                paginatedUsers.map((u) => {
                    const isRegistered = registeredIds.includes((u as Student).studentId || u.id);

                    return (
                        <tr key={u.id} className="hover:bg-[#f1f8f7]/80 dark:hover:bg-slate-800/50 transition">
                        {activeTab === 'STUDENTS' ? (
                            <>
                                <td className="px-6 py-4 font-mono font-bold text-slate-700 dark:text-slate-300">
                                    {u.id}
                                </td>
                                <td className="px-6 py-4">
                                    <div className="flex items-center gap-3">
                                        <img src={u.avatarUrl || `https://ui-avatars.com/api/?name=${u.name}`} alt="" className="w-8 h-8 rounded-full bg-slate-200" />
                                        <div className="flex flex-col">
                                            <span className="font-bold text-slate-900 dark:text-white">{u.name}</span>
                                            <span className="text-xs text-slate-500">{u.email}</span>
                                        </div>
                                    </div>
                                </td>
                                <td className="px-6 py-4 text-slate-600 dark:text-slate-400">
                                    {formatDate((u as Student).dateOfBirth)}
                                </td>
                                <td className="px-6 py-4">
                                    <div className="flex flex-col">
                                        <span className="font-medium text-slate-900 dark:text-white">{u.department || 'Unassigned'}</span>
                                        <span className="text-xs text-slate-500">{u.program || '-'}</span>
                                    </div>
                                </td>
                                <td className="px-6 py-4">
                                    <Badge variant={isRegistered ? 'success' : 'warning'} size="sm">
                                        {isRegistered ? 'Registered' : 'Pending'}
                                    </Badge>
                                </td>
                            </>
                        ) : (
                            <>
                                <td className="px-6 py-4">
                                    <div className="flex items-center gap-3">
                                    <img src={u.avatarUrl || `https://ui-avatars.com/api/?name=${u.name}`} alt="" className="w-8 h-8 rounded-full bg-slate-200" />
                                    <div>
                                        <p className="text-sm font-bold text-slate-900 dark:text-white">{u.name}</p>
                                        <p className="text-xs text-slate-500">{u.email}</p>
                                    </div>
                                    </div>
                                </td>
                                <td className="px-6 py-4">
                                    <Badge variant={
                                        u.role === UserRole.ADMIN ? 'danger' :
                                        u.role === UserRole.HOD ? 'default' :
                                        u.role === UserRole.TUTOR ? 'info' :
                                        u.role === UserRole.STUDENT ? 'success' : 'neutral'
                                    }>
                                        {u.role}
                                    </Badge>
                                </td>
                                <td className="px-6 py-4 text-slate-600 dark:text-slate-400 text-sm">
                                    {u.department || 'General'}
                                </td>
                            </>
                        )}

                        <td className="px-6 py-4 text-right flex justify-end gap-2">
                            <Button variant="ghost" size="sm" onClick={() => openEditModal(u)} title="Edit" icon="fa-solid fa-pen" />
                            <GuardedUI requiredPrivilege="users.reset_password">
                              {u.id !== user?.id && (
                                <Button variant="ghost" size="sm" onClick={() => openResetPasswordModal(u)} title="Reset Password" icon="fa-solid fa-key" className="hover:text-amber-600" />
                              )}
                            </GuardedUI>
                            {u.role === UserRole.TUTOR && user?.role === UserRole.ADMIN && (
                                <Button variant="ghost" size="sm" onClick={() => handlePromoteToHOD(u)} title="Promote to HOD" icon="fa-solid fa-arrow-up-right-dots" className="hover:text-emerald-600" />
                            )}
                            {u.id !== user?.id && (
                                <Button variant="ghost" size="sm" onClick={() => handleImpersonate(u)} title="Impersonate" icon="fa-solid fa-mask" className="hover:text-purple-600" />
                            )}
                            {u.id !== user?.id && user?.role === UserRole.ADMIN && (
                                <Button variant="ghost" size="sm" onClick={() => handleDelete(u.id)} title="Delete" icon="fa-solid fa-trash" className="hover:text-red-600" />
                            )}
                        </td>
                        </tr>
                    );
                })
              )}
            </tbody>
          </table>
        </div>

        {/* Pagination */}
        {totalPages > 1 && (
          <div className="flex items-center justify-between px-6 py-3 border-t border-[#bec9c5]/60 dark:border-slate-700 bg-[#f1f8f7]/70 dark:bg-slate-900/30">
            <p className="text-xs text-slate-500">
              Showing {(currentPage - 1) * pageSize + 1}–{Math.min(currentPage * pageSize, filteredUsers.length)} of {filteredUsers.length}
            </p>
            <div className="flex items-center gap-1">
              <button
                onClick={() => setCurrentPage(p => Math.max(1, p - 1))}
                disabled={currentPage === 1}
                className="px-2.5 py-1.5 text-xs rounded-xl border border-[#bec9c5] dark:border-slate-700 disabled:opacity-40 hover:bg-[#f1f8f7] dark:hover:bg-slate-800 transition-colors"
              >
                <i className="fa-solid fa-chevron-left"></i>
              </button>
              {Array.from({ length: Math.min(totalPages, 5) }, (_, i) => {
                let page: number;
                if (totalPages <= 5) { page = i + 1; }
                else if (currentPage <= 3) { page = i + 1; }
                else if (currentPage >= totalPages - 2) { page = totalPages - 4 + i; }
                else { page = currentPage - 2 + i; }
                return (
                  <button
                    key={page}
                    onClick={() => setCurrentPage(page)}
                    className={`px-3 py-1.5 text-xs rounded-lg border transition-colors ${
                      currentPage === page
                        ? 'bg-brand-600 text-white border-brand-600'
                        : 'border-[#bec9c5] dark:border-slate-700 hover:bg-[#f1f8f7] dark:hover:bg-slate-800'
                    }`}
                  >
                    {page}
                  </button>
                );
              })}
              <button
                onClick={() => setCurrentPage(p => Math.min(totalPages, p + 1))}
                disabled={currentPage === totalPages}
                className="px-2.5 py-1.5 text-xs rounded-xl border border-[#bec9c5] dark:border-slate-700 disabled:opacity-40 hover:bg-[#f1f8f7] dark:hover:bg-slate-800 transition-colors"
              >
                <i className="fa-solid fa-chevron-right"></i>
              </button>
            </div>
          </div>
        )}
      </Card>

      <Modal
        isOpen={showModal}
        onClose={() => setShowModal(false)}
        title={isEditing ? 'Edit User' : 'Add New User'}
        size="lg"
        footer={
          <>
            <Button variant="secondary" onClick={() => setShowModal(false)}>Cancel</Button>
            <Button variant="primary" onClick={handleSubmitUser}>{isEditing ? 'Save Changes' : 'Create User'}</Button>
          </>
        }
      >
            <form onSubmit={handleSubmitUser} className="space-y-4">

              <Input
                label={formData.role === UserRole.STUDENT ? 'Index Number (Student ID)' : 'Staff ID'}
                type="text"
                value={formData.id}
                onChange={(e) => setFormData({...formData, id: e.target.value})}
                className={isEditing ? 'font-mono opacity-70' : 'font-mono'}
                placeholder={isEditing ? '' : 'Leave empty to auto-generate'}
                readOnly={isEditing}
                disabled={isEditing}
                helperText={isEditing ? 'ID cannot be changed.' : undefined}
              />

              <Input
                label="Full Name"
                type="text"
                required
                value={formData.name}
                onChange={(e) => setFormData({...formData, name: e.target.value})}
              />

              {formData.role === UserRole.STUDENT && (
                  <Input
                    label={isEditing && (editingOriginalUser as Student)?.dateOfBirth ? 'Date of Birth (Locked)' : 'Date of Birth'}
                    type="date"
                    required={!isEditing || !(editingOriginalUser as Student)?.dateOfBirth}
                    value={formData.dateOfBirth}
                    onChange={(e) => setFormData({...formData, dateOfBirth: e.target.value})}
                    disabled={isEditing && !!(editingOriginalUser as Student)?.dateOfBirth}
                    iconRight={isEditing && (editingOriginalUser as Student)?.dateOfBirth ? 'fa-solid fa-lock' : undefined}
                    helperText={isEditing && (editingOriginalUser as Student)?.dateOfBirth ? 'Locked after initial setup. Contact admin to change.' : undefined}
                  />
              )}

              <Input
                label="Email"
                type="email"
                required
                value={formData.email}
                onChange={(e) => setFormData({...formData, email: e.target.value})}
              />

              <div className="grid grid-cols-2 gap-4">
                <div>
                  {activeTab === 'STUDENTS' ? (
                    <Input
                      label="Role"
                      value="STUDENT"
                      disabled
                    />
                  ) : (
                    <Select
                      label="Role"
                      value={formData.role}
                      onChange={(e) => setFormData({...formData, role: e.target.value as UserRole})}
                      disabled={isEditing && formData.role === UserRole.STUDENT}
                      options={[UserRole.TUTOR, UserRole.HOD, UserRole.ADMIN].map(r => ({ value: r, label: r }))}
                    />
                  )}
                </div>
                <div>
                  <label className="block text-sm font-medium text-slate-700 dark:text-slate-300 mb-1">Departments</label>
                  <div className="border border-slate-200 dark:border-slate-600 rounded-lg p-2 max-h-32 overflow-y-auto bg-white dark:bg-slate-700">
                      {departments.map(dept => (
                          <label key={dept.id} className="flex items-center space-x-2 p-1 hover:bg-slate-100 dark:hover:bg-slate-600 rounded cursor-pointer">
                              <input
                                type="checkbox"
                                checked={selectedDepartments.includes(dept.name)}
                                onChange={() => toggleDepartment(dept.name)}
                                className="rounded text-brand-600 focus:ring-brand-500"
                              />
                              <span className="text-sm text-slate-700 dark:text-slate-300">{dept.name}</span>
                          </label>
                      ))}
                  </div>
                </div>
              </div>

              {formData.role === UserRole.STUDENT && (
                  <Select
                    label="Program of Study"
                    value={formData.program}
                    onChange={(e) => setFormData({...formData, program: e.target.value})}
                    placeholder="-- Select Program --"
                    options={allPrograms.map((prog) => ({ value: prog, label: prog }))}
                  />
              )}
            </form>
      </Modal>

      {activeTab === 'STUDENTS' && user?.role === UserRole.ADMIN && (
        <Card className="mt-12 border-2 border-red-100 dark:border-red-900/30 bg-red-50/50 dark:bg-red-900/10">
            <div className="flex items-start gap-4">
                <div className="p-3 bg-red-100 dark:bg-red-900/50 rounded-full text-red-600 dark:text-red-400">
                    <i className="fa-solid fa-triangle-exclamation text-xl"></i>
                </div>
                <div className="flex-1">
                    <h3 className="text-lg font-bold text-red-800 dark:text-red-300">System Danger Zone</h3>
                    <p className="text-sm text-red-700 dark:text-red-400 mt-1">
                        Ready to Go Live? Use this feature to wipe all <strong>Student</strong> data (users, registrations, results) while keeping Admin and HOD accounts intact.
                    </p>
                    <Button
                        variant="danger"
                        onClick={() => setShowPurgeModal(true)}
                        disabled={isProcessing}
                        loading={isProcessing}
                        icon="fa-solid fa-trash-can"
                        className="mt-4 shadow-lg shadow-red-500/20"
                    >
                        Purge Student Database
                    </Button>
                </div>
            </div>
        </Card>
      )}

      <Modal
          isOpen={showPurgeModal}
          onClose={() => { setShowPurgeModal(false); setPurgeConfirmationText(''); }}
          size="md"
          footer={
            <div className="flex gap-3 w-full">
                <Button
                    variant="secondary"
                    fullWidth
                    size="lg"
                    onClick={() => { setShowPurgeModal(false); setPurgeConfirmationText(''); }}
                >
                    Cancel
                </Button>
                <Button
                    variant="danger"
                    fullWidth
                    size="lg"
                    onClick={handleSystemPurge}
                    disabled={purgeConfirmationText !== 'DELETE' || isProcessing}
                    loading={isProcessing}
                    icon="fa-solid fa-trash-can"
                    className="shadow-lg shadow-red-500/30"
                >
                    Purge Data
                </Button>
            </div>
          }
      >
                  <div className="flex flex-col items-center text-center">
                      <div className="w-16 h-16 rounded-full bg-red-100 dark:bg-red-900/30 text-red-600 dark:text-red-500 flex items-center justify-center mb-4 animate-pulse">
                          <i className="fa-solid fa-radiation text-3xl"></i>
                      </div>
                      <h3 className="text-xl font-bold text-red-600 dark:text-red-500 mb-2">System Reset Imminent</h3>
                      <p className="text-slate-600 dark:text-slate-300 text-sm mb-4">
                          You are about to permanently delete <strong>ALL STUDENT RECORDS</strong>. This includes users, academic results, and course registrations.
                          <br/><br/>
                          <span className="font-bold text-red-600">This action cannot be undone.</span>
                      </p>

                      <div className="w-full bg-slate-100 dark:bg-slate-800 p-4 rounded-lg mb-4">
                          <Input
                              label='Type "DELETE" to confirm'
                              type="text"
                              value={purgeConfirmationText}
                              onChange={(e) => setPurgeConfirmationText(e.target.value)}
                              placeholder="DELETE"
                              className="text-center font-bold text-red-600 tracking-widest uppercase"
                          />
                      </div>
                  </div>
      </Modal>

      {/* Reset Password Modal */}
      <Modal
        isOpen={showResetPasswordModal}
        onClose={() => setShowResetPasswordModal(false)}
        title="Reset User Password"
        size="sm"
        footer={
          <div className="flex gap-3 w-full">
            <Button variant="ghost" fullWidth onClick={() => setShowResetPasswordModal(false)}>Cancel</Button>
            <Button
              variant="warning"
              fullWidth
              onClick={handleResetPassword}
              disabled={resetPasswordValue.length < 6 || isResettingPassword}
              loading={isResettingPassword}
              icon="fa-solid fa-key"
            >
              Reset Password
            </Button>
          </div>
        }
      >
        <div className="space-y-4">
          <div className="flex items-center gap-3 p-3 bg-[#f1f8f7] dark:bg-slate-800 rounded-2xl border border-[#bec9c5]/70 dark:border-slate-700">
            <div className="w-10 h-10 rounded-full bg-amber-100 dark:bg-amber-900/30 text-amber-600 flex items-center justify-center">
              <i className="fa-solid fa-user"></i>
            </div>
            <div>
              <p className="font-semibold text-slate-900 dark:text-white">{resetPasswordUser?.name}</p>
              <p className="text-xs text-slate-500">{resetPasswordUser?.email} &middot; {resetPasswordUser?.role}</p>
            </div>
          </div>
          <p className="text-sm text-slate-600 dark:text-slate-400">
            Set a temporary password for this user. They will be required to change it on their next login.
          </p>
          <Input
            label="New Temporary Password"
            type="password"
            value={resetPasswordValue}
            onChange={(e) => setResetPasswordValue(e.target.value)}
            placeholder="Minimum 6 characters"
            icon="fa-solid fa-lock"
          />
          {resetPasswordValue.length > 0 && resetPasswordValue.length < 6 && (
            <p className="text-xs text-red-500">Password must be at least 6 characters.</p>
          )}
        </div>
      </Modal>

      {/* Confirmation Dialogs (replacing window.confirm) */}
      <ConfirmDialog
        isOpen={confirmAction?.type === 'impersonate'}
        onConfirm={executeConfirmAction}
        onCancel={() => setConfirmAction(null)}
        title="Switch User Identity"
        message={`You are about to log in as ${confirmAction?.target?.name}. Your current session will end.`}
        confirmLabel="Switch User"
        variant="warning"
      />
      <ConfirmDialog
        isOpen={confirmAction?.type === 'delete'}
        onConfirm={executeConfirmAction}
        onCancel={() => setConfirmAction(null)}
        title="Delete User Permanently"
        message={`This will permanently remove ${confirmAction?.target?.name || 'this user'} and ALL their records (registrations, results, requests). This cannot be undone.`}
        confirmLabel="Delete User"
        variant="danger"
      />
      <ConfirmDialog
        isOpen={confirmAction?.type === 'promote'}
        onConfirm={executeConfirmAction}
        onCancel={() => setConfirmAction(null)}
        title="Promote to HOD"
        message={`Promote ${confirmAction?.target?.name} to Head of Department (HOD)? They will gain department-level approval permissions.`}
        confirmLabel="Promote"
        variant="info"
      />
      <ConfirmDialog
        isOpen={confirmAction?.type === 'scan'}
        onConfirm={executeConfirmAction}
        onCancel={() => setConfirmAction(null)}
        title="Run Integrity Scan"
        message="This will scan the database for orphaned results (grades for deleted courses) and ghost registrations. It may take a moment."
        confirmLabel="Run Scan"
        variant="warning"
      />
      <ConfirmDialog
        isOpen={confirmAction?.type === 'purgeGhosts'}
        onConfirm={executeConfirmAction}
        onCancel={() => setConfirmAction(null)}
        title="Purge Orphaned Records"
        message="This will permanently delete orphaned results (grades with no valid course registration). Ensure you have run the integrity scan first."
        confirmLabel="Purge Records"
        variant="danger"
      />
    </div>
  );
};

export default UserManagement;
