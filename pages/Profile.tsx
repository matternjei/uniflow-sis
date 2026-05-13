
import React, { useState, useEffect, useCallback } from 'react';
import { useAuth } from '../context/AuthContext';
import { useOutletContext } from 'react-router-dom';
import { User, Student, UserRole } from '../types';
import {
    updateStudentProfile,
    updateUserPassword as syncPasswordToFirestore,
} from '../services/dataService';
import { EmailAuthProvider, reauthenticateWithCredential, updatePassword } from 'firebase/auth';
import { auth } from '../firebaseConfig';
import {
    isWebAuthnSupported,
    registerPasskey,
    listPasskeys,
    removePasskey,
    type PasskeyInfo,
} from '../services/webauthnService';
import { useToast } from '../components/Toast';
import { Card, Button, Badge, Modal, PageHeader } from '../components/ui';

interface ThemeContextType {
  isDark: boolean;
  toggleTheme: () => void;
}

const Profile: React.FC = () => {
  const { user, login, logout } = useAuth();
  const { showToast } = useToast();
  const { isDark, toggleTheme } = useOutletContext<ThemeContextType>();

  const isStudent = user?.role === UserRole.STUDENT;
  const student = isStudent ? (user as Student) : null;

  const [notificationsEmail, setNotificationsEmail] = useState(true);

  // Passkey state
  const webAuthnSupported = isWebAuthnSupported();
  const [passkeys, setPasskeys] = useState<PasskeyInfo[]>([]);
  const [passkeyLoading, setPasskeyLoading] = useState(false);
  const [passkeyError, setPasskeyError] = useState<string | null>(null);
  const [registeringPasskey, setRegisteringPasskey] = useState(false);
  const [newDeviceName, setNewDeviceName] = useState('');

  // Password Change State
  const [showPwModal, setShowPwModal] = useState(false);
  const [pwForm, setPwForm] = useState({ current: '', next: '', confirm: '' });
  const [pwError, setPwError] = useState('');
  const [pwLoading, setPwLoading] = useState(false);
  const [pwSuccess, setPwSuccess] = useState(false);

  // Edit Profile State
  const [isEditing, setIsEditing] = useState(false);
  const [saving, setSaving] = useState(false);
  const [editForm, setEditForm] = useState({
      name: '',
      email: '',
      // Student-specific fields
      dateOfBirth: '',
      sex: '' as '' | 'MALE' | 'FEMALE',
      address: '',
      phone: '',
      avatarUrl: '',
      admissionNumber: '',
      nationalId: '',
      nmcIndexNumber: '',
      sponsorType: '' as '' | 'GOVERNMENT' | 'PRIVATE' | 'FOREIGN' | 'SELF',
      nextOfKinName: '',
      nextOfKinPhone: '',
      nextOfKinRelation: '',
  });

  const loadPasskeys = useCallback(async () => {
    if (!webAuthnSupported || !auth.currentUser) return;
    setPasskeyLoading(true);
    setPasskeyError(null);
    try {
      const list = await listPasskeys();
      setPasskeys(list);
    } catch (e: unknown) {
      setPasskeyError(e instanceof Error ? e.message : 'Failed to load passkeys.');
    } finally {
      setPasskeyLoading(false);
    }
  }, [webAuthnSupported]);

  useEffect(() => {
    if (user) {
        setEditForm({
            name: user.name,
            email: user.email,
            dateOfBirth: student?.dateOfBirth || '',
            sex: student?.sex || '',
            address: student?.address || '',
            phone: (student as any)?.phone || '',
            avatarUrl: user.avatarUrl || '',
            admissionNumber: student?.admissionNumber || '',
            nationalId: student?.nationalId || '',
            nmcIndexNumber: student?.nmcIndexNumber || '',
            sponsorType: student?.sponsorType || '',
            nextOfKinName: student?.nextOfKinName || '',
            nextOfKinPhone: student?.nextOfKinPhone || '',
            nextOfKinRelation: student?.nextOfKinRelation || '',
        });
        loadPasskeys();
    }
  }, [user, loadPasskeys]);

  const handlePasswordChange = async () => {
    if (pwForm.next !== pwForm.confirm) { setPwError('Passwords do not match'); return; }
    if (pwForm.next.length < 8) { setPwError('Password must be at least 8 characters'); return; }
    setPwLoading(true); setPwError('');
    try {
      const credential = EmailAuthProvider.credential(auth.currentUser!.email!, pwForm.current);
      await reauthenticateWithCredential(auth.currentUser!, credential);
      // Use the service function so it also clears mustChangePassword and
      // removes any legacy plaintext password field in Firestore, plus logs
      // the password change to the audit trail.
      await syncPasswordToFirestore(user!.id, pwForm.next);
      setPwSuccess(true);
      setTimeout(() => {
        setShowPwModal(false);
        setPwSuccess(false);
        setPwForm({ current: '', next: '', confirm: '' });
      }, 2000);
    } catch (e: unknown) {
      const code = e && typeof e === 'object' && 'code' in e ? (e as { code: string }).code : '';
      setPwError(code === 'auth/wrong-password' || code === 'auth/invalid-credential'
        ? 'Current password is incorrect'
        : 'Failed to update password. Please try again.');
    } finally { setPwLoading(false); }
  };

  const handleRegisterPasskey = async () => {
    setRegisteringPasskey(true);
    setPasskeyError(null);
    try {
      await registerPasskey(newDeviceName.trim() || 'Passkey');
      setNewDeviceName('');
      await loadPasskeys();
    } catch (e: unknown) {
      setPasskeyError(e instanceof Error ? e.message : 'Registration failed. Please try again.');
    } finally {
      setRegisteringPasskey(false);
    }
  };

  const handleRemovePasskey = async (credentialId: string) => {
    setPasskeyError(null);
    try {
      await removePasskey(credentialId);
      setPasskeys(prev => prev.filter(p => p.id !== credentialId));
    } catch (e: unknown) {
      setPasskeyError(e instanceof Error ? e.message : 'Failed to remove passkey.');
    }
  };

  const handleSaveProfile = async () => {
      if (!user) return;
      setSaving(true);
      try {
          const updates: Partial<Student> = {
          };
          if (isStudent) {
              Object.assign(updates, {
                  address: editForm.address,
                  phone: editForm.phone,
                  nationalId: editForm.nationalId,
                  sponsorType: editForm.sponsorType,
                  nextOfKinName: editForm.nextOfKinName,
                  nextOfKinPhone: editForm.nextOfKinPhone,
                  nextOfKinRelation: editForm.nextOfKinRelation,
                  avatarUrl: editForm.avatarUrl,
              });
          } else {
              Object.assign(updates, {
                  name: editForm.name,
                  email: editForm.email,
              });
          }
          await updateStudentProfile(user.id, updates);
          login({ ...user, ...updates });
          setIsEditing(false);
          showToast("Profile updated successfully!", 'success');
      } catch (e: unknown) {
          showToast("Failed to save profile: " + (e instanceof Error ? e.message : 'Unknown error'), 'error');
      } finally {
          setSaving(false);
      }
  };

  const getRoleBadgeColor = (role: string) => {
    switch (role?.toUpperCase()) {
      case 'STUDENT': return 'bg-blue-100 text-blue-800 dark:bg-blue-900/30 dark:text-blue-300';
      case 'TUTOR': return 'bg-purple-100 text-purple-800 dark:bg-purple-900/30 dark:text-purple-300';
      case 'HOD': return 'bg-emerald-100 text-emerald-800 dark:bg-emerald-900/30 dark:text-emerald-300';
      case 'ADMIN': return 'bg-red-100 text-red-800 dark:bg-red-900/30 dark:text-red-300';
      default: return 'bg-slate-100 text-slate-800';
    }
  };

  const field = (label: string, value: string | undefined) =>
    value ? (
      <div className="p-3 bg-[#f1f8f7] dark:bg-slate-900/50 rounded-2xl border border-[#bec9c5] dark:border-slate-700">
        <p className="text-[10px] text-slate-400 uppercase font-bold tracking-wide">{label}</p>
        <p className="text-sm font-medium text-slate-900 dark:text-white mt-0.5">{value}</p>
      </div>
    ) : null;

  const readOnlyField = (label: string, value: string | undefined) => (
    <div className="p-3 bg-[#f1f8f7] dark:bg-slate-900/50 rounded-2xl border border-[#bec9c5] dark:border-slate-700">
      <p className="text-[10px] text-slate-400 uppercase font-bold tracking-wide">{label}</p>
      <p className="text-sm font-medium text-slate-900 dark:text-white mt-0.5">{value || '-'}</p>
    </div>
  );

  const roleBadgeVariant = (role?: string) => {
    switch (role) {
      case 'STUDENT': return 'info' as const;
      case 'TUTOR': return 'default' as const;
      case 'HOD': return 'success' as const;
      case 'ADMIN': return 'danger' as const;
      default: return 'neutral' as const;
    }
  };

  const roleLabel = (role?: string) => {
    switch (role) {
      case 'HOD': return 'Head of Department';
      case 'ADMIN': return 'System Administrator';
      case 'TUTOR': return 'Tutor';
      case 'STUDENT': return 'Student';
      default: return role || '';
    }
  };

  return (
    <div className="space-y-6 pb-20">
      <PageHeader
        title="My Profile"
        subtitle="Manage your account information, security settings, and preferences."
        icon="fa-solid fa-user-circle"
      />

      {/* Header Profile Card */}
      <Card padding="none" className="overflow-hidden">
        <div className="h-16 bg-brand-800 dark:bg-brand-950" />
        <div className="px-6 pb-6">
          <div className="flex flex-col sm:flex-row sm:items-center sm:justify-between gap-4 -mt-8 mb-5">
            <div className="flex items-center gap-4">
              <div className="relative shrink-0">
                <img
                  src={user?.avatarUrl || `https://ui-avatars.com/api/?name=${encodeURIComponent(user?.name || '')}&background=0d9488&color=fff&size=128`}
                  alt="Profile"
                  className="w-16 h-16 rounded-2xl border-3 border-white dark:border-slate-800 shadow-lg bg-white object-cover"
                />
                <span className="absolute -bottom-0.5 -right-0.5 w-4 h-4 bg-emerald-500 border-2 border-white dark:border-slate-800 rounded-full" title="Active" />
              </div>
              <div className="pt-4">
                {isEditing && !isStudent ? (
                  <input
                    type="text"
                    value={editForm.name}
                    onChange={(e) => setEditForm(prev => ({...prev, name: e.target.value}))}
                    className="px-3 py-1.5 border border-[#bec9c5] rounded-xl text-lg font-bold text-slate-900 dark:bg-slate-800 dark:text-white focus:ring-2 focus:ring-brand-600/20 outline-none w-full max-w-xs"
                  />
                ) : (
                  <h1 className="text-lg font-bold text-slate-900 dark:text-white leading-tight">{user?.name}</h1>
                )}
                <div className="flex items-center gap-2 mt-1 flex-wrap">
                  <Badge variant={roleBadgeVariant(user?.role)}>
                    <i className="fa-solid fa-id-badge mr-1 text-[10px]"></i>
                    {roleLabel(user?.role)}
                  </Badge>
                  {user?.department && (
                    <span className="text-xs text-slate-500 dark:text-slate-400">
                      <i className="fa-solid fa-building mr-1"></i>{user.department}
                    </span>
                  )}
                </div>
              </div>
            </div>
            <div className="flex gap-2 shrink-0">
              {isEditing ? (
                <>
                  <Button variant="secondary" size="sm" onClick={() => setIsEditing(false)}>Cancel</Button>
                  <Button size="sm" onClick={handleSaveProfile} loading={saving} icon="fa-solid fa-floppy-disk">
                    {saving ? 'Saving...' : 'Save Changes'}
                  </Button>
                </>
              ) : (
                <Button variant="outline" size="sm" icon="fa-solid fa-pen" onClick={() => setIsEditing(true)}>
                  Edit Profile
                </Button>
              )}
            </div>
          </div>

          <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-3">
            <div className="p-3 bg-[#f1f8f7] dark:bg-slate-900/50 rounded-2xl border border-[#bec9c5] dark:border-slate-700">
              <p className="text-[10px] text-slate-400 uppercase font-bold tracking-wide mb-1">College ID</p>
              <p className="text-sm font-mono font-semibold text-slate-900 dark:text-white truncate">{user?.id}</p>
            </div>
            <div className="p-3 bg-[#f1f8f7] dark:bg-slate-900/50 rounded-2xl border border-[#bec9c5] dark:border-slate-700">
              <p className="text-[10px] text-slate-400 uppercase font-bold tracking-wide mb-1">Department</p>
              <p className="text-sm font-medium text-slate-900 dark:text-white">{user?.department || '—'}</p>
            </div>
            {user?.program && (
              <div className="p-3 bg-[#f1f8f7] dark:bg-slate-900/50 rounded-2xl border border-[#bec9c5] dark:border-slate-700">
                <p className="text-[10px] text-slate-400 uppercase font-bold tracking-wide mb-1">Programme</p>
                <p className="text-sm font-medium text-slate-900 dark:text-white">{user.program}</p>
              </div>
            )}
            <div className={`p-3 bg-[#f1f8f7] dark:bg-slate-900/50 rounded-2xl border border-[#bec9c5] dark:border-slate-700 ${!user?.program ? 'sm:col-span-2' : ''}`}>
              <p className="text-[10px] text-slate-400 uppercase font-bold tracking-wide mb-1">Email Address</p>
              {isEditing && !isStudent ? (
                <input
                  type="email"
                  value={editForm.email}
                  onChange={(e) => setEditForm(prev => ({...prev, email: e.target.value}))}
                  className="w-full px-2 py-1 border border-[#bec9c5] dark:border-slate-600 rounded-xl text-sm text-slate-900 dark:bg-slate-800 dark:text-white focus:ring-2 focus:ring-brand-600/20 outline-none"
                />
              ) : (
                <div className="flex items-center justify-between gap-2">
                  <p className="text-sm font-medium text-slate-900 dark:text-white truncate">{user?.email}</p>
                  <Badge variant="success" size="sm"><i className="fa-solid fa-circle-check mr-1"></i>Verified</Badge>
                </div>
              )}
            </div>
          </div>
        </div>
      </Card>

      {/* Student Information Card */}
      {isStudent && (
        <Card padding="md" header={
          <h3 className="text-lg font-bold text-slate-900 dark:text-white flex items-center gap-2">
            <i className="fa-solid fa-id-card text-brand-600"></i> Student Information
          </h3>
        }>

          {isEditing ? (
            <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-4">
              <div className="sm:col-span-2 lg:col-span-3 grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-3">
                {readOnlyField('Date of Birth', student?.dateOfBirth)}
                {readOnlyField('Sex', student?.sex)}
                {readOnlyField('Admission Number', student?.admissionNumber)}
                {readOnlyField('NMC Index Number', student?.nmcIndexNumber)}
              </div>
              <div className="hidden">
                <label className="block text-xs font-bold text-slate-500 uppercase mb-1 flex items-center gap-1">
                  Date of Birth
                  {student?.dateOfBirth && (
                    <span title="This field is locked after initial setup. Contact admin to change." className="text-slate-400 cursor-help">
                      <svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 20 20" fill="currentColor" className="w-3.5 h-3.5 inline-block">
                        <path fillRule="evenodd" d="M10 1a4.5 4.5 0 00-4.5 4.5V9H5a2 2 0 00-2 2v6a2 2 0 002 2h10a2 2 0 002-2v-6a2 2 0 00-2-2h-.5V5.5A4.5 4.5 0 0010 1zm3 8V5.5a3 3 0 10-6 0V9h6z" clipRule="evenodd" />
                      </svg>
                    </span>
                  )}
                </label>
                <input type="date" value={editForm.dateOfBirth} onChange={e => setEditForm(prev => ({...prev, dateOfBirth: e.target.value}))}
                  disabled={!!student?.dateOfBirth}
                  className={`w-full px-3 py-2 rounded-xl border border-[#bec9c5] dark:border-slate-700 bg-[#f1f8f7] dark:bg-slate-900 text-slate-900 dark:text-white text-sm ${student?.dateOfBirth ? 'opacity-60 cursor-not-allowed' : ''}`} />
                {student?.dateOfBirth && <p className="text-[10px] text-slate-400 mt-0.5">Locked after initial setup</p>}
              </div>
              <div className="hidden">
                <label className="block text-xs font-bold text-slate-500 uppercase mb-1 flex items-center gap-1">
                  Sex
                  {student?.sex && (
                    <span title="This field is locked after initial setup. Contact admin to change." className="text-slate-400 cursor-help">
                      <svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 20 20" fill="currentColor" className="w-3.5 h-3.5 inline-block">
                        <path fillRule="evenodd" d="M10 1a4.5 4.5 0 00-4.5 4.5V9H5a2 2 0 00-2 2v6a2 2 0 002 2h10a2 2 0 002-2v-6a2 2 0 00-2-2h-.5V5.5A4.5 4.5 0 0010 1zm3 8V5.5a3 3 0 10-6 0V9h6z" clipRule="evenodd" />
                      </svg>
                    </span>
                  )}
                </label>
                <select value={editForm.sex} onChange={e => setEditForm(prev => ({...prev, sex: e.target.value as Student['sex']}))}
                  disabled={!!student?.sex}
                  className={`w-full px-3 py-2 rounded-xl border border-[#bec9c5] dark:border-slate-700 bg-[#f1f8f7] dark:bg-slate-900 text-slate-900 dark:text-white text-sm ${student?.sex ? 'opacity-60 cursor-not-allowed' : ''}`}>
                  <option value="">Select...</option>
                  <option value="MALE">Male</option>
                  <option value="FEMALE">Female</option>
                </select>
                {student?.sex && <p className="text-[10px] text-slate-400 mt-0.5">Locked after initial setup</p>}
              </div>
              <div className="hidden">
                <label className="block text-xs font-bold text-slate-500 uppercase mb-1 flex items-center gap-1">
                  Admission Number
                  {student?.admissionNumber && (
                    <span title="This field is locked after initial setup. Contact admin to change." className="text-slate-400 cursor-help">
                      <svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 20 20" fill="currentColor" className="w-3.5 h-3.5 inline-block">
                        <path fillRule="evenodd" d="M10 1a4.5 4.5 0 00-4.5 4.5V9H5a2 2 0 00-2 2v6a2 2 0 002 2h10a2 2 0 002-2v-6a2 2 0 00-2-2h-.5V5.5A4.5 4.5 0 0010 1zm3 8V5.5a3 3 0 10-6 0V9h6z" clipRule="evenodd" />
                      </svg>
                    </span>
                  )}
                </label>
                <input type="text" value={editForm.admissionNumber} onChange={e => setEditForm(prev => ({...prev, admissionNumber: e.target.value}))}
                  disabled={!!student?.admissionNumber}
                  className={`w-full px-3 py-2 rounded-xl border border-[#bec9c5] dark:border-slate-700 bg-[#f1f8f7] dark:bg-slate-900 text-slate-900 dark:text-white text-sm ${student?.admissionNumber ? 'opacity-60 cursor-not-allowed' : ''}`} />
                {student?.admissionNumber && <p className="text-[10px] text-slate-400 mt-0.5">Locked after initial setup</p>}
              </div>
              <div>
                <label className="block text-xs font-bold text-slate-500 uppercase mb-1">Phone</label>
                <input type="text" value={editForm.phone} onChange={e => setEditForm(prev => ({...prev, phone: e.target.value}))}
                  className="w-full px-3 py-2 rounded-xl border border-[#bec9c5] dark:border-slate-700 bg-[#f1f8f7] dark:bg-slate-900 text-slate-900 dark:text-white text-sm focus:ring-2 focus:ring-brand-600/20 focus:outline-none" />
              </div>
              <div>
                <label className="block text-xs font-bold text-slate-500 uppercase mb-1">National ID</label>
                <input type="text" value={editForm.nationalId} onChange={e => setEditForm(prev => ({...prev, nationalId: e.target.value}))}
                  className="w-full px-3 py-2 rounded-xl border border-[#bec9c5] dark:border-slate-700 bg-[#f1f8f7] dark:bg-slate-900 text-slate-900 dark:text-white text-sm focus:ring-2 focus:ring-brand-600/20 focus:outline-none" />
              </div>
              <div className="hidden">
                <label className="block text-xs font-bold text-slate-500 uppercase mb-1 flex items-center gap-1">
                  NMC Index Number
                  {student?.nmcIndexNumber && (
                    <span title="This field is locked after initial setup. Contact admin to change." className="text-slate-400 cursor-help">
                      <svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 20 20" fill="currentColor" className="w-3.5 h-3.5 inline-block">
                        <path fillRule="evenodd" d="M10 1a4.5 4.5 0 00-4.5 4.5V9H5a2 2 0 00-2 2v6a2 2 0 002 2h10a2 2 0 002-2v-6a2 2 0 00-2-2h-.5V5.5A4.5 4.5 0 0010 1zm3 8V5.5a3 3 0 10-6 0V9h6z" clipRule="evenodd" />
                      </svg>
                    </span>
                  )}
                </label>
                <input type="text" value={editForm.nmcIndexNumber} onChange={e => setEditForm(prev => ({...prev, nmcIndexNumber: e.target.value}))}
                  disabled={!!student?.nmcIndexNumber}
                  className={`w-full px-3 py-2 rounded-xl border border-[#bec9c5] dark:border-slate-700 bg-[#f1f8f7] dark:bg-slate-900 text-slate-900 dark:text-white text-sm ${student?.nmcIndexNumber ? 'opacity-60 cursor-not-allowed' : ''}`} />
                {student?.nmcIndexNumber && <p className="text-[10px] text-slate-400 mt-0.5">Locked after initial setup</p>}
              </div>
              <div>
                <label className="block text-xs font-bold text-slate-500 uppercase mb-1">Sponsor Type</label>
                <select value={editForm.sponsorType} onChange={e => setEditForm(prev => ({...prev, sponsorType: e.target.value as Student['sponsorType']}))}
                  className="w-full px-3 py-2 rounded-xl border border-[#bec9c5] dark:border-slate-700 bg-[#f1f8f7] dark:bg-slate-900 text-slate-900 dark:text-white text-sm focus:ring-2 focus:ring-brand-600/20 focus:outline-none">
                  <option value="">Select...</option>
                  <option value="GOVERNMENT">Government</option>
                  <option value="PRIVATE">Private</option>
                  <option value="FOREIGN">Foreign</option>
                  <option value="SELF">Self</option>
                </select>
              </div>
              <div className="sm:col-span-2">
                <label className="block text-xs font-bold text-slate-500 uppercase mb-1">Address</label>
                <input type="text" value={editForm.address} onChange={e => setEditForm(prev => ({...prev, address: e.target.value}))}
                  className="w-full px-3 py-2 rounded-xl border border-[#bec9c5] dark:border-slate-700 bg-[#f1f8f7] dark:bg-slate-900 text-slate-900 dark:text-white text-sm focus:ring-2 focus:ring-brand-600/20 focus:outline-none" />
              </div>
              <div className="sm:col-span-2 lg:col-span-3">
                <label className="block text-xs font-bold text-slate-500 uppercase mb-1">Avatar URL</label>
                <input type="url" value={editForm.avatarUrl} onChange={e => setEditForm(prev => ({...prev, avatarUrl: e.target.value}))}
                  className="w-full px-3 py-2 rounded-xl border border-[#bec9c5] dark:border-slate-700 bg-[#f1f8f7] dark:bg-slate-900 text-slate-900 dark:text-white text-sm focus:ring-2 focus:ring-brand-600/20 focus:outline-none" />
              </div>
              <div>
                <label className="block text-xs font-bold text-slate-500 uppercase mb-1">Next of Kin Name</label>
                <input type="text" value={editForm.nextOfKinName} onChange={e => setEditForm(prev => ({...prev, nextOfKinName: e.target.value}))}
                  className="w-full px-3 py-2 rounded-xl border border-[#bec9c5] dark:border-slate-700 bg-[#f1f8f7] dark:bg-slate-900 text-slate-900 dark:text-white text-sm focus:ring-2 focus:ring-brand-600/20 focus:outline-none" />
              </div>
              <div>
                <label className="block text-xs font-bold text-slate-500 uppercase mb-1">Next of Kin Phone</label>
                <input type="text" value={editForm.nextOfKinPhone} onChange={e => setEditForm(prev => ({...prev, nextOfKinPhone: e.target.value}))}
                  className="w-full px-3 py-2 rounded-xl border border-[#bec9c5] dark:border-slate-700 bg-[#f1f8f7] dark:bg-slate-900 text-slate-900 dark:text-white text-sm focus:ring-2 focus:ring-brand-600/20 focus:outline-none" />
              </div>
              <div>
                <label className="block text-xs font-bold text-slate-500 uppercase mb-1">Next of Kin Relation</label>
                <input type="text" value={editForm.nextOfKinRelation} onChange={e => setEditForm(prev => ({...prev, nextOfKinRelation: e.target.value}))}
                  className="w-full px-3 py-2 rounded-xl border border-[#bec9c5] dark:border-slate-700 bg-[#f1f8f7] dark:bg-slate-900 text-slate-900 dark:text-white text-sm focus:ring-2 focus:ring-brand-600/20 focus:outline-none" />
              </div>
            </div>
          ) : (
            <div className="grid grid-cols-2 sm:grid-cols-3 lg:grid-cols-4 gap-3">
              {field('Date of Birth', student?.dateOfBirth)}
              {field('Sex', student?.sex)}
              {field('Admission Number', student?.admissionNumber)}
              {field('Phone', (student as any)?.phone)}
              {field('National ID', student?.nationalId)}
              {field('NMC Index Number', student?.nmcIndexNumber)}
              {field('Sponsor Type', student?.sponsorType)}
              {field('Address', student?.address)}
              {field('Next of Kin', student?.nextOfKinName)}
              {field('Next of Kin Phone', student?.nextOfKinPhone)}
              {field('Relationship', student?.nextOfKinRelation)}
              {!student?.dateOfBirth && !student?.admissionNumber && !student?.sex && !(student as any)?.phone && !student?.nationalId && !student?.nmcIndexNumber && !student?.sponsorType && !student?.address && !student?.nextOfKinName && !student?.nextOfKinPhone && !student?.nextOfKinRelation && (
                <p className="col-span-full text-sm text-slate-400 italic">No additional information on file. Click Edit Profile to add details.</p>
              )}
            </div>
          )}
        </Card>
      )}

      {/* Staff Information Card */}
      {!isStudent && (
        <Card padding="md" header={
          <h3 className="text-lg font-bold text-slate-900 dark:text-white flex items-center gap-2">
            <i className="fa-solid fa-briefcase text-brand-600"></i> Staff Information
          </h3>
        }>
          <div className="grid grid-cols-2 sm:grid-cols-3 lg:grid-cols-4 gap-3">
            {field('Staff ID', user?.id)}
            {field('Role', roleLabel(user?.role))}
            {field('Department', user?.department)}
            {field('Email', user?.email)}
            {!user?.department && !user?.email && (
              <p className="col-span-full text-sm text-slate-400 italic">No additional staff information on file.</p>
            )}
          </div>
        </Card>
      )}

      <div className="grid grid-cols-1 lg:grid-cols-2 gap-6">
        {/* Security Settings */}
        <Card padding="md" header={
            <h3 className="text-lg font-bold text-slate-900 dark:text-white flex items-center gap-2">
                <i className="fa-solid fa-shield-halved text-brand-600"></i> Security Settings
            </h3>
        }>

            <div className="space-y-6">
                {/* Passkeys / Biometric Login */}
                {webAuthnSupported && (
                  <div>
                    <p className="font-medium text-slate-900 dark:text-white mb-1">Passkeys</p>
                    <p className="text-xs text-slate-500 mb-3">
                      Register this device to sign in with Face ID, Touch ID, or Windows Hello — no password needed.
                    </p>

                    {passkeyError && (
                      <div className="mb-3 p-3 bg-red-50 dark:bg-red-950/40 border border-red-200 dark:border-red-800 rounded-lg text-xs text-red-700 dark:text-red-400 flex items-center gap-2">
                        <i className="fa-solid fa-triangle-exclamation"></i>
                        {passkeyError}
                      </div>
                    )}

                    <div className="flex gap-2 mb-3">
                      <input
                        type="text"
                        value={newDeviceName}
                        onChange={e => setNewDeviceName(e.target.value)}
                        placeholder="Device name (e.g. iPhone)"
                        maxLength={40}
                        className="flex-1 px-3 py-2 rounded-xl border border-[#bec9c5] dark:border-slate-700 bg-[#f1f8f7] dark:bg-slate-900 text-slate-900 dark:text-white text-sm focus:ring-2 focus:ring-brand-600/20 focus:outline-none"
                      />
                      <Button
                        onClick={handleRegisterPasskey}
                        loading={registeringPasskey}
                        icon="fa-solid fa-key"
                        className="whitespace-nowrap"
                      >
                        {registeringPasskey ? 'Registering\u2026' : 'Register Passkey'}
                      </Button>
                    </div>

                    {passkeyLoading ? (
                      <p className="text-xs text-slate-400 italic">Loading passkeys…</p>
                    ) : passkeys.length > 0 ? (
                      <ul className="divide-y divide-[#bec9c5]/50 dark:divide-slate-700 rounded-2xl border border-[#bec9c5] dark:border-slate-700 overflow-hidden">
                        {passkeys.map(pk => (
                          <li key={pk.id} className="flex items-center justify-between px-3 py-2.5 bg-white dark:bg-slate-800 text-sm">
                            <div>
                              <p className="font-medium text-slate-800 dark:text-white flex items-center gap-1.5">
                                <i className="fa-solid fa-fingerprint text-brand-500 text-xs"></i>
                                {pk.deviceName}
                              </p>
                              <p className="text-[10px] text-slate-400 font-mono mt-0.5">
                                {new Date(pk.createdAt).toLocaleDateString('en-GB', { day: '2-digit', month: 'short', year: 'numeric' })}
                              </p>
                            </div>
                            <button
                              onClick={() => handleRemovePasskey(pk.id)}
                              className="text-xs text-red-500 hover:text-red-700 px-2 py-1 rounded hover:bg-red-50 dark:hover:bg-red-950/30 transition"
                              title="Remove passkey"
                            >
                              <i className="fa-solid fa-trash-can"></i>
                            </button>
                          </li>
                        ))}
                      </ul>
                    ) : (
                      <p className="text-xs text-slate-400 italic">No passkeys registered yet.</p>
                    )}
                  </div>
                )}

                <div className={`flex items-center justify-between ${webAuthnSupported ? 'pt-4 border-t border-[#bec9c5]/60 dark:border-slate-700' : ''}`}>
                    <div>
                        <p className="font-medium text-slate-900 dark:text-white">Password</p>
                        <p className="text-xs text-slate-500">Update your account password</p>
                    </div>
                    <Button variant="ghost" size="sm" onClick={() => { setShowPwModal(true); setPwError(''); setPwSuccess(false); }}>Change</Button>
                </div>
            </div>
        </Card>

        {/* Preferences */}
        <Card padding="md" header={
            <h3 className="text-lg font-bold text-slate-900 dark:text-white flex items-center gap-2">
                <i className="fa-solid fa-sliders text-slate-600 dark:text-slate-400"></i> Preferences
            </h3>
        }>

            <div className="space-y-6">
                <div className="flex items-center justify-between">
                    <div className="flex items-center gap-3">
                         <div className={`w-8 h-8 rounded-full flex items-center justify-center ${isDark ? 'bg-amber-100 text-amber-600' : 'bg-slate-100 text-slate-600'}`}>
                             {isDark ? <i className="fa-solid fa-sun"></i> : <i className="fa-solid fa-moon"></i>}
                         </div>
                        <div>
                            <p className="font-medium text-slate-900 dark:text-white">Appearance</p>
                            <p className="text-xs text-slate-500">Switch between Light and Dark mode.</p>
                        </div>
                    </div>
                    <Button variant="outline" size="sm" onClick={toggleTheme}>
                        {isDark ? 'Switch to Light' : 'Switch to Dark'}
                    </Button>
                </div>

                <div className="flex items-center justify-between pt-4 border-t border-slate-50 dark:border-slate-700">
                    <div>
                        <p className="font-medium text-slate-900 dark:text-white">Email Notifications</p>
                        <p className="text-xs text-slate-500">Receive grade updates and announcements.</p>
                    </div>
                    <label className="relative inline-flex items-center cursor-pointer">
                        <input type="checkbox" className="sr-only peer" checked={notificationsEmail} onChange={() => setNotificationsEmail(!notificationsEmail)} />
                        <div className="w-11 h-6 bg-slate-200 peer-focus:outline-none rounded-full peer dark:bg-slate-700 peer-checked:after:translate-x-full peer-checked:after:border-white after:content-[''] after:absolute after:top-[2px] after:left-[2px] after:bg-white after:border-gray-300 after:border after:rounded-full after:h-5 after:w-5 after:transition-all peer-checked:bg-emerald-500"></div>
                    </label>
                </div>
            </div>
        </Card>

        <Button
            variant="danger"
            fullWidth
            icon="fa-solid fa-right-from-bracket"
            onClick={logout}
            className="lg:col-span-2"
        >
            Sign Out of Account
        </Button>
      </div>

      {/* Password Change Modal */}
      <Modal
        isOpen={showPwModal}
        onClose={() => setShowPwModal(false)}
        title="Change Password"
        size="md"
        closeOnBackdrop={!pwLoading}
        footer={!pwSuccess ? (
          <>
            <Button variant="secondary" onClick={() => setShowPwModal(false)} disabled={pwLoading}>
              Cancel
            </Button>
            <Button
              onClick={handlePasswordChange}
              loading={pwLoading}
              disabled={!pwForm.current || !pwForm.next || !pwForm.confirm}
            >
              Update Password
            </Button>
          </>
        ) : undefined}
      >
        {pwSuccess ? (
          <div className="text-center py-6">
            <i className="fa-solid fa-circle-check text-5xl text-emerald-500 mb-3 block"></i>
            <p className="font-bold text-slate-900 dark:text-white">Password updated successfully!</p>
          </div>
        ) : (
          <div className="space-y-4">
            {pwError && (
              <div className="rounded-lg bg-red-50 dark:bg-red-950/40 border border-red-200 dark:border-red-800 p-3 text-sm text-red-700 dark:text-red-400">
                <i className="fa-solid fa-triangle-exclamation mr-2"></i>{pwError}
              </div>
            )}
            {(['current', 'next', 'confirm'] as const).map((key) => (
              <div key={key}>
                <label className="block text-xs font-bold text-slate-500 uppercase mb-1">
                  {key === 'current' ? 'Current Password' : key === 'next' ? 'New Password' : 'Confirm New Password'}
                </label>
                <input
                  type="password"
                  value={pwForm[key]}
                  onChange={e => setPwForm(prev => ({ ...prev, [key]: e.target.value }))}
                  className="w-full px-3 py-2 rounded-xl border border-[#bec9c5] dark:border-slate-700 bg-[#f1f8f7] dark:bg-slate-800 text-slate-900 dark:text-white text-sm focus:ring-2 focus:ring-brand-600/20 focus:outline-none"
                  disabled={pwLoading}
                />
              </div>
            ))}
          </div>
        )}
      </Modal>
    </div>
  );
};

export default Profile;
