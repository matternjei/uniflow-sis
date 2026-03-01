
import React, { useState, useEffect, useCallback } from 'react';
import { useAuth } from '../context/AuthContext';
import { useOutletContext } from 'react-router-dom';
import { User, Student, UserRole } from '../types';
import { updateStudentProfile, updateUserPassword as syncPasswordToFirestore } from '../services/firebaseService';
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
              name: editForm.name,
              email: editForm.email,
          };
          if (isStudent) {
              if (editForm.dateOfBirth) updates.dateOfBirth = editForm.dateOfBirth;
              if (editForm.sex) updates.sex = editForm.sex as 'MALE' | 'FEMALE';
              if (editForm.address) updates.address = editForm.address;
              if (editForm.admissionNumber) updates.admissionNumber = editForm.admissionNumber;
              if (editForm.nationalId) updates.nationalId = editForm.nationalId;
              if (editForm.nmcIndexNumber) updates.nmcIndexNumber = editForm.nmcIndexNumber;
              if (editForm.sponsorType) updates.sponsorType = editForm.sponsorType as 'GOVERNMENT' | 'PRIVATE' | 'FOREIGN' | 'SELF';
              if (editForm.nextOfKinName) updates.nextOfKinName = editForm.nextOfKinName;
              if (editForm.nextOfKinPhone) updates.nextOfKinPhone = editForm.nextOfKinPhone;
              if (editForm.nextOfKinRelation) updates.nextOfKinRelation = editForm.nextOfKinRelation;
          }
          await updateStudentProfile(user.id, updates);
          login({ ...user, ...updates });
          setIsEditing(false);
          showToast("Profile updated successfully!", 'success');
      } catch (e: unknown) {
          showToast("Failed to save profile: " + e.message, 'error');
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
      <div className="p-3 bg-slate-50 dark:bg-slate-900/50 rounded-lg border border-slate-100 dark:border-slate-700">
        <p className="text-[10px] text-slate-400 uppercase font-bold tracking-wide">{label}</p>
        <p className="text-sm font-medium text-slate-900 dark:text-white mt-0.5">{value}</p>
      </div>
    ) : null;

  return (
    <div className="space-y-6 pb-20">
      {/* Header Profile Card */}
      <div className="bg-white dark:bg-slate-800 rounded-xl shadow-sm border border-slate-100 dark:border-slate-700 overflow-hidden">
        <div className="h-32 bg-gradient-to-r from-brand-600 to-brand-400"></div>
        <div className="px-6 pb-6">
          <div className="relative flex justify-between items-end -mt-12 mb-4">
             <div className="flex items-end">
                <img
                    src={user?.avatarUrl || `https://ui-avatars.com/api/?name=${user?.name}`}
                    alt="Profile"
                    className="w-24 h-24 rounded-xl border-4 border-white dark:border-slate-800 shadow-md bg-white"
                />
                <div className="ml-4 mb-1 hidden sm:block">
                    {isEditing ? (
                        <div className="mb-2">
                             <input
                                type="text"
                                value={editForm.name}
                                onChange={(e) => setEditForm({...editForm, name: e.target.value})}
                                className="px-2 py-1 border border-slate-300 rounded text-xl font-bold text-slate-900 dark:text-slate-900"
                             />
                        </div>
                    ) : (
                        <h1 className="text-2xl font-bold text-slate-900 dark:text-white">{user?.name}</h1>
                    )}
                    <span className={`text-xs font-bold px-2 py-0.5 rounded-full uppercase tracking-wide ${getRoleBadgeColor(user?.role || '')}`}>
                        {user?.role}
                    </span>
                </div>
             </div>
             <div className="flex gap-2">
                 {isEditing ? (
                     <>
                        <button
                            onClick={() => setIsEditing(false)}
                            className="px-4 py-2 bg-slate-100 text-slate-700 rounded-lg text-sm font-medium hover:bg-slate-200 transition"
                        >
                            Cancel
                        </button>
                        <button
                            onClick={handleSaveProfile}
                            disabled={saving}
                            className="px-4 py-2 bg-brand-600 text-white rounded-lg text-sm font-medium hover:bg-brand-700 transition shadow-sm disabled:opacity-70"
                        >
                            {saving ? 'Saving...' : 'Save Changes'}
                        </button>
                     </>
                 ) : (
                    <button
                        onClick={() => setIsEditing(true)}
                        className="px-4 py-2 bg-white dark:bg-slate-700 border border-slate-200 dark:border-slate-600 rounded-lg text-sm font-medium hover:bg-slate-50 dark:hover:bg-slate-600 transition shadow-sm"
                    >
                        Edit Profile
                    </button>
                 )}
             </div>
          </div>

          <div className="sm:hidden mb-6">
             <h1 className="text-xl font-bold text-slate-900 dark:text-white">{user?.name}</h1>
             <p className="text-slate-500">{user?.role}</p>
          </div>

          <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-4 gap-6">
             <div className="p-4 bg-slate-50 dark:bg-slate-900/50 rounded-lg border border-slate-100 dark:border-slate-700">
                <p className="text-xs text-slate-500 uppercase font-bold">University ID</p>
                <p className="text-sm font-medium text-slate-900 dark:text-white mt-1 font-mono">{user?.id}</p>
             </div>
             <div className="p-4 bg-slate-50 dark:bg-slate-900/50 rounded-lg border border-slate-100 dark:border-slate-700">
                <p className="text-xs text-slate-500 uppercase font-bold">Department</p>
                <p className="text-sm font-medium text-slate-900 dark:text-white mt-1">{user?.department || 'General'}</p>
             </div>
             <div className="p-4 bg-slate-50 dark:bg-slate-900/50 rounded-lg border border-slate-100 dark:border-slate-700 md:col-span-2">
                <p className="text-xs text-slate-500 uppercase font-bold">Email Address</p>
                <div className="flex justify-between items-center">
                    {isEditing ? (
                        <input
                            type="email"
                            value={editForm.email}
                            onChange={(e) => setEditForm({...editForm, email: e.target.value})}
                            className="w-full mt-1 px-2 py-1 border border-slate-300 rounded text-sm text-slate-900 dark:text-slate-900"
                        />
                    ) : (
                        <p className="text-sm font-medium text-slate-900 dark:text-white mt-1">{user?.email}</p>
                    )}
                    {!isEditing && (
                        <span className="text-xs text-emerald-600 bg-emerald-50 dark:bg-emerald-900/20 px-2 py-0.5 rounded flex items-center gap-1">
                            <i className="fa-solid fa-circle-check"></i> Verified
                        </span>
                    )}
                </div>
             </div>
          </div>
        </div>
      </div>

      {/* Student Information Card */}
      {isStudent && (
        <div className="bg-white dark:bg-slate-800 rounded-xl shadow-sm border border-slate-100 dark:border-slate-700 p-6">
          <h3 className="text-lg font-bold text-slate-900 dark:text-white mb-4 flex items-center gap-2">
            <i className="fa-solid fa-id-card text-brand-600"></i> Student Information
          </h3>

          {isEditing ? (
            <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-4">
              <div>
                <label className="block text-xs font-bold text-slate-500 uppercase mb-1">Date of Birth</label>
                <input type="date" value={editForm.dateOfBirth} onChange={e => setEditForm({...editForm, dateOfBirth: e.target.value})}
                  className="w-full px-3 py-2 rounded-lg border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-900 text-slate-900 dark:text-white text-sm" />
              </div>
              <div>
                <label className="block text-xs font-bold text-slate-500 uppercase mb-1">Sex</label>
                <select value={editForm.sex} onChange={e => setEditForm({...editForm, sex: e.target.value as Student['sex']})}
                  className="w-full px-3 py-2 rounded-lg border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-900 text-slate-900 dark:text-white text-sm">
                  <option value="">Select...</option>
                  <option value="MALE">Male</option>
                  <option value="FEMALE">Female</option>
                </select>
              </div>
              <div>
                <label className="block text-xs font-bold text-slate-500 uppercase mb-1">Admission Number</label>
                <input type="text" value={editForm.admissionNumber} onChange={e => setEditForm({...editForm, admissionNumber: e.target.value})}
                  className="w-full px-3 py-2 rounded-lg border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-900 text-slate-900 dark:text-white text-sm" />
              </div>
              <div>
                <label className="block text-xs font-bold text-slate-500 uppercase mb-1">National ID</label>
                <input type="text" value={editForm.nationalId} onChange={e => setEditForm({...editForm, nationalId: e.target.value})}
                  className="w-full px-3 py-2 rounded-lg border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-900 text-slate-900 dark:text-white text-sm" />
              </div>
              <div>
                <label className="block text-xs font-bold text-slate-500 uppercase mb-1">NMC Index Number</label>
                <input type="text" value={editForm.nmcIndexNumber} onChange={e => setEditForm({...editForm, nmcIndexNumber: e.target.value})}
                  className="w-full px-3 py-2 rounded-lg border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-900 text-slate-900 dark:text-white text-sm" />
              </div>
              <div>
                <label className="block text-xs font-bold text-slate-500 uppercase mb-1">Sponsor Type</label>
                <select value={editForm.sponsorType} onChange={e => setEditForm({...editForm, sponsorType: e.target.value as Student['sponsorType']})}
                  className="w-full px-3 py-2 rounded-lg border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-900 text-slate-900 dark:text-white text-sm">
                  <option value="">Select...</option>
                  <option value="GOVERNMENT">Government</option>
                  <option value="PRIVATE">Private</option>
                  <option value="FOREIGN">Foreign</option>
                  <option value="SELF">Self</option>
                </select>
              </div>
              <div className="sm:col-span-2">
                <label className="block text-xs font-bold text-slate-500 uppercase mb-1">Address</label>
                <input type="text" value={editForm.address} onChange={e => setEditForm({...editForm, address: e.target.value})}
                  className="w-full px-3 py-2 rounded-lg border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-900 text-slate-900 dark:text-white text-sm" />
              </div>
              <div>
                <label className="block text-xs font-bold text-slate-500 uppercase mb-1">Next of Kin Name</label>
                <input type="text" value={editForm.nextOfKinName} onChange={e => setEditForm({...editForm, nextOfKinName: e.target.value})}
                  className="w-full px-3 py-2 rounded-lg border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-900 text-slate-900 dark:text-white text-sm" />
              </div>
              <div>
                <label className="block text-xs font-bold text-slate-500 uppercase mb-1">Next of Kin Phone</label>
                <input type="text" value={editForm.nextOfKinPhone} onChange={e => setEditForm({...editForm, nextOfKinPhone: e.target.value})}
                  className="w-full px-3 py-2 rounded-lg border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-900 text-slate-900 dark:text-white text-sm" />
              </div>
              <div>
                <label className="block text-xs font-bold text-slate-500 uppercase mb-1">Next of Kin Relation</label>
                <input type="text" value={editForm.nextOfKinRelation} onChange={e => setEditForm({...editForm, nextOfKinRelation: e.target.value})}
                  className="w-full px-3 py-2 rounded-lg border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-900 text-slate-900 dark:text-white text-sm" />
              </div>
            </div>
          ) : (
            <div className="grid grid-cols-2 sm:grid-cols-3 lg:grid-cols-4 gap-3">
              {field('Date of Birth', student?.dateOfBirth)}
              {field('Sex', student?.sex)}
              {field('Admission Number', student?.admissionNumber)}
              {field('National ID', student?.nationalId)}
              {field('NMC Index Number', student?.nmcIndexNumber)}
              {field('Sponsor Type', student?.sponsorType)}
              {field('Address', student?.address)}
              {field('Next of Kin', student?.nextOfKinName)}
              {field('Next of Kin Phone', student?.nextOfKinPhone)}
              {field('Relationship', student?.nextOfKinRelation)}
              {!student?.dateOfBirth && !student?.admissionNumber && !student?.sex && (
                <p className="col-span-full text-sm text-slate-400 italic">No additional information on file. Click Edit Profile to add details.</p>
              )}
            </div>
          )}
        </div>
      )}

      <div className="grid grid-cols-1 lg:grid-cols-2 gap-6">
        {/* Security Settings */}
        <div className="bg-white dark:bg-slate-800 rounded-xl shadow-sm border border-slate-100 dark:border-slate-700 p-6">
            <h3 className="text-lg font-bold text-slate-900 dark:text-white mb-4 flex items-center gap-2">
                <i className="fa-solid fa-shield-halved text-brand-600"></i> Security Settings
            </h3>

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
                        className="flex-1 px-3 py-2 rounded-lg border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-900 text-slate-900 dark:text-white text-sm focus:ring-2 focus:ring-brand-500 focus:outline-none"
                      />
                      <button
                        onClick={handleRegisterPasskey}
                        disabled={registeringPasskey}
                        className="px-3 py-2 bg-brand-600 text-white text-sm font-medium rounded-lg hover:bg-brand-700 transition disabled:opacity-60 flex items-center gap-1.5 whitespace-nowrap"
                      >
                        {registeringPasskey
                          ? <><i className="fa-solid fa-spinner fa-spin"></i> Registering…</>
                          : <><i className="fa-solid fa-key"></i> Register Passkey</>
                        }
                      </button>
                    </div>

                    {passkeyLoading ? (
                      <p className="text-xs text-slate-400 italic">Loading passkeys…</p>
                    ) : passkeys.length > 0 ? (
                      <ul className="divide-y divide-slate-100 dark:divide-slate-700 rounded-lg border border-slate-200 dark:border-slate-700 overflow-hidden">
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

                <div className={`flex items-center justify-between ${webAuthnSupported ? 'pt-4 border-t border-slate-100 dark:border-slate-700' : ''}`}>
                    <div>
                        <p className="font-medium text-slate-900 dark:text-white">Password</p>
                        <p className="text-xs text-slate-500">Update your account password</p>
                    </div>
                    <button onClick={() => { setShowPwModal(true); setPwError(''); setPwSuccess(false); }} className="text-sm font-medium text-brand-600 hover:text-brand-700">Change</button>
                </div>
            </div>
        </div>

        {/* Preferences */}
        <div className="bg-white dark:bg-slate-800 rounded-xl shadow-sm border border-slate-100 dark:border-slate-700 p-6">
            <h3 className="text-lg font-bold text-slate-900 dark:text-white mb-4 flex items-center gap-2">
                <i className="fa-solid fa-sliders text-slate-600 dark:text-slate-400"></i> Preferences
            </h3>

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
                    <button
                        onClick={toggleTheme}
                        className="px-3 py-1.5 bg-slate-100 dark:bg-slate-700 rounded-lg text-xs font-medium text-slate-700 dark:text-slate-300 border border-slate-200 dark:border-slate-600"
                    >
                        {isDark ? 'Switch to Light' : 'Switch to Dark'}
                    </button>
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
        </div>

        <button
            onClick={logout}
            className="lg:col-span-2 w-full p-4 border border-red-200 dark:border-red-900/50 bg-red-50 dark:bg-red-900/10 text-red-600 rounded-xl font-medium hover:bg-red-100 dark:hover:bg-red-900/20 transition flex items-center justify-center gap-2"
        >
            <i className="fa-solid fa-right-from-bracket"></i>
            Sign Out of Account
        </button>
      </div>

      {/* Password Change Modal */}
      {showPwModal && (
        <div className="fixed inset-0 z-50 flex items-center justify-center p-4">
          <div className="absolute inset-0 bg-black/50 backdrop-blur-sm" onClick={() => !pwLoading && setShowPwModal(false)} />
          <div className="relative bg-white dark:bg-slate-900 rounded-2xl w-full max-w-md shadow-2xl overflow-hidden">
            <div className="px-6 py-4 border-b border-slate-100 dark:border-slate-800 flex justify-between items-center">
              <h3 className="text-lg font-bold text-slate-900 dark:text-white">Change Password</h3>
              <button onClick={() => setShowPwModal(false)} disabled={pwLoading} className="text-slate-400 hover:text-slate-600">
                <i className="fa-solid fa-xmark text-xl"></i>
              </button>
            </div>
            <div className="p-6 space-y-4">
              {pwSuccess ? (
                <div className="text-center py-6">
                  <i className="fa-solid fa-circle-check text-5xl text-emerald-500 mb-3 block"></i>
                  <p className="font-bold text-slate-900 dark:text-white">Password updated successfully!</p>
                </div>
              ) : (
                <>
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
                        className="w-full px-3 py-2 rounded-lg border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-800 text-slate-900 dark:text-white text-sm focus:ring-2 focus:ring-brand-500 focus:outline-none"
                        disabled={pwLoading}
                      />
                    </div>
                  ))}
                  <div className="flex gap-3 pt-2">
                    <button onClick={() => setShowPwModal(false)} disabled={pwLoading}
                      className="flex-1 py-2 bg-slate-100 dark:bg-slate-800 text-slate-700 dark:text-slate-300 rounded-lg text-sm font-medium hover:bg-slate-200 transition">
                      Cancel
                    </button>
                    <button onClick={handlePasswordChange} disabled={pwLoading || !pwForm.current || !pwForm.next || !pwForm.confirm}
                      className="flex-1 py-2 bg-brand-600 text-white rounded-lg text-sm font-medium hover:bg-brand-700 transition disabled:opacity-60 flex items-center justify-center gap-2">
                      {pwLoading ? <i className="fa-solid fa-spinner fa-spin"></i> : null}
                      Update Password
                    </button>
                  </div>
                </>
              )}
            </div>
          </div>
        </div>
      )}
    </div>
  );
};

export default Profile;
