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
    fetchAcademicConfig,
} from '../services/firebaseService';
import { useToast } from '../components/Toast';

type StudentResult = Pick<Student, 'id' | 'name' | 'email'> & { studentId?: string };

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

function formatTimestamp(ts: any): string {
    if (!ts) return '—';
    try {
        const d = ts.toDate ? ts.toDate() : new Date(ts);
        return d.toLocaleDateString('en-GB', { day: 'numeric', month: 'short', year: 'numeric' });
    } catch { return '—'; }
}

const PaymentManagement: React.FC = () => {
    const { user } = useAuth();
    const { showToast } = useToast();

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

    if (user?.role !== UserRole.ADMIN && user?.role !== UserRole.REGISTRAR) {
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
            const cfg = await fetchAcademicConfig();
            const sid = cfg.academicYear.replace(/\//g, '_') + '_' + cfg.semester;
            setSemesterId(sid);
            const [billData, paymentData] = await Promise.all([
                getStudentBill(student.id, sid),
                fetchStudentPayments(student.id),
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
        setRecording(true);
        try {
            await recordManualPayment({
                studentId: selectedStudent.id,
                studentEmail: selectedStudent.email,
                studentName: selectedStudent.name,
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
                fetchStudentPayments(selectedStudent.id),
            ]);
            setBill(updatedBill);
            setPayments(updatedPayments);
            if (updatedBill) {
                const items = await getStudentBillItems(updatedBill.id);
                setBillItems(items);
            }
        } catch {
            showToast('Failed to record payment.', 'error');
        } finally {
            setRecording(false);
        }
    };

    return (
        <div className="space-y-6 pb-20">
            {/* Header */}
            <div>
                <h1 className="text-2xl font-bold text-slate-900 dark:text-white">Payment Management</h1>
                <p className="text-slate-500 text-sm">Search for a student to view their bill and record payments.</p>
            </div>

            {/* Student Search */}
            <div className="bg-white dark:bg-slate-800 rounded-xl border border-slate-200 dark:border-slate-700 shadow-sm p-6">
                <form onSubmit={handleSearch} className="flex gap-3">
                    <input
                        type="text"
                        value={searchQuery}
                        onChange={e => setSearchQuery(e.target.value)}
                        placeholder="Search by name, student ID, or email…"
                        className="flex-1 px-4 py-2.5 rounded-lg border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-900 text-slate-900 dark:text-white focus:outline-none focus:ring-2 focus:ring-brand-500 text-sm"
                    />
                    <button
                        type="submit"
                        disabled={searching}
                        className="px-5 py-2.5 bg-brand-600 text-white rounded-lg hover:bg-brand-700 transition font-medium text-sm flex items-center gap-2 disabled:opacity-60"
                    >
                        {searching ? <i className="fa-solid fa-circle-notch fa-spin"></i> : <i className="fa-solid fa-search"></i>}
                        Search
                    </button>
                </form>
                {searchResults.length > 0 && (
                    <div className="mt-2 border border-slate-200 dark:border-slate-700 rounded-xl overflow-hidden shadow-lg">
                        {searchResults.map(s => (
                            <button
                                key={s.id}
                                onClick={() => selectStudent(s)}
                                className="w-full text-left px-5 py-3.5 hover:bg-brand-50 dark:hover:bg-slate-700 transition flex items-center justify-between border-b border-slate-100 dark:border-slate-700 last:border-0"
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
            </div>

            {/* Student Financial Summary */}
            {selectedStudent && (
                <>
                    {loadingBill ? (
                        <div className="bg-white dark:bg-slate-800 rounded-xl border border-slate-200 dark:border-slate-700 p-10 text-center text-slate-400 text-sm shadow-sm">
                            <i className="fa-solid fa-circle-notch fa-spin text-2xl mb-3 block"></i>Loading financial data…
                        </div>
                    ) : (
                        <>
                            {/* Summary Cards */}
                            <div className="grid grid-cols-1 md:grid-cols-3 gap-4">
                                <div className="bg-white dark:bg-slate-800 rounded-xl border border-slate-200 dark:border-slate-700 p-5 shadow-sm">
                                    <p className="text-xs font-bold uppercase text-slate-400 mb-1">Total Billed</p>
                                    <p className="text-2xl font-black text-slate-900 dark:text-white">
                                        GH₵{bill ? bill.totalAmount.toFixed(2) : '—'}
                                    </p>
                                    {bill && (
                                        <span className={`mt-2 inline-block px-2.5 py-0.5 rounded-full text-xs font-bold ${BILL_STATUS_COLORS[bill.status]}`}>
                                            {bill.status}
                                        </span>
                                    )}
                                    {!bill && <p className="text-xs text-slate-400 mt-1">No bill generated for current semester.</p>}
                                </div>
                                <div className="bg-emerald-50 dark:bg-emerald-900/20 rounded-xl border border-emerald-100 dark:border-emerald-900/30 p-5 shadow-sm">
                                    <p className="text-xs font-bold uppercase text-emerald-600 mb-1">Total Paid</p>
                                    <p className="text-2xl font-black text-emerald-700 dark:text-emerald-400">
                                        GH₵{bill ? bill.paidAmount.toFixed(2) : '0.00'}
                                    </p>
                                    <p className="text-xs text-emerald-600/70 mt-1">{payments.length} payment(s)</p>
                                </div>
                                <div className="bg-red-50 dark:bg-red-900/20 rounded-xl border border-red-100 dark:border-red-900/30 p-5 shadow-sm">
                                    <p className="text-xs font-bold uppercase text-red-600 mb-1">Outstanding</p>
                                    <p className="text-2xl font-black text-red-700 dark:text-red-400">
                                        GH₵{bill ? bill.outstandingAmount.toFixed(2) : '—'}
                                    </p>
                                </div>
                            </div>

                            {/* Bill Line Items & Record Payment */}
                            <div className="grid grid-cols-1 lg:grid-cols-2 gap-6">
                                {/* Bill Line Items */}
                                <div className="bg-white dark:bg-slate-800 rounded-xl border border-slate-200 dark:border-slate-700 shadow-sm overflow-hidden">
                                    <div className="p-5 border-b border-slate-100 dark:border-slate-700 flex items-center justify-between">
                                        <h3 className="font-bold text-slate-900 dark:text-white">
                                            Bill: <span className="font-mono text-sm text-brand-600">{semesterId}</span>
                                        </h3>
                                        <span className="text-sm font-medium text-slate-500">{selectedStudent.name}</span>
                                    </div>
                                    {billItems.length === 0 ? (
                                        <div className="p-6 text-center text-slate-400 text-sm">
                                            <i className="fa-solid fa-file-invoice-dollar text-2xl mb-2 block opacity-30"></i>
                                            {bill ? 'No line items found.' : 'No bill generated for this semester.'}
                                        </div>
                                    ) : (
                                        <div className="divide-y divide-slate-100 dark:divide-slate-700">
                                            {billItems.map(item => (
                                                <div key={item.id} className="px-5 py-3 flex justify-between items-center">
                                                    <span className="text-sm text-slate-700 dark:text-slate-300">{item.feeName}</span>
                                                    <span className="text-sm font-bold text-slate-900 dark:text-white">GH₵{item.amount.toFixed(2)}</span>
                                                </div>
                                            ))}
                                            {bill && (
                                                <div className="px-5 py-3 flex justify-between items-center bg-slate-50 dark:bg-slate-900/50 font-bold">
                                                    <span className="text-slate-900 dark:text-white">Total</span>
                                                    <span className="text-brand-600">GH₵{bill.totalAmount.toFixed(2)}</span>
                                                </div>
                                            )}
                                        </div>
                                    )}
                                </div>

                                {/* Record Payment Panel */}
                                <div className="bg-white dark:bg-slate-800 rounded-xl border border-slate-200 dark:border-slate-700 shadow-sm p-5">
                                    <h3 className="font-bold text-slate-900 dark:text-white mb-4">Record Payment</h3>
                                    <form onSubmit={handleRecordPayment} className="space-y-4">
                                        <div>
                                            <label className="block text-sm font-medium text-slate-700 dark:text-slate-300 mb-1">Amount (GH₵)</label>
                                            <input
                                                type="number"
                                                value={payAmount}
                                                onChange={e => setPayAmount(e.target.value)}
                                                placeholder={bill && bill.outstandingAmount > 0 ? bill.outstandingAmount.toFixed(2) : '0.00'}
                                                min="0.01"
                                                step="0.01"
                                                required
                                                className="w-full px-4 py-2.5 rounded-lg border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-800 text-slate-900 dark:text-white focus:outline-none focus:ring-2 focus:ring-brand-500"
                                            />
                                            {bill && bill.outstandingAmount > 0 && (
                                                <button
                                                    type="button"
                                                    onClick={() => setPayAmount(bill.outstandingAmount.toFixed(2))}
                                                    className="mt-1 text-xs text-brand-600 hover:underline"
                                                >
                                                    Fill outstanding balance (GH₵{bill.outstandingAmount.toFixed(2)})
                                                </button>
                                            )}
                                        </div>
                                        <div>
                                            <label className="block text-sm font-medium text-slate-700 dark:text-slate-300 mb-1">Payment Channel</label>
                                            <select
                                                value={payChannel}
                                                onChange={e => setPayChannel(e.target.value as PaymentChannel)}
                                                className="w-full px-4 py-2.5 rounded-lg border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-800 text-slate-900 dark:text-white focus:outline-none focus:ring-2 focus:ring-brand-500"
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
                                                className="w-full px-4 py-2.5 rounded-lg border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-800 text-slate-900 dark:text-white focus:outline-none focus:ring-2 focus:ring-brand-500 font-mono text-sm"
                                            />
                                        </div>
                                        <div>
                                            <label className="block text-sm font-medium text-slate-700 dark:text-slate-300 mb-1">Notes <span className="text-slate-400">(optional)</span></label>
                                            <input
                                                type="text"
                                                value={payDescription}
                                                onChange={e => setPayDescription(e.target.value)}
                                                placeholder="e.g. Partial payment for Semester 1"
                                                className="w-full px-4 py-2.5 rounded-lg border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-800 text-slate-900 dark:text-white focus:outline-none focus:ring-2 focus:ring-brand-500"
                                            />
                                        </div>
                                        <button
                                            type="submit"
                                            disabled={recording || !payAmount}
                                            className="w-full py-3 bg-brand-600 text-white rounded-xl font-bold hover:bg-brand-700 transition disabled:opacity-60 disabled:cursor-not-allowed flex items-center justify-center gap-2"
                                        >
                                            {recording
                                                ? <><i className="fa-solid fa-circle-notch fa-spin"></i> Recording…</>
                                                : <><i className="fa-solid fa-money-bill-wave"></i> Record Payment</>}
                                        </button>
                                    </form>
                                </div>
                            </div>

                            {/* Payment History */}
                            <div className="bg-white dark:bg-slate-800 rounded-xl border border-slate-200 dark:border-slate-700 shadow-sm overflow-hidden">
                                <div className="p-5 border-b border-slate-100 dark:border-slate-700">
                                    <h3 className="font-bold text-slate-900 dark:text-white">Payment History</h3>
                                </div>
                                {payments.length === 0 ? (
                                    <div className="p-8 text-center text-slate-400 text-sm">
                                        <i className="fa-regular fa-receipt text-3xl mb-3 block opacity-30"></i>
                                        No payments on record.
                                    </div>
                                ) : (
                                    <div className="overflow-x-auto">
                                        <table className="w-full text-sm text-left">
                                            <thead className="bg-slate-50 dark:bg-slate-900/50 text-slate-500 font-medium">
                                                <tr>
                                                    <th className="px-5 py-3">Date</th>
                                                    <th className="px-5 py-3">Channel</th>
                                                    <th className="px-5 py-3">Description</th>
                                                    <th className="px-5 py-3">Reference</th>
                                                    <th className="px-5 py-3 text-right">Amount</th>
                                                </tr>
                                            </thead>
                                            <tbody className="divide-y divide-slate-100 dark:divide-slate-700">
                                                {payments.map(p => (
                                                    <tr key={p.id} className="hover:bg-slate-50 dark:hover:bg-slate-800/50">
                                                        <td className="px-5 py-3 text-slate-500 whitespace-nowrap">{formatTimestamp(p.timestamp)}</td>
                                                        <td className="px-5 py-3">
                                                            <span className="px-2 py-0.5 rounded text-[10px] font-bold bg-slate-100 dark:bg-slate-700 text-slate-600 dark:text-slate-400">
                                                                {p.channel ? CHANNEL_LABELS[p.channel as PaymentChannel] : 'Paystack'}
                                                            </span>
                                                        </td>
                                                        <td className="px-5 py-3 text-slate-700 dark:text-slate-300">{p.description}</td>
                                                        <td className="px-5 py-3 text-slate-400 font-mono text-xs">{p.reference}</td>
                                                        <td className="px-5 py-3 text-right font-bold text-slate-900 dark:text-white">GH₵{p.amount.toFixed(2)}</td>
                                                    </tr>
                                                ))}
                                            </tbody>
                                        </table>
                                    </div>
                                )}
                            </div>
                        </>
                    )}
                </>
            )}
        </div>
    );
};

export default PaymentManagement;
