import { useInstitution } from '../../services/api/institutionService';
import React from 'react';
import { Card, Input, Select, Button, Textarea, Modal } from '../../components/ui';
import { ComposeForm } from './types';

export interface ComposeMessageProps {
    compose: ComposeForm;
    setCompose: React.Dispatch<React.SetStateAction<ComposeForm>>;
    sending: boolean;
    sendResult: { success: boolean; message: string } | null;
    showCompose: boolean;
    showPreview: boolean;
    setShowCompose: (v: boolean) => void;
    setShowPreview: (v: boolean) => void;
    onSend: () => void;
    onClear: () => void;
}

export const ComposeMessage: React.FC<ComposeMessageProps> = ({
    compose, setCompose,
    sending, sendResult,
    showCompose, showPreview,
    setShowCompose, setShowPreview,
    onSend, onClear,
}) => {
  const branding = useInstitution();
    return (
        <>
            <Card>
                <h3 className="text-base font-semibold text-slate-800 dark:text-white mb-4">
                    <i className="fa-solid fa-pen-to-square mr-2 text-brand-600"></i>
                    Compose New Notification
                </h3>

                <div className="space-y-4">
                    {/* Recipient type */}
                    <div>
                        <label className="text-xs font-semibold text-slate-600 dark:text-slate-400 uppercase tracking-wide mb-1 block">
                            Send To
                        </label>
                        <div className="flex gap-2 flex-wrap">
                            {(['individual', 'role', 'department'] as const).map(type => (
                                <button
                                    key={type}
                                    onClick={() => setCompose(prev => ({ ...prev, recipientType: type }))}
                                    className={`px-4 py-2 rounded-xl text-sm font-medium transition-all ${
                                        compose.recipientType === type
                                            ? 'bg-brand-600 text-white shadow-sm'
                                            : 'bg-slate-100 text-slate-600 hover:bg-slate-200 dark:bg-slate-800 dark:text-slate-300 dark:hover:bg-slate-700'
                                    }`}
                                >
                                    <i className={`fa-solid ${type === 'individual' ? 'fa-user' : type === 'role' ? 'fa-users' : 'fa-building'} mr-1.5`}></i>
                                    {type === 'individual' ? 'Individual Email' : type === 'role' ? 'Role Group' : 'Department'}
                                </button>
                            ))}
                        </div>
                    </div>

                    {/* Recipient input */}
                    {compose.recipientType === 'individual' && (
                        <Input
                            label="Recipient Email"
                            type="email"
                            value={compose.recipientEmail}
                            onChange={e => setCompose(prev => ({ ...prev, recipientEmail: e.target.value }))}
                            placeholder={`student@${branding.accountEmailDomain}`}
                        />
                    )}
                    {compose.recipientType === 'role' && (
                        <Select
                            label="Select Role"
                            value={compose.recipientRole}
                            onChange={e => setCompose(prev => ({ ...prev, recipientRole: e.target.value }))}
                            options={[
                                { value: '', label: '-- Select Role --' },
                                { value: 'STUDENT', label: 'All Students' },
                                { value: 'TUTOR', label: 'All Tutors' },
                                { value: 'HOD', label: 'All Heads of Department' },
                                { value: 'ADMIN', label: 'All Admins' },
                            ]}
                        />
                    )}
                    {compose.recipientType === 'department' && (
                        <Input
                            label="Department Name"
                            value={compose.recipientDepartment}
                            onChange={e => setCompose(prev => ({ ...prev, recipientDepartment: e.target.value }))}
                            placeholder="e.g. Nursing, Midwifery"
                        />
                    )}

                    {/* Subject */}
                    <Input
                        label="Subject"
                        value={compose.subject}
                        onChange={e => setCompose(prev => ({ ...prev, subject: e.target.value }))}
                        placeholder="Notification subject..."
                    />

                    {/* Body */}
                    <Textarea
                        label="Message Body"
                        value={compose.body}
                        onChange={e => setCompose(prev => ({ ...prev, body: e.target.value }))}
                        placeholder="Type your message here... (plain text, line breaks will be preserved)"
                        rows={6}
                    />

                    {/* Actions */}
                    <div className="flex items-center gap-3 pt-2">
                        <Button
                            variant="secondary"
                            size="sm"
                            onClick={() => {
                                setShowPreview(true);
                                setShowCompose(true);
                            }}
                            disabled={!compose.subject.trim() || !compose.body.trim()}
                            icon={<i className="fa-solid fa-eye"></i>}
                        >
                            Preview
                        </Button>
                        <Button
                            variant="primary"
                            size="sm"
                            onClick={onSend}
                            disabled={sending || !compose.subject.trim() || !compose.body.trim()}
                            icon={<i className="fa-solid fa-paper-plane"></i>}
                        >
                            {sending ? 'Sending...' : 'Send'}
                        </Button>
                        <Button
                            variant="secondary"
                            size="sm"
                            onClick={onClear}
                            icon={<i className="fa-solid fa-eraser"></i>}
                        >
                            Clear
                        </Button>
                    </div>

                    {/* Send result feedback */}
                    {sendResult && (
                        <div className={`p-3 rounded-xl text-sm ${sendResult.success
                            ? 'bg-emerald-50 dark:bg-emerald-900/20 text-emerald-700 dark:text-emerald-400 border border-emerald-200 dark:border-emerald-700'
                            : 'bg-red-50 dark:bg-red-900/20 text-red-700 dark:text-red-400 border border-red-200 dark:border-red-700'
                        }`}>
                            <i className={`fa-solid ${sendResult.success ? 'fa-check-circle' : 'fa-exclamation-circle'} mr-1.5`}></i>
                            {sendResult.message}
                        </div>
                    )}
                </div>
            </Card>

            {/* Preview Modal */}
            <Modal
                isOpen={showCompose && showPreview}
                onClose={() => setShowPreview(false)}
                title="Email Preview"
                size="lg"
                footer={
                    <div className="flex items-center gap-2">
                        <Button variant="secondary" size="sm" onClick={() => setShowPreview(false)}>
                            Edit
                        </Button>
                        <Button
                            variant="primary"
                            size="sm"
                            onClick={() => { setShowPreview(false); onSend(); }}
                            disabled={sending}
                            icon={<i className="fa-solid fa-paper-plane"></i>}
                        >
                            {sending ? 'Sending...' : 'Confirm & Send'}
                        </Button>
                    </div>
                }
            >
                <div className="space-y-3">
                    <div className="text-sm">
                        <span className="font-semibold text-slate-500">To:</span>{' '}
                        <span className="text-slate-700 dark:text-slate-300">
                            {compose.recipientType === 'individual' && compose.recipientEmail}
                            {compose.recipientType === 'role' && `All ${compose.recipientRole}s`}
                            {compose.recipientType === 'department' && `Department: ${compose.recipientDepartment}`}
                        </span>
                    </div>
                    <div className="text-sm">
                        <span className="font-semibold text-slate-500">Subject:</span>{' '}
                        <span className="text-slate-700 dark:text-slate-300">{compose.subject}</span>
                    </div>
                    <hr className="border-slate-200 dark:border-slate-700" />
                    <div className="bg-white dark:bg-slate-800 border border-slate-200 dark:border-slate-700 rounded-xl p-4 text-sm text-slate-600 dark:text-slate-400">
                        {compose.body.split('\n').map((line, i) => (
                            <p key={i}>{line || '\u00A0'}</p>
                        ))}
                    </div>
                </div>
            </Modal>
        </>
    );
};
