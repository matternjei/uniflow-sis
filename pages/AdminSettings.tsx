import { useInstitution } from '../services/api/institutionService';
import React, { useState, useEffect } from 'react';
import { useAuth } from '../context/AuthContext';
import { UserRole, AcademicConfig, InstitutionSettings } from '../types';
import { Navigate } from 'react-router-dom';
import { performActivityReset, performFullAcademicReset } from '../services/adminResetService';
import {
    fetchAcademicConfig,
    fetchAuditLogs,
    checkDatabaseHealth,
    getInstitutionSettings,
    saveInstitutionSettings,
} from '../services/dataService';
import { useToast } from '../components/Toast';
import { PageHeader, Badge, Button, Modal, Card } from '../components/ui';
import AutomationSettings from '../components/admin/AutomationSettings';

type ResetMode = 'ACTIVITY' | 'FULL' | null;

const AdminSettings: React.FC = () => {
  const branding = useInstitution();
  const { user } = useAuth();
  const { showToast } = useToast();

  // Modal & Safety State
  const [resetMode, setResetMode] = useState<ResetMode>(null);
  const [confirmText, setConfirmText] = useState('');
  const [isProcessing, setIsProcessing] = useState(false);
  const [dbHealth, setDbHealth] = useState<{ status: 'ONLINE' | 'OFFLINE' | 'RESTRICTED'; latency?: number } | null>(null);
  const [academicConfig, setAcademicConfig] = useState<AcademicConfig | null>(null);
  const [recentActivity, setRecentActivity] = useState<{ total: number; latestAction?: string; latestTime?: string } | null>(null);
  const [exporting, setExporting] = useState(false);
  const [institution, setInstitution] = useState<InstitutionSettings | null>(null);
  const [savingInstitution, setSavingInstitution] = useState(false);

  useEffect(() => {
      const loadHealth = async () => {
          try {
              const health = await checkDatabaseHealth();
              setDbHealth(health);
          } catch {
              setDbHealth(null);
          }
      };
      const loadConfig = async () => {
          try {
              const config = await fetchAcademicConfig();
              setAcademicConfig(config as AcademicConfig);
          } catch { /* ignore */ }
      };
      const loadActivity = async () => {
          try {
              const logs = await fetchAuditLogs(5);
              setRecentActivity({
                  total: logs.length,
                  latestAction: logs[0]?.action,
                  latestTime: logs[0]?.timestamp ? new Date(logs[0].timestamp).toLocaleString('en-GB', { day: '2-digit', month: 'short', hour: '2-digit', minute: '2-digit' }) : undefined,
              });
          } catch { /* ignore */ }
      };
      const loadInstitution = async () => {
          try {
              setInstitution(await getInstitutionSettings());
          } catch { /* ignore */ }
      };
      loadHealth();
      loadConfig();
      loadActivity();
      loadInstitution();
  }, []);

  // Security Check
  if (user?.role !== UserRole.ADMIN) {
    return <Navigate to="/" replace />;
  }

  const handleExecuteReset = async () => {
      const requiredPhrase = resetMode === 'ACTIVITY' ? 'WIPE-ACTIVITY' : 'FULL-RESET';
      if (confirmText !== requiredPhrase) return;

      setIsProcessing(true);
      try {
          if (resetMode === 'ACTIVITY') {
              const res = await performActivityReset() as { message: string; registrations?: number; studentsReset?: number };
              showToast(`Activity Reset Complete. Cleared ${res.registrations} registrations and reset ${res.studentsReset} students.`);
          } else {
              const res = await performFullAcademicReset();
              showToast(`Full reset complete. ${res.total} records affected. Users, courses, and system configuration were preserved.`);
          }
          setResetMode(null);
          setConfirmText('');
      } catch (error: unknown) {
          console.error("Reset failed:", error);
          showToast(error instanceof Error ? error.message : "Atomic reset operation failed.", "error");
      } finally {
          setIsProcessing(false);
      }
  };

  const handleSaveInstitution = async () => {
      if (!institution) return;
      setSavingInstitution(true);
      try {
          const saved = await saveInstitutionSettings(institution);
          setInstitution(saved);
          showToast('Institution details saved successfully.', 'success');
      } catch (error) {
          console.error('Failed to save institution settings:', error);
          showToast('Failed to save institution details.', 'error');
      } finally {
          setSavingInstitution(false);
      }
  };

  const updateInstitutionField = (key: keyof InstitutionSettings, value: string) => {
      setInstitution(prev => prev ? { ...prev, [key]: value } : prev);
  };

  return (
    <div className="space-y-5 pb-20">
      <PageHeader
        title="System Administration"
        subtitle="Configure core parameters and database maintenance."
      />

      <div className="grid grid-cols-1 lg:grid-cols-2 gap-6">
          {/* Portal Configuration — Firebase Console settings */}
          <Card padding="lg" variant="panel">
              <h3 className="text-lg font-bold text-slate-900 dark:text-white mb-4">Portal Configuration</h3>
              <div className="space-y-4">
                  {/* MFA info card */}
                  <div className="flex gap-3 p-4 bg-brand-50 dark:bg-brand-900/20 rounded-2xl border border-[#bec9c5]/70 dark:border-brand-800">
                      <i className="fa-solid fa-shield-halved text-brand-600 dark:text-brand-400 mt-0.5 flex-shrink-0"></i>
                      <div>
                          <p className="text-sm font-semibold text-brand-900 dark:text-brand-300">Multi-Factor Authentication</p>
                          <p className="text-xs text-brand-700 dark:text-brand-400 mt-1">
                              MFA enforcement is configured in the Firebase Console under
                              <span className="font-mono bg-blue-100 dark:bg-blue-900 px-1 rounded mx-1">Authentication › Sign-in method › Multi-factor authentication</span>.
                              It cannot be toggled programmatically from the client SDK.
                          </p>
                      </div>
                  </div>
                  {/* Automated backups info card */}
                  <div className="flex gap-3 p-4 bg-emerald-50 dark:bg-emerald-900/20 rounded-2xl border border-emerald-200 dark:border-emerald-800">
                      <i className="fa-solid fa-database text-emerald-600 dark:text-emerald-400 mt-0.5 flex-shrink-0"></i>
                      <div>
                          <p className="text-sm font-semibold text-emerald-900 dark:text-emerald-300">Automated Grade Backups</p>
                          <p className="text-xs text-emerald-700 dark:text-emerald-400 mt-1">
                              Firestore scheduled exports are configured in the Firebase Console under
                              <span className="font-mono bg-emerald-100 dark:bg-emerald-900 px-1 rounded mx-1">Firestore Database › Import/Export</span>.
                              A Cloud Scheduler job can automate exports to a Cloud Storage bucket.
                          </p>
                      </div>
                  </div>
              </div>
              <p className="text-[10px] text-slate-400 mt-4 italic">v1.0.8 Cloud Distribution</p>
          </Card>

          <Card padding="lg" variant="panel">
              <h3 className="text-lg font-bold text-slate-900 dark:text-white mb-4">Cloud Statistics</h3>
              <div className="grid grid-cols-2 gap-4">
                  <div className="p-4 bg-[#f1f8f7] dark:bg-slate-900/50 rounded-2xl border border-[#bec9c5]/70 dark:border-slate-700">
                      <p className="text-[10px] uppercase font-bold text-slate-400">Status</p>
                      <p className={`text-lg font-bold ${dbHealth === null ? 'text-slate-400' : dbHealth.status === 'ONLINE' ? 'text-emerald-600' : 'text-red-500'}`}>
                          {dbHealth === null ? 'Checking…' : dbHealth.status === 'ONLINE' ? 'Online' : 'Offline'}
                      </p>
                  </div>
                  <div className="p-4 bg-[#f1f8f7] dark:bg-slate-900/50 rounded-2xl border border-[#bec9c5]/70 dark:border-slate-700">
                      <p className="text-[10px] uppercase font-bold text-slate-400">Latency</p>
                      <p className="text-lg font-bold text-slate-700 dark:text-white">
                          {dbHealth === null ? '—' : `${dbHealth.latency}ms`}
                      </p>
                  </div>
              </div>
          </Card>
      </div>

      {/* Academic Calendar & Institution Profile */}
      <div className="grid grid-cols-1 lg:grid-cols-2 gap-6">
          {/* Academic Calendar */}
          <Card padding="lg" variant="panel">
              <div className="flex items-center gap-2 mb-4">
                  <i className="fa-solid fa-calendar-days text-brand-500"></i>
                  <h3 className="text-lg font-bold text-slate-900 dark:text-white">Academic Calendar</h3>
              </div>
              {academicConfig ? (
                  <div className="space-y-3">
                      <div className="flex justify-between items-center p-3 bg-[#f1f8f7] dark:bg-slate-900/50 rounded-2xl border border-[#bec9c5]/60 dark:border-slate-700">
                          <span className="text-xs font-bold text-slate-400 uppercase">Academic Year</span>
                          <span className="text-sm font-bold text-slate-900 dark:text-white">{academicConfig.academicYear || '—'}</span>
                      </div>
                      <div className="flex justify-between items-center p-3 bg-[#f1f8f7] dark:bg-slate-900/50 rounded-2xl border border-[#bec9c5]/60 dark:border-slate-700">
                          <span className="text-xs font-bold text-slate-400 uppercase">Current Semester</span>
                          <span className="text-sm font-bold text-slate-900 dark:text-white">Semester {academicConfig.semester || '—'}</span>
                      </div>
                      <div className="flex justify-between items-center p-3 bg-[#f1f8f7] dark:bg-slate-900/50 rounded-2xl border border-[#bec9c5]/60 dark:border-slate-700">
                          <span className="text-xs font-bold text-slate-400 uppercase">Registration</span>
                          <Badge size="sm" variant={academicConfig.isOpen ? 'success' : 'danger'}>
                              {academicConfig.isOpen ? 'OPEN' : 'CLOSED'}
                          </Badge>
                      </div>
                      {academicConfig.registrationCloseDate && (
                          <div className="flex justify-between items-center p-3 bg-[#f1f8f7] dark:bg-slate-900/50 rounded-2xl border border-[#bec9c5]/60 dark:border-slate-700">
                              <span className="text-xs font-bold text-slate-400 uppercase">Closes On</span>
                              <span className="text-sm font-medium text-slate-700 dark:text-slate-300">{new Date(academicConfig.registrationCloseDate).toLocaleDateString('en-GB', { day: 'numeric', month: 'short', year: 'numeric' })}</span>
                          </div>
                      )}
                  </div>
              ) : (
                  <div className="p-6 text-center text-slate-400 text-sm">
                      <i className="fa-solid fa-circle-notch fa-spin mr-2"></i>Loading…
                  </div>
              )}
          </Card>

          {/* Institution Profile */}
          <Card padding="lg" variant="panel">
              <div className="flex items-center gap-2 mb-4">
                  <i className="fa-solid fa-building-columns text-brand-500"></i>
                  <h3 className="text-lg font-bold text-slate-900 dark:text-white">Institution Profile</h3>
              </div>
              {institution ? (
                  <div className="space-y-4">
                      <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                          {[
                              ['name', 'Institution Name'],
                              ['address', 'Address'],
                              ['contact', 'Contact'],
                              ['website', 'Website'],
                              ['email', 'Email'],
                              ['headOfInstitution', 'Head of Institution'],
                          ].map(([key, label]) => (
                              <label key={key} className={key === 'headOfInstitution' ? 'sm:col-span-2' : ''}>
                                  <span className="block text-[10px] uppercase font-bold text-slate-400 mb-1">{label}</span>
                                  <input
                                      type={key === 'email' ? 'email' : 'text'}
                                      value={String(institution[key as keyof InstitutionSettings] ?? '')}
                                      onChange={event => updateInstitutionField(key as keyof InstitutionSettings, event.target.value)}
                                      className="w-full px-3 py-2.5 rounded-xl border border-[#bec9c5] dark:border-slate-700 bg-[#f1f8f7] dark:bg-slate-900 text-sm text-slate-900 dark:text-white focus:outline-none focus:ring-2 focus:ring-brand-600/20"
                                  />
                              </label>
                          ))}
                      </div>
                      <Button
                          onClick={handleSaveInstitution}
                          loading={savingInstitution}
                          disabled={savingInstitution}
                          icon="fa-solid fa-floppy-disk"
                      >
                          Save Institution Details
                      </Button>
                  </div>
              ) : (
                  <div className="p-6 text-center text-slate-400 text-sm">
                      <i className="fa-solid fa-circle-notch fa-spin mr-2"></i>Loading...
                  </div>
              )}
              {false && (
              <div className="space-y-3">
                  <div className="flex items-center gap-4 p-4 bg-[#f1f8f7] dark:bg-slate-900/50 rounded-2xl border border-[#bec9c5]/70 dark:border-slate-700">
                      <div className="w-12 h-12 bg-brand-100 dark:bg-brand-900/30 text-brand-600 rounded-full flex items-center justify-center text-lg">
                          <i className="fa-solid fa-graduation-cap"></i>
                      </div>
                      <div>
                          <p className="font-bold text-slate-900 dark:text-white text-sm">{branding.displayName}</p>
                          <p className="text-xs text-slate-500">{branding.signoffName} · UniFlow SIS v1.0</p>
                      </div>
                  </div>
                  <div className="flex justify-between items-center p-3 bg-[#f1f8f7] dark:bg-slate-900/50 rounded-2xl border border-[#bec9c5]/60 dark:border-slate-700">
                      <span className="text-xs font-bold text-slate-400 uppercase">Contact Email</span>
                      <span className="text-sm text-slate-700 dark:text-slate-300">admin@{branding.accountEmailDomain}</span>
                  </div>
                  <div className="flex justify-between items-center p-3 bg-[#f1f8f7] dark:bg-slate-900/50 rounded-2xl border border-[#bec9c5]/60 dark:border-slate-700">
                      <span className="text-xs font-bold text-slate-400 uppercase">Firebase Project</span>
                      <span className="text-xs font-mono text-slate-500">gen-lang-client-0681402585</span>
                  </div>
              </div>
              )}
          </Card>
      </div>

      {/* Session Management & Data Management */}
      <div className="grid grid-cols-1 lg:grid-cols-2 gap-6">
          {/* Session Activity */}
          <Card padding="lg" variant="panel">
              <div className="flex items-center gap-2 mb-4">
                  <i className="fa-solid fa-chart-line text-brand-500"></i>
                  <h3 className="text-lg font-bold text-slate-900 dark:text-white">Recent Activity</h3>
              </div>
              {recentActivity ? (
                  <div className="space-y-3">
                      <div className="flex justify-between items-center p-3 bg-[#f1f8f7] dark:bg-slate-900/50 rounded-2xl border border-[#bec9c5]/60 dark:border-slate-700">
                          <span className="text-xs font-bold text-slate-400 uppercase">Latest Action</span>
                          <span className="text-xs font-mono text-slate-700 dark:text-slate-300">{recentActivity.latestAction || '—'}</span>
                      </div>
                      <div className="flex justify-between items-center p-3 bg-[#f1f8f7] dark:bg-slate-900/50 rounded-2xl border border-[#bec9c5]/60 dark:border-slate-700">
                          <span className="text-xs font-bold text-slate-400 uppercase">At</span>
                          <span className="text-sm text-slate-700 dark:text-slate-300">{recentActivity.latestTime || '—'}</span>
                      </div>
                      <p className="text-[10px] text-slate-400 italic mt-2">View full audit log under Admin → Audit Log.</p>
                  </div>
              ) : (
                  <div className="p-6 text-center text-slate-400 text-sm">
                      <i className="fa-solid fa-circle-notch fa-spin mr-2"></i>Loading…
                  </div>
              )}
          </Card>

          {/* Data Management */}
          <Card padding="lg" variant="panel">
              <div className="flex items-center gap-2 mb-4">
                  <i className="fa-solid fa-hard-drive text-brand-500"></i>
                  <h3 className="text-lg font-bold text-slate-900 dark:text-white">Data Management</h3>
              </div>
              <div className="space-y-3">
                  <Button
                      variant="secondary"
                      fullWidth
                      loading={exporting}
                      disabled={exporting}
                      icon={<i className="fa-solid fa-file-csv text-brand-500"></i>}
                      className="p-3 justify-start gap-3 text-left"
                      onClick={async () => {
                          setExporting(true);
                          try {
                              const logs = await fetchAuditLogs(500);
                              const header = 'Timestamp,Action,User,Details\n';
                              const rows = logs.map(l =>
                                  `"${l.timestamp}","${l.action}","${l.userId}","${(l.details || '').replace(/"/g, '""')}"`
                              ).join('\n');
                              const blob = new Blob([header + rows], { type: 'text/csv' });
                              const url = URL.createObjectURL(blob);
                              const a = document.createElement('a');
                              a.href = url;
                              a.download = `audit_export_${new Date().toISOString().slice(0, 10)}.csv`;
                              document.body.appendChild(a);
                              a.click();
                              document.body.removeChild(a);
                              URL.revokeObjectURL(url);
                              showToast('Audit log exported successfully.');
                          } catch {
                              showToast('Export failed.', 'error');
                          } finally {
                              setExporting(false);
                          }
                      }}
                  >
                      <div>
                          <p className="text-sm font-bold text-slate-900 dark:text-white">Export Audit Log</p>
                          <p className="text-[10px] text-slate-400">Download recent audit entries as CSV.</p>
                      </div>
                  </Button>
                  <div className="p-3 rounded-2xl border border-[#bec9c5] dark:border-slate-700 bg-[#f1f8f7] dark:bg-slate-900/50 flex items-center gap-3">
                      <i className="fa-solid fa-cloud-arrow-up text-slate-400"></i>
                      <div>
                          <p className="text-sm font-bold text-slate-900 dark:text-white">Cloud Backups</p>
                          <p className="text-[10px] text-slate-400">Managed via Firebase Console → Firestore → Import/Export.</p>
                      </div>
                  </div>
              </div>
          </Card>
      </div>

      <AutomationSettings />

      {/* DANGER ZONE */}
      <div className="mt-12 border-t-2 border-red-100 dark:border-red-900/30 pt-8">
          <div className="flex items-center gap-3 mb-6">
              <div className="w-10 h-10 rounded-full bg-red-100 dark:bg-red-900/30 text-red-600 flex items-center justify-center">
                  <i className="fa-solid fa-radiation"></i>
              </div>
              <div>
                  <h2 className="text-xl font-black text-red-600 uppercase tracking-tight">Danger Zone</h2>
                  <p className="text-sm text-slate-500">Atomic database operations. IRREVERSIBLE ACTION.</p>
              </div>
          </div>

          <div className="grid grid-cols-1 md:grid-cols-2 gap-6">
              {/* Option A */}
              <div className="bg-white dark:bg-slate-800 p-6 rounded-[24px] border-2 border-red-100 dark:border-red-900/20 shadow-soft hover:shadow-soft-lg transition-shadow">
                  <h4 className="font-bold text-slate-900 dark:text-white mb-2">Reset Student Activity</h4>
                  <p className="text-xs text-slate-500 mb-6 leading-relaxed">
                      Wipes all <strong>Registrations, Grades, and Assessments</strong>. Resets student profiles to 'Unregistered'. Keeps Course Catalog and User Accounts intact. Use for Iterative Testing.
                  </p>
                  <Button
                    variant="danger"
                    fullWidth
                    icon={<i className="fa-solid fa-trash-can-arrow-up"></i>}
                    onClick={() => setResetMode('ACTIVITY')}
                  >
                      Clear All Session Data
                  </Button>
              </div>

              {/* Option B */}
              <div className="bg-slate-900 p-6 rounded-2xl border-2 border-red-600 shadow-xl">
                  <h4 className="font-bold text-white mb-2">Full Academic Reset</h4>
                  <p className="text-xs text-slate-400 mb-6 leading-relaxed">
                      Wipes academic setup, offerings, attendance, payments/bills, results, clearance/graduation, service requests, holds, schedules, assessment setup, audit logs, and progression history. Users, courses, and system configuration are preserved.
                  </p>
                  <Button
                    variant="danger"
                    fullWidth
                    icon={<i className="fa-solid fa-bomb"></i>}
                    onClick={() => setResetMode('FULL')}
                    className="shadow-lg shadow-red-600/30"
                  >
                      Execute Full Reset
                  </Button>
              </div>
          </div>
      </div>

      {/* SAFETY MODAL */}
      <Modal
          isOpen={!!resetMode}
          onClose={() => !isProcessing && setResetMode(null)}
          title="Confirm Reset"
          size="sm"
          closeOnBackdrop={!isProcessing}
          closeOnEscape={!isProcessing}
      >
          <div className="p-8 text-center border-t-8 border-red-600 rounded-b-2xl">
              <div className="w-20 h-20 bg-red-100 dark:bg-red-900/30 text-red-600 rounded-full flex items-center justify-center mx-auto mb-6 text-3xl">
                  <i className="fa-solid fa-shield-virus fa-beat-low"></i>
              </div>
              <p className="text-sm text-slate-500 mb-8">
                  This will permanently purge matching testing data from the UniFlow SIS database. To proceed, please type the phrase below exactly:
                  <br/>
                  <span className="font-mono font-bold text-red-600 text-lg block mt-2 select-none">
                      {resetMode === 'ACTIVITY' ? 'WIPE-ACTIVITY' : 'FULL-RESET'}
                  </span>
              </p>

              <input
                type="text"
                value={confirmText}
                onChange={(e) => setConfirmText(e.target.value)}
                placeholder="Enter confirmation phrase"
                className="w-full p-4 bg-[#f1f8f7] dark:bg-slate-800 rounded-xl border-2 border-[#bec9c5] dark:border-slate-700 text-center font-bold tracking-widest text-slate-900 dark:text-white focus:border-red-500 outline-none mb-6"
              />

              <div className="flex gap-4">
                  <Button
                    variant="ghost"
                    onClick={() => setResetMode(null)}
                    disabled={isProcessing}
                    className="flex-1 py-4"
                  >
                      Cancel
                  </Button>
                  <Button
                    variant="danger"
                    loading={isProcessing}
                    onClick={handleExecuteReset}
                    disabled={isProcessing || confirmText !== (resetMode === 'ACTIVITY' ? 'WIPE-ACTIVITY' : 'FULL-RESET')}
                    icon={<i className="fa-solid fa-check"></i>}
                    className="flex-[2] py-4"
                  >
                      Execute Wipe
                  </Button>
              </div>
          </div>
      </Modal>
    </div>
  );
};

export default AdminSettings;
