import React, { useState } from 'react';
import { useQuery, useMutation, useQueryClient } from '@tanstack/react-query';
import { useAuth } from '../context/AuthContext';
import { UserRole } from '../types';
import { apiFetch, fetchList } from '../services/apiClient';
import { useToast } from '../components/Toast';
import { Card, Button, Badge, PageHeader, ConfirmDialog } from '../components/ui';

interface PrivacyConsent {
  id: number;
  consent_type: string;
  granted: boolean;
  granted_at: string;
  revoked_at: string | null;
  ip_address: string | null;
}

interface DataExportRequest {
  id: number;
  status: string;
  requested_at: string;
  completed_at: string | null;
  expires_at: string | null;
  download_count: number;
}

const CONSENT_LABELS: Record<string, { label: string; description: string }> = {
  DATA_PROCESSING: {
    label: 'Data Processing',
    description: 'Allow the institution to process your personal and academic data for educational administration.',
  },
  MARKETING: {
    label: 'Marketing Communications',
    description: 'Receive newsletters, event invitations, and promotional content from the institution.',
  },
  ANALYTICS: {
    label: 'Analytics & Improvement',
    description: 'Allow anonymized data usage for institutional research and platform improvement.',
  },
  THIRD_PARTY: {
    label: 'Third-Party Sharing',
    description: 'Allow sharing of academic records with NMC, employers, and other authorized bodies.',
  },
};

const STATUS_BADGE: Record<string, 'success' | 'warning' | 'danger' | 'info' | 'default'> = {
  PENDING: 'warning',
  PROCESSING: 'info',
  READY: 'success',
  DOWNLOADED: 'default',
  EXPIRED: 'danger',
};

const PrivacySettings: React.FC = () => {
  const { user } = useAuth();
  const { showToast } = useToast();
  const queryClient = useQueryClient();
  const isAdmin = user?.role === UserRole.ADMIN;

  const [confirmRevoke, setConfirmRevoke] = useState<PrivacyConsent | null>(null);
  const [exportData, setExportData] = useState<Record<string, unknown> | null>(null);

  // Fetch consents
  const { data: consents = [], isLoading: loadingConsents } = useQuery({
    queryKey: ['privacy-consents'],
    queryFn: () => fetchList<PrivacyConsent>('privacy/consents/'),
  });

  // Fetch export requests
  const { data: exports = [], isLoading: loadingExports } = useQuery({
    queryKey: ['data-exports'],
    queryFn: () => fetchList<DataExportRequest>('privacy/export-requests/'),
  });

  // Grant consent
  const grantMutation = useMutation({
    mutationFn: (consentType: string) =>
      apiFetch<PrivacyConsent>('privacy/consents/', { method: 'POST', body: JSON.stringify({ consent_type: consentType, granted: true }) }),
    onSuccess: () => {
      queryClient.invalidateQueries({ queryKey: ['privacy-consents'] });
      showToast('Consent granted.', 'success');
    },
  });

  // Revoke consent
  const revokeMutation = useMutation({
    mutationFn: (id: number) =>
      apiFetch<PrivacyConsent>(`privacy/consents/${id}/revoke/`, { method: 'POST' }),
    onSuccess: () => {
      queryClient.invalidateQueries({ queryKey: ['privacy-consents'] });
      setConfirmRevoke(null);
      showToast('Consent revoked.', 'success');
    },
  });

  // Request data export
  const exportMutation = useMutation({
    mutationFn: () =>
      apiFetch<DataExportRequest>('privacy/export-requests/', { method: 'POST', body: JSON.stringify({}) }),
    onSuccess: () => {
      queryClient.invalidateQueries({ queryKey: ['data-exports'] });
      showToast('Data export requested. Processing will begin shortly.', 'info');
    },
  });

  // Process export (triggers data collection)
  const processMutation = useMutation({
    mutationFn: (id: number) =>
      apiFetch<{ status: string; data: Record<string, unknown> }>(`privacy/export-requests/${id}/process/`, { method: 'POST' }),
    onSuccess: (result) => {
      queryClient.invalidateQueries({ queryKey: ['data-exports'] });
      if (result.data) {
        setExportData(result.data);
      }
      showToast('Export ready for download.', 'success');
    },
  });

  // Download export
  const downloadMutation = useMutation({
    mutationFn: (id: number) =>
      apiFetch<Record<string, unknown>>(`privacy/export-requests/${id}/download/`),
    onSuccess: (data) => {
      const blob = new Blob([JSON.stringify(data, null, 2)], { type: 'application/json' });
      const url = URL.createObjectURL(blob);
      const a = document.createElement('a');
      a.href = url;
      a.download = `uniflow-data-export-${new Date().toISOString().split('T')[0]}.json`;
      a.click();
      URL.revokeObjectURL(url);
      queryClient.invalidateQueries({ queryKey: ['data-exports'] });
      showToast('Data downloaded.', 'success');
    },
  });

  // Get active consent status per type
  const consentStatus = (type: string): PrivacyConsent | undefined =>
    consents.find((c) => c.consent_type === type && c.granted);

  return (
    <div className="space-y-6">
      <PageHeader
        title="Privacy & Data"
        subtitle="Manage your data processing consents and request data exports."
        icon="fa-solid fa-shield-halved"
      />

      {/* Consent Management */}
      <Card title="Data Processing Consents">
        <div className="p-4 space-y-4">
          <p className="text-sm text-slate-500 dark:text-slate-400">
            Under data protection regulations, you have the right to control how your personal data is processed.
            Review and manage your consents below.
          </p>

          <div className="divide-y divide-slate-100 dark:divide-slate-800">
            {Object.entries(CONSENT_LABELS).map(([type, { label, description }]) => {
              const active = consentStatus(type);
              return (
                <div key={type} className="flex items-center justify-between py-4 gap-4">
                  <div className="flex-1 min-w-0">
                    <p className="text-sm font-semibold text-slate-800 dark:text-white">{label}</p>
                    <p className="text-xs text-slate-500 dark:text-slate-400 mt-0.5">{description}</p>
                    {active && (
                      <p className="text-[11px] text-slate-400 dark:text-slate-500 mt-1">
                        Granted on {new Date(active.granted_at).toLocaleDateString()}
                      </p>
                    )}
                  </div>
                  <div className="flex items-center gap-2 flex-shrink-0">
                    {active ? (
                      <>
                        <Badge variant="success">Active</Badge>
                        <Button
                          variant="outline"
                          size="sm"
                          onClick={() => setConfirmRevoke(active)}
                          loading={revokeMutation.isPending}
                        >
                          Revoke
                        </Button>
                      </>
                    ) : (
                      <>
                        <Badge variant="default">Not Granted</Badge>
                        <Button
                          variant="primary"
                          size="sm"
                          onClick={() => grantMutation.mutate(type)}
                          loading={grantMutation.isPending}
                        >
                          Grant
                        </Button>
                      </>
                    )}
                  </div>
                </div>
              );
            })}
          </div>
        </div>
      </Card>

      {/* Data Export / Subject Access Request */}
      <Card title="Data Export (Subject Access Request)">
        <div className="p-4 space-y-4">
          <p className="text-sm text-slate-500 dark:text-slate-400">
            You have the right to request a copy of all personal data we hold about you.
            Exports are available for 72 hours after processing.
          </p>

          <Button
            variant="primary"
            icon="fa-solid fa-download"
            onClick={() => exportMutation.mutate()}
            loading={exportMutation.isPending}
          >
            Request Data Export
          </Button>

          {exports.length > 0 && (
            <div className="mt-4">
              <h4 className="text-sm font-semibold text-slate-700 dark:text-slate-300 mb-2">Export History</h4>
              <div className="space-y-2">
                {exports.map((exp) => (
                  <div
                    key={exp.id}
                    className="flex items-center justify-between p-3 rounded-lg bg-slate-50 dark:bg-slate-800/50"
                  >
                    <div>
                      <p className="text-sm font-medium text-slate-700 dark:text-slate-200">
                        Export #{exp.id}
                      </p>
                      <p className="text-xs text-slate-400">
                        Requested {new Date(exp.requested_at).toLocaleString()}
                        {exp.expires_at && ` — Expires ${new Date(exp.expires_at).toLocaleString()}`}
                      </p>
                    </div>
                    <div className="flex items-center gap-2">
                      <Badge variant={STATUS_BADGE[exp.status] || 'default'}>{exp.status}</Badge>
                      {exp.status === 'PENDING' && (
                        <Button
                          variant="secondary"
                          size="sm"
                          onClick={() => processMutation.mutate(exp.id)}
                          loading={processMutation.isPending}
                        >
                          Process
                        </Button>
                      )}
                      {exp.status === 'READY' && (
                        <Button
                          variant="primary"
                          size="sm"
                          icon="fa-solid fa-download"
                          onClick={() => downloadMutation.mutate(exp.id)}
                          loading={downloadMutation.isPending}
                        >
                          Download
                        </Button>
                      )}
                    </div>
                  </div>
                ))}
              </div>
            </div>
          )}
        </div>
      </Card>

      {/* Data Retention Info */}
      <Card title="Data Retention Policy">
        <div className="p-4 space-y-3">
          <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
            {[
              { label: 'Academic Records', period: 'Retained indefinitely', icon: 'fa-solid fa-graduation-cap' },
              { label: 'Payment Records', period: '7 years after graduation', icon: 'fa-solid fa-receipt' },
              { label: 'Clinical Records', period: 'Retained indefinitely (regulatory)', icon: 'fa-solid fa-stethoscope' },
              { label: 'Login & Activity Logs', period: '2 years', icon: 'fa-solid fa-clock-rotate-left' },
              { label: 'Personal Contact Info', period: 'Until account deletion', icon: 'fa-solid fa-address-card' },
              { label: 'Data Export Files', period: '72 hours', icon: 'fa-solid fa-file-export' },
            ].map(({ label, period, icon }) => (
              <div key={label} className="flex items-start gap-3 p-3 rounded-lg bg-slate-50 dark:bg-slate-800/50">
                <i className={`${icon} text-brand-500 mt-0.5`} />
                <div>
                  <p className="text-sm font-medium text-slate-700 dark:text-slate-200">{label}</p>
                  <p className="text-xs text-slate-400">{period}</p>
                </div>
              </div>
            ))}
          </div>
        </div>
      </Card>

      {/* Your Rights section */}
      <Card title="Your Data Rights">
        <div className="p-4">
          <ul className="space-y-2 text-sm text-slate-600 dark:text-slate-400">
            <li className="flex items-start gap-2">
              <i className="fa-solid fa-check text-emerald-500 mt-0.5" />
              <span><strong>Right of Access</strong> — Request a copy of all personal data we hold about you.</span>
            </li>
            <li className="flex items-start gap-2">
              <i className="fa-solid fa-check text-emerald-500 mt-0.5" />
              <span><strong>Right to Rectification</strong> — Update your personal information via your Profile page.</span>
            </li>
            <li className="flex items-start gap-2">
              <i className="fa-solid fa-check text-emerald-500 mt-0.5" />
              <span><strong>Right to Erasure</strong> — Request anonymization of your data. Contact administration to initiate.</span>
            </li>
            <li className="flex items-start gap-2">
              <i className="fa-solid fa-check text-emerald-500 mt-0.5" />
              <span><strong>Right to Withdraw Consent</strong> — Revoke any data processing consent at any time above.</span>
            </li>
            <li className="flex items-start gap-2">
              <i className="fa-solid fa-check text-emerald-500 mt-0.5" />
              <span><strong>Right to Data Portability</strong> — Export your data in machine-readable JSON format.</span>
            </li>
          </ul>
        </div>
      </Card>

      {/* Consent Revoke Confirmation */}
      {confirmRevoke && (
        <ConfirmDialog
          isOpen
          variant="warning"
          title="Revoke Consent"
          message={`Are you sure you want to revoke your "${CONSENT_LABELS[confirmRevoke.consent_type]?.label}" consent? This may affect how we can process your data.`}
          confirmLabel="Revoke Consent"
          onConfirm={() => revokeMutation.mutate(confirmRevoke.id)}
          onCancel={() => setConfirmRevoke(null)}
          loading={revokeMutation.isPending}
        />
      )}

      {/* Export Data Preview Modal */}
      {exportData && (
        <div className="fixed inset-0 z-50 flex items-center justify-center p-4 bg-black/50 backdrop-blur-sm" onClick={() => setExportData(null)}>
          <div className="bg-white dark:bg-slate-900 rounded-xl shadow-2xl max-w-2xl w-full max-h-[80vh] overflow-hidden" onClick={(e) => e.stopPropagation()}>
            <div className="flex items-center justify-between p-4 border-b border-slate-200 dark:border-slate-700">
              <h3 className="font-semibold text-slate-900 dark:text-white">Exported Data Preview</h3>
              <button onClick={() => setExportData(null)} className="text-slate-400 hover:text-slate-600"><i className="fa-solid fa-xmark" /></button>
            </div>
            <pre className="p-4 text-xs text-slate-600 dark:text-slate-300 overflow-auto max-h-[60vh] font-mono">
              {JSON.stringify(exportData, null, 2)}
            </pre>
          </div>
        </div>
      )}
    </div>
  );
};

export default PrivacySettings;
