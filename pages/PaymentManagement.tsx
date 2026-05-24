import React, { useState } from 'react';
import { useAuth } from '../context/AuthContext';
import { UserRole } from '../types';
import type { Student, StudentBill, StudentBillItem, PaymentRecord } from '../types';
import { Navigate } from 'react-router-dom';
import {
    searchStudents,
    getStudentBill,
    getStudentBillItems,
    recordManualPayment,
    fetchStudentPayments,
} from '../services/dataService';
import { useToast } from '../components/Toast';
import { PageHeader, Badge, Button, Card, DataTable, EmptyState } from '../components/ui';
import { useActiveSession } from '../hooks/useActiveSession';

type StudentResult = Pick<Student, 'id' | 'name' | 'email'> & { studentId?: string };
const studentDjangoPk = (student: StudentResult): number | undefined => {
    const value = Number((student as Student & { djangoPk?: number }).djangoPk ?? student.id);
    return Number.isFinite(value) && value > 0 ? value : undefined;
};

type PaymentChannel = 'CASH' | 'BANK_TRANSFER' | 'MOBILE_MONEY' | 'PAYSTACK';

const CHANNEL_LABELS: Record<PaymentChannel, string> = {
    CASH: 'Cash',
    BANK_TRANSFER: 'Bank Transfer',
    MOBILE_MONEY: 'Mobile Money',
    PAYSTACK: 'Paystack (Manual)',
};

const BILL_STATUS_COLORS: Record<string, string> = {
    PAID: 'bg-emerald-100 text-emerald-700 dark:bg-emerald-900/30 dark:text-emerald-400',
    PARTIAL: 'bg-amber-100 text-amber-700 dark:bg-amber-900/30 dark:text-amber-400',
    UNPAID: 'bg-red-100 text-red-700 dark:bg-red-900/30 dark:text-red-400',
};

const money = (value: unknown): number => {
    const n = Number(value ?? 0);
    return Number.isFinite(n) ? n : 0;
};

function formatTimestamp(ts: any): string {
    if (!ts) return '—';
    try {
        const d = ts.toDate ? ts.toDate() : new Date(ts);
        return d.toLocaleDateString('en-GB', { day: 'numeric', month: 'short', year: 'numeric' });
    } catch { return '—'; }
}

const PaymentManagement: React.FC = () => {
    const { user, isLoading: authLoading } = useAuth();
    const { showToast } = useToast();
    const { activeConfig, loading: activeSessionLoading } = useActiveSession();

    const [searchQuery, setSearchQuery] = useState('');
    const [searchResults, setSearchResults] = useState<StudentResult[]>([]);
    const [searching, setSearching] = useState(false);

    const [selectedStudent, setSelectedStudent] = useState<StudentResult | null>(null);
    const [semesterId, setSemesterId] = useState('');
    const [bill, setBill] = useState<StudentBill | null>(null);
    const [billItems, setBillItems] = useState<StudentBillItem[]>([]);
    const [payments, setPayments] = useState<PaymentRecord[]>([]);
    const [loadingBill, setLoadingBill] = useState(false);

    // Record payment form
    const [showPayModal, setShowPayModal] = useState(false);
    const [payAmount, setPayAmount] = useState('');
    const [payChannel, setPayChannel] = useState<PaymentChannel>('CASH');
    const [payReference, setPayReference] = useState('');
    const [payDescription, setPayDescription] = useState('');
    const [recording, setRecording] = useState(false);
    const outstandingBalance = bill ? money(bill.outstandingAmount) : 0;
    const enteredPaymentAmount = parseFloat(payAmount);
    const paymentAmountValid = Number.isFinite(enteredPaymentAmount) && enteredPaymentAmount > 0;
    const canRecordPayment = Boolean(
        bill &&
        outstandingBalance > 0 &&
        paymentAmountValid &&
        enteredPaymentAmount <= outstandingBalance &&
        !recording,
    );

    if (authLoading || activeSessionLoading) {
        return (
            <div className="flex min-h-[320px] items-center justify-center text-sm text-slate-500 dark:text-slate-400">
                Loading payment records...
            </div>
        );
    }

    if (user?.role !== UserRole.ADMIN && user?.role !== UserRole.HOD) {
        return <Navigate to="/" replace />;
    }

    const handleSearch = async (e: React.FormEvent) => {
        e.preventDefault();
        if (!searchQuery.trim()) return;
        setSearching(true);
        try {
            const results = await searchStudents(searchQuery.trim());
            setSearchResults(results.slice(0, 10) as StudentResult[]);
        } catch {
            showToast('Search failed.', 'error');
        } finally {
            setSearching(false);
        }
    };

    const selectStudent = async (student: StudentResult) => {
        setSelectedStudent(student);
        setSearchResults([]);
        setSearchQuery('');
        setLoadingBill(true);
        setBill(null);
        setBillItems([]);
        setPayments([]);
        try {
            if (!activeConfig) {
                showToast('No active academic period is available.', 'error');
                return;
            }
            const sid = activeConfig.academicYear.replace(/\//g, '_') + '_' + activeConfig.semester;
            setSemesterId(sid);
            const [billData, paymentData] = await Promise.all([
                getStudentBill(student.id, sid),
                fetchStudentPayments(studentDjangoPk(student)),
            ]);
            setBill(billData);
            setPayments(paymentData);
            if (billData) {
                const items = await getStudentBillItems(billData.id);
                setBillItems(items);
            }
        } catch {
            showToast('Failed to load student financial data.', 'error');
        } finally {
            setLoadingBill(false);
        }
    };

    const handleRecordPayment = async (e: React.FormEvent) => {
        e.preventDefault();
        if (!selectedStudent || !semesterId) return;
        const amount = parseFloat(payAmount);
        if (isNaN(amount) || amount <= 0) return;
        if (!bill) {
            showToast('No bill found for the selected student and semester.', 'error');
            return;
        }
        if (outstandingBalance <= 0) {
            showToast('This bill is already fully paid.', 'error');
            return;
        }
        if (amount > outstandingBalance) {
            showToast(`Payment cannot exceed the outstanding balance of GH₵${outstandingBalance.toFixed(2)}.`, 'error');
            return;
        }
        setRecording(true);
        try {
            await recordManualPayment({
                studentId: String(studentDjangoPk(selectedStudent) ?? selectedStudent.id),
                studentEmail: selectedStudent.email,
                studentName: selectedStudent.name,
                studentBillId: bill?.id,
                amount,
                semesterId,
                channel: payChannel,
                reference: payReference.trim() || undefined,
                description: payDescription.trim() || undefined,
                recordedBy: user!.id,
            });
            showToast(`Payment of GH₵${amount.toFixed(2)} recorded successfully.`);
            setShowPayModal(false);
            setPayAmount(''); setPayReference(''); setPayDescription('');
            // Reload bill data
            const [updatedBill, updatedPayments] = await Promise.all([
                getStudentBill(selectedStudent.id, semesterId),
                fetchStudentPayments(studentDjangoPk(selectedStudent)),
            ]);
            setBill(updatedBill);
            setPayments(updatedPayments);
            if (updatedBill) {
                const items = await getStudentBillItems(updatedBill.id);
                setBillItems(items);
            }
        } catch (error) {
            showToast(error instanceof Error ? error.message : 'Failed to record payment.', 'error');
        } finally {
            setRecording(false);
        }
    };

    return (
        <div className="space-y-5 pb-20">
            {/* Header */}
            <PageHeader
                title="Payment Management"
                subtitle="Search for a student to view their bill and record payments."
                icon="fa-solid fa-credit-card"
            />

            {/* Student Search */}
            <Card variant="panel">
                <form onSubmit={handleSearch} className="flex gap-3">
                    <input
                        type="text"
                        value={searchQuery}
                        onChange={e => setSearchQuery(e.target.value)}
                        placeholder="Search by name, student ID, or email…"
                        className="flex-1 px-4 py-2.5 rounded-xl border border-[#bec9c5] dark:border-slate-700 bg-[#f1f8f7] dark:bg-slate-900 text-slate-900 dark:text-white focus:outline-none focus:ring-2 focus:ring-brand-600/20 text-sm"
                    />
                    <Button type="submit" loading={searching} icon="fa-solid fa-search">
                        Search
                    </Button>
                </form>
                {searchResults.length > 0 && (
                    <div className="mt-2 border border-[#bec9c5] dark:border-slate-700 rounded-2xl overflow-hidden shadow-soft-lg">
                        {searchResults.map(s => (
                            <button
                                key={s.id}
                                onClick={() => selectStudent(s)}
                                className="w-full text-left px-5 py-3.5 hover:bg-brand-50 dark:hover:bg-slate-700 transition flex items-center justify-between border-b border-[#bec9c5]/60 dark:border-slate-700 last:border-0"
                            >
                                <div>
                                    <p className="font-medium text-slate-900 dark:text-white text-sm">{s.name}</p>
                                    <p className="text-xs text-slate-500">{(s as Student).studentId || s.id} · {s.email}</p>
                                </div>
                                <i className="fa-solid fa-chevron-right text-slate-400 text-xs"></i>
                            </button>
                        ))}
                    </div>
                )}
            </Card>

            {/* Student Financial Summary */}
            {selectedStudent && (
                <>
                    {loadingBill ? (
                        <Card variant="panel" className="p-10 text-center text-slate-400 text-sm">
                            <i className="fa-solid fa-circle-notch fa-spin text-2xl mb-3 block"></i>Loading financial data…
                        </Card>
                    ) : (
                        <>
                            {/* Summary Cards */}
                            <div className="grid grid-cols-1 md:grid-cols-3 gap-4">
                                <Card variant="panel">
                                    <p className="text-xs font-bold uppercase text-slate-400 mb-1">Total Billed</p>
                                    <p className="text-2xl font-black text-slate-900 dark:text-white">
                                        GH₵{bill ? money(bill.totalAmount).toFixed(2) : '—'}
                                    </p>
                                    {bill && (
                                        <Badge variant={bill.status === 'PAID' ? 'success' : bill.status === 'PARTIAL' ? 'warning' : 'danger'} className="mt-2">
                                            {bill.status}
                                        </Badge>
                                    )}
                                    {!bill && <p className="text-xs text-slate-400 mt-1">No bill generated for current semester.</p>}
                                </Card>
                                <Card variant="subtle" className="bg-emerald-50 dark:bg-emerald-900/20 border-emerald-100 dark:border-emerald-900/30">
                                    <p className="text-xs font-bold uppercase text-emerald-600 mb-1">Total Paid</p>
                                    <p className="text-2xl font-black text-emerald-700 dark:text-emerald-400">
                                        GH₵{bill ? money(bill.paidAmount).toFixed(2) : '0.00'}
                                    </p>
                                    <p className="text-xs text-emerald-600/70 mt-1">{payments.length} payment(s)</p>
                                </Card>
                                <Card variant="danger" className="bg-red-50 dark:bg-red-900/20 border-red-100 dark:border-red-900/30">
                                    <p className="text-xs font-bold uppercase text-red-600 mb-1">Outstanding</p>
                                    <p className="text-2xl font-black text-red-700 dark:text-red-400">
                                        GH₵{bill ? money(bill.outstandingAmount).toFixed(2) : '—'}
                                    </p>
                                </Card>
                            </div>

                            {/* Bill Line Items & Record Payment */}
                            <div className="grid grid-cols-1 lg:grid-cols-2 gap-6">
                                {/* Bill Line Items */}
                                <Card
                                    padding="none"
                                    variant="panel"
                                    header={
                                        <div className="flex items-center justify-between">
                                            <h3 className="font-bold text-slate-900 dark:text-white">
                                                Bill: <span className="font-mono text-sm text-brand-600">{semesterId}</span>
                                            </h3>
                                            <span className="text-sm font-medium text-slate-500">{selectedStudent.name}</span>
                                        </div>
                                    }
                                >
                                    {billItems.length === 0 ? (
                                        <EmptyState
                                            icon="fa-solid fa-file-invoice-dollar"
                                            title={bill ? 'No line items found' : 'No bill generated'}
                                            description={bill ? 'No line items found.' : 'No bill generated for this semester.'}
                                        />
                                    ) : (
                                        <div className="divide-y divide-slate-100 dark:divide-slate-700">
                                            {billItems.map(item => (
                                                <div key={item.id} className="px-5 py-3 flex justify-between items-center">
                                                    <span className="text-sm text-slate-700 dark:text-slate-300">{item.feeName}</span>
                                                    <span className="text-sm font-bold text-slate-900 dark:text-white">GH₵{money(item.amount).toFixed(2)}</span>
                                                </div>
                                            ))}
                                            {bill && (
                                                <div className="px-5 py-3 flex justify-between items-center bg-[#f1f8f7] dark:bg-slate-900/50 font-bold">
                                                    <span className="text-slate-900 dark:text-white">Total</span>
                                                    <span className="text-brand-600">GH₵{money(bill.totalAmount).toFixed(2)}</span>
                                                </div>
                                            )}
                                        </div>
                                    )}
                                </Card>

                                {/* Record Payment Panel */}
                                <Card variant="panel">
                                    <h3 className="font-bold text-slate-900 dark:text-white mb-4">Record Payment</h3>
                                    <form onSubmit={handleRecordPayment} className="space-y-4">
                                        <div>
                                            <label className="block text-sm font-medium text-slate-700 dark:text-slate-300 mb-1">Amount (GH₵)</label>
                                            <input
                                                type="number"
                                                value={payAmount}
                                                onChange={e => setPayAmount(e.target.value)}
                                                placeholder={bill && money(bill.outstandingAmount) > 0 ? money(bill.outstandingAmount).toFixed(2) : '0.00'}
                                                min="0.01"
                                                max={bill ? outstandingBalance.toFixed(2) : undefined}
                                                step="0.01"
                                                required
                                                disabled={!bill || outstandingBalance <= 0 || recording}
                                                className="w-full px-4 py-2.5 rounded-xl border border-[#bec9c5] dark:border-slate-700 bg-[#f1f8f7] dark:bg-slate-800 text-slate-900 dark:text-white focus:outline-none focus:ring-2 focus:ring-brand-600/20"
                                            />
                                            {bill && outstandingBalance <= 0 && (
                                                <p className="mt-1 text-xs text-emerald-600">This bill is fully paid.</p>
                                            )}
                                            {bill && outstandingBalance > 0 && paymentAmountValid && enteredPaymentAmount > outstandingBalance && (
                                                <p className="mt-1 text-xs text-red-600">
                                                    Amount cannot exceed GH₵{outstandingBalance.toFixed(2)}.
                                                </p>
                                            )}
                                            {bill && money(bill.outstandingAmount) > 0 && (
                                                <button
                                                    type="button"
                                                    onClick={() => setPayAmount(money(bill.outstandingAmount).toFixed(2))}
                                                    className="mt-1 text-xs text-brand-600 hover:underline"
                                                >
                                                    Fill outstanding balance (GH₵{money(bill.outstandingAmount).toFixed(2)})
                                                </button>
                                            )}
                                        </div>
                                        <div>
                                            <label className="block text-sm font-medium text-slate-700 dark:text-slate-300 mb-1">Payment Channel</label>
                                            <select
                                                value={payChannel}
                                                onChange={e => setPayChannel(e.target.value as PaymentChannel)}
                                                className="w-full px-4 py-2.5 rounded-xl border border-[#bec9c5] dark:border-slate-700 bg-[#f1f8f7] dark:bg-slate-800 text-slate-900 dark:text-white focus:outline-none focus:ring-2 focus:ring-brand-600/20"
                                            >
                                                {(Object.keys(CHANNEL_LABELS) as PaymentChannel[]).map(c => (
                                                    <option key={c} value={c}>{CHANNEL_LABELS[c]}</option>
                                                ))}
                                            </select>
                                        </div>
                                        <div>
                                            <label className="block text-sm font-medium text-slate-700 dark:text-slate-300 mb-1">Reference <span className="text-slate-400">(optional)</span></label>
                                            <input
                                                type="text"
                                                value={payReference}
                                                onChange={e => setPayReference(e.target.value)}
                                                placeholder="Receipt / transaction number"
                                                className="w-full px-4 py-2.5 rounded-xl border border-[#bec9c5] dark:border-slate-700 bg-[#f1f8f7] dark:bg-slate-800 text-slate-900 dark:text-white focus:outline-none focus:ring-2 focus:ring-brand-600/20 font-mono text-sm"
                                            />
                                        </div>
                                        <div>
                                            <label className="block text-sm font-medium text-slate-700 dark:text-slate-300 mb-1">Notes <span className="text-slate-400">(optional)</span></label>
                                            <input
                                                type="text"
                                                value={payDescription}
                                                onChange={e => setPayDescription(e.target.value)}
                                                placeholder="e.g. Partial payment for Semester 1"
                                                className="w-full px-4 py-2.5 rounded-xl border border-[#bec9c5] dark:border-slate-700 bg-[#f1f8f7] dark:bg-slate-800 text-slate-900 dark:text-white focus:outline-none focus:ring-2 focus:ring-brand-600/20"
                                            />
                                        </div>
                                        <Button
                                            type="submit"
                                            fullWidth
                                            size="lg"
                                            loading={recording}
                                            disabled={!canRecordPayment}
                                            icon="fa-solid fa-money-bill-wave"
                                        >
                                            {recording ? 'Recording…' : 'Record Payment'}
                                        </Button>
                                    </form>
                                </Card>
                            </div>

                            {/* Payment History */}
                            <Card
                                padding="none"
                                variant="panel"
                                header={<h3 className="font-bold text-slate-900 dark:text-white">Payment History</h3>}
                            >
                                <DataTable
                                    columns={[
                                        { key: 'timestamp', header: 'Date', render: (p: PaymentRecord) => <span className="text-slate-500 whitespace-nowrap">{formatTimestamp(p.timestamp)}</span> },
                                        { key: 'channel', header: 'Channel', render: (p: PaymentRecord) => <Badge variant="neutral" size="sm">{p.channel ? CHANNEL_LABELS[p.channel as PaymentChannel] : 'Paystack'}</Badge> },
                                        { key: 'description', header: 'Description' },
                                        { key: 'reference', header: 'Reference', className: 'text-slate-400 font-mono text-xs' },
                                        { key: 'amount', header: 'Amount', headerClassName: 'text-right', className: 'text-right font-bold text-slate-900 dark:text-white', render: (p: PaymentRecord) => `GH₵${money(p.amount).toFixed(2)}` },
                                    ]}
                                    data={payments}
                                    rowKey={(p: PaymentRecord) => p.id}
                                    emptyIcon="fa-regular fa-receipt"
                                    emptyTitle="No payments on record"
                                    emptyDescription="No payments have been recorded for this student."
                                    pageSize={20}
                                />
                            </Card>
                        </>
                    )}
                </>
            )}
        </div>
    );
};

export default PaymentManagement;
