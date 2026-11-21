import { useInstitution } from '../services/api/institutionService';
import { renderInstitutionPDF } from '../services/pdfService';
import React, { useState, useEffect, useCallback } from 'react';
import PaystackPop from '@paystack/inline-js';
import { useAuth } from '../context/AuthContext';
import { PageHeader, Card, Button, Badge, DataTable, Modal, EmptyState } from '../components/ui';
import {
    recordPayment,
    fetchStudentPayments,
    fetchAcademicConfig,
    getStudentBill,
    getStudentBillItems,
    checkHoldsForAction,
    getActiveHolds,
    fetchSessionConfig,
    updateBillPayment,
} from '../services/dataService';
import { PaymentRecord, StudentBill, StudentBillItem, UserRole, SessionConfig, Student } from '../types';

const PAYSTACK_KEY = import.meta.env.VITE_PAYSTACK_PUBLIC_KEY as string;
const paystackMisconfigured = !PAYSTACK_KEY || PAYSTACK_KEY === 'your_key_here';

const money = (value: unknown): number => {
    const n = Number(value ?? 0);
    return Number.isFinite(n) ? n : 0;
};

const holdStudentId = (user: Student | null | undefined): string =>
    user?.studentId || user?.id || '';

/** Format a Firestore Timestamp or ISO string into a readable date. */
function formatTimestamp(ts: any): string {
    if (!ts) return '—';
    try {
        const date = ts.toDate ? ts.toDate() : new Date(ts);
        return date.toLocaleDateString('en-GB', { day: 'numeric', month: 'short', year: 'numeric' });
    } catch {
        return '—';
    }
}

const Payments: React.FC = () => {
  const branding = useInstitution();
    const { user } = useAuth();
    const [transactions, setTransactions] = useState<PaymentRecord[]>([]);
    const [loadingTx, setLoadingTx] = useState(true);
    const [fetchError, setFetchError] = useState<string | null>(null);

    const [showPayModal, setShowPayModal] = useState(false);
    const [amount, setAmount] = useState<string>('');
    const [processing, setProcessing] = useState(false);
    const [payError, setPayError] = useState<string | null>(null);

    const [academicYear, setAcademicYear] = useState('');
    const [semesterId, setSemesterId] = useState('');
    const [feeDeadline, setFeeDeadline] = useState('');

    // Bill data loaded from Firestore
    const [bill, setBill] = useState<StudentBill | null>(null);
    const [billItems, setBillItems] = useState<StudentBillItem[]>([]);
    const [loadingBill, setLoadingBill] = useState(true);

    // Hold warning
    const [financeHoldActive, setFinanceHoldActive] = useState(false);

    const deriveSemesterId = (year: string, sem: string) =>
        year.replace(/\//g, '_') + '_' + sem;

    useEffect(() => {
        const loadConfig = async () => {
            try {
                const config = await fetchAcademicConfig();
                setAcademicYear(config.academicYear);
                const sid = deriveSemesterId(config.academicYear, config.semester);
                setSemesterId(sid);
                const session = await fetchSessionConfig(config.academicYear, config.semester) as unknown as SessionConfig;
                const deadline = session.feeDeadline || session.registrationCloseDate || '';
                if (deadline) setFeeDeadline(
                    new Date(deadline).toLocaleDateString('en-GB', { day: 'numeric', month: 'long', year: 'numeric' })
                );
            } catch { /* silently use empty defaults */ }
        };
        loadConfig();
    }, []);

    // Load bill from Firestore once we have user + semesterId
    const loadBill = useCallback(async () => {
        if (!user || !semesterId) return;
        setLoadingBill(true);
        try {
            const b = await getStudentBill(user.id, semesterId);
            setBill(b);
            if (b) {
                const items = await getStudentBillItems(b.id);
                setBillItems(items);
            } else {
                setBillItems([]);
            }
        } catch {
            // Silently degrade — fall back to no bill display
        } finally {
            setLoadingBill(false);
        }
    }, [user, semesterId]);

    useEffect(() => {
        if (semesterId) loadBill();
    }, [semesterId, loadBill]);

    // Check for active finance holds
    useEffect(() => {
        if (!user || !semesterId) return;
        const checkHolds = async () => {
            const studentId = holdStudentId(user as Student);
            await checkHoldsForAction(studentId, 'REGISTRATION');
            // For the payments page we specifically surface finance holds
            const holds = await getActiveHolds(studentId);
            setFinanceHoldActive(holds.some(h => h.type === 'FINANCE'));
        };
        checkHolds();
    }, [user, semesterId]);

    const loadTransactions = useCallback(async () => {
        if (!user) return;
        setLoadingTx(true);
        setFetchError(null);
        try {
            const data = await fetchStudentPayments(Number(user.id) || undefined);
            setTransactions(data);
        } catch (err) {
            console.error('Failed to load payments:', err);
            setFetchError('Could not load payment history. Please refresh the page.');
        } finally {
            setLoadingTx(false);
        }
    }, [user]);

    useEffect(() => {
        loadTransactions();
    }, [loadTransactions]);

    // Derive display values from bill (with graceful fallback)
    const totalBilled = bill?.totalAmount !== undefined && bill?.totalAmount !== null ? money(bill.totalAmount) : null;
    const totalPaid = bill?.paidAmount !== undefined && bill?.paidAmount !== null
        ? money(bill.paidAmount)
        : transactions.reduce((sum, tx) => sum + money(tx.amount), 0);
    const outstanding = bill?.outstandingAmount !== undefined && bill?.outstandingAmount !== null
        ? money(bill.outstandingAmount)
        : (totalBilled !== null ? Math.max(0, totalBilled - totalPaid) : null);
    const lastPayment = transactions[0] ?? null;

    // Fee structure display: bill items if available, else nothing (no hardcoded fallback)
    const feeStructure = billItems.length > 0 ? billItems : [];

    const handlePaystackPayment = (e: React.FormEvent) => {
        e.preventDefault();
        const payAmount = parseFloat(amount);
        if (!payAmount || payAmount <= 0) return;

        if (!user?.email) {
            setPayError('Your account has no email address. Please contact the registrar.');
            return;
        }
        if (!PAYSTACK_KEY || PAYSTACK_KEY === 'your_key_here') {
            setPayError('Payment gateway is not configured. Please contact the administrator.');
            return;
        }

        setProcessing(true);
        setPayError(null);

        const reference = `PAY-${Date.now()}-${Math.random().toString(36).slice(2, 8).toUpperCase()}`;
        const description = `Fee Payment – ${new Date().toLocaleDateString('en-GB', { month: 'long', year: 'numeric' })}`;
        const billId = bill?.id || `bill_${semesterId}_${user.id}`;

        const handler = new PaystackPop();
        handler.newTransaction({
            key: PAYSTACK_KEY,
            email: user.email,
            amount: Math.round(payAmount * 100), // convert GHS → pesewas
            currency: 'GHS',
            reference,
            metadata: { studentId: user.id, studentName: user.name },
            onSuccess: async (transaction: { reference: string }) => {
                try {
                    await recordPayment({
                        studentId: user.id,
                        studentEmail: user.email,
                        amount: payAmount,
                        reference: transaction.reference,
                        description,
                        currency: 'GHS',
                        status: 'PAID',
                        timestamp: null, // replaced by serverTimestamp() inside recordPayment
                        semesterId,
                        channel: 'PAYSTACK',
                        studentBillId: billId,
                    });
                    // Update the bill balance and auto-lift FINANCE hold if fully paid
                    if (semesterId) {
                        await updateBillPayment(user.id, semesterId, payAmount);
                    }
                    await Promise.all([loadTransactions(), loadBill()]);
                    setShowPayModal(false);
                    setAmount('');
                    // Refresh hold status
                    const holds = await getActiveHolds(holdStudentId(user as Student));
                    setFinanceHoldActive(holds.some(h => h.type === 'FINANCE'));
                } catch (err) {
                    console.error('Failed to record payment:', err);
                    setPayError(
                        'Payment was collected successfully, but saving the record failed. ' +
                        'Please contact support with your reference: ' + transaction.reference
                    );
                } finally {
                    setProcessing(false);
                }
            },
            onCancel: () => {
                setProcessing(false);
            },
        });
    };

    return (
        <div className="space-y-5 pb-20">
            {/* Header */}
            <PageHeader
                title="Payments"
                subtitle="Review fees, balances, and receipts."
                icon="fa-solid fa-wallet"
                actions={
                    paystackMisconfigured ? (
                        user?.role !== UserRole.ADMIN && (
                            <p className="text-sm text-slate-500 italic px-4 py-2.5 bg-brand-50 dark:bg-slate-700 rounded-2xl">
                                <i className="fa-solid fa-circle-pause mr-2"></i>
                                Payment processing is temporarily unavailable.
                            </p>
                        )
                    ) : (
                        <Button
                            variant="primary"
                            size="lg"
                            icon="fa-regular fa-credit-card"
                            onClick={() => { setShowPayModal(true); setPayError(null); }}
                            className="shadow-lg shadow-brand-500/30"
                        >
                            Make Payment
                        </Button>
                    )
                }
            />

            {/* Paystack misconfiguration warning — admin only */}
            {paystackMisconfigured && user?.role === UserRole.ADMIN && (
                <div className="bg-orange-50 dark:bg-orange-900/20 border border-orange-200 dark:border-orange-800 rounded-2xl p-4 flex items-start gap-3">
                    <i className="fa-solid fa-screwdriver-wrench text-orange-500 mt-0.5"></i>
                    <div>
                        <p className="font-bold text-orange-800 dark:text-orange-400 text-sm">Payment Gateway Not Configured</p>
                        <p className="text-xs text-orange-700 dark:text-orange-500 mt-0.5">
                            <code className="bg-orange-100 dark:bg-orange-800 px-1 rounded">VITE_PAYSTACK_PUBLIC_KEY</code> is missing or set to the placeholder value.
                            Set a real key (<code>pk_test_…</code> or <code>pk_live_…</code>) in <code>.env.local</code> and restart the dev server to enable payments.
                        </p>
                    </div>
                </div>
            )}

            {/* Finance Hold Banner */}
            {financeHoldActive && (
                <div className="bg-amber-50 dark:bg-amber-900/20 border border-amber-200 dark:border-amber-800 rounded-2xl p-4 flex items-start gap-3">
                    <i className="fa-solid fa-triangle-exclamation text-amber-500 mt-0.5"></i>
                    <div>
                        <p className="font-bold text-amber-800 dark:text-amber-400 text-sm">Finance Hold Active</p>
                        <p className="text-xs text-amber-700 dark:text-amber-500 mt-0.5">
                            You have an outstanding balance. Course registration and transcript requests are restricted until payment is made.
                        </p>
                    </div>
                </div>
            )}

            {/* Balance Cards */}
            <div className="grid grid-cols-1 gap-4 md:grid-cols-3">
                <div className="rounded-[24px] border border-[#bec9c5]/70 bg-white p-5 shadow-soft dark:border-slate-700 dark:bg-slate-800">
                    <p className="mb-1 text-sm font-medium text-slate-500 dark:text-slate-400">Outstanding Balance</p>
                    {loadingTx || loadingBill ? (
                        <div className="mt-1 h-9 w-32 animate-pulse rounded bg-slate-200 dark:bg-slate-700" />
                    ) : (
                        <h2 className="text-3xl font-bold text-brand-800 dark:text-teal-100">
                            {outstanding !== null ? `GH₵${outstanding.toFixed(2)}` : '—'}
                        </h2>
                    )}
                    <div className="mt-4 flex items-center text-xs text-slate-500 dark:text-slate-400">
                        <i className="fa-solid fa-circle-info mr-1"></i>
                        <span>{feeDeadline ? `Due by ${feeDeadline}` : 'Deadline TBA'}</span>
                    </div>
                </div>

                <Card variant="panel">
                    <p className="text-slate-500 dark:text-slate-400 text-sm font-medium mb-1">Total Billed</p>
                    {loadingBill ? (
                        <div className="h-9 w-32 bg-slate-200 dark:bg-slate-700 rounded animate-pulse mt-1" />
                    ) : (
                        <h2 className="text-3xl font-bold text-slate-900 dark:text-white">
                            {totalBilled !== null ? `GH₵${totalBilled.toFixed(2)}` : '—'}
                        </h2>
                    )}
                    <p className="text-xs text-slate-500 mt-2">{academicYear ? `Academic Year ${academicYear}` : ''}</p>
                    {!loadingBill && bill === null && (
                        <p className="text-xs text-amber-600 mt-1">No bill generated yet for this semester.</p>
                    )}
                </Card>

                <Card variant="panel">
                    <p className="text-slate-500 dark:text-slate-400 text-sm font-medium mb-1">Total Paid</p>
                    {loadingTx ? (
                        <div className="h-9 w-28 bg-slate-200 dark:bg-slate-700 rounded animate-pulse mt-1" />
                    ) : (
                        <h2 className="text-3xl font-bold text-emerald-600 dark:text-emerald-400">
                            GH₵{totalPaid.toFixed(2)}
                        </h2>
                    )}
                    <p className="text-xs text-slate-500 mt-2">
                        {lastPayment
                            ? `Last payment: ${formatTimestamp(lastPayment.timestamp)}`
                            : loadingTx ? '' : 'No payments yet'}
                    </p>
                </Card>
            </div>

            {/* Fee Breakdown + Transaction History */}
            <div className="grid grid-cols-1 gap-5 lg:grid-cols-3">
                {/* Fee Breakdown */}
                <Card variant="panel" className="h-fit">
                    <h3 className="text-lg font-bold text-slate-900 dark:text-white mb-4">Fee Structure</h3>
                    {loadingBill ? (
                        <div className="space-y-3">
                            {[1, 2, 3].map(i => (
                                <div key={i} className="h-8 bg-slate-100 dark:bg-slate-700 rounded animate-pulse" />
                            ))}
                        </div>
                    ) : feeStructure.length > 0 ? (
                        <div className="space-y-3">
                            {feeStructure.map((fee, idx) => (
                                <div key={idx} className="flex justify-between items-center py-2 border-b border-[#bec9c5]/50 dark:border-slate-700 last:border-0">
                                    <span className="text-slate-600 dark:text-slate-300">{fee.feeName}</span>
                                    <span className="font-medium text-slate-900 dark:text-white">GH₵{money(fee.amount).toFixed(2)}</span>
                                </div>
                            ))}
                            {totalBilled !== null && (
                                <div className="flex justify-between items-center pt-4 mt-2 border-t border-[#bec9c5]/70 dark:border-slate-700 font-bold">
                                    <span className="text-slate-900 dark:text-white">Total</span>
                                    <span className="text-brand-600">GH₵{totalBilled.toFixed(2)}</span>
                                </div>
                            )}
                        </div>
                    ) : (
                        <EmptyState
                            icon="fa-solid fa-file-invoice-dollar"
                            title={bill ? 'No fee items on record.' : 'No bill generated for this semester.'}
                            description={bill ? undefined : 'Contact the finance office.'}
                        />
                    )}
                </Card>

                {/* Transaction History */}
                <div className="lg:col-span-2">
                    {fetchError && (
                        <div className="mb-4 p-4 text-sm text-red-600 dark:text-red-400 bg-red-50 dark:bg-red-950/30 rounded-xl border border-red-200 dark:border-red-800">
                            <i className="fa-solid fa-triangle-exclamation mr-2"></i>{fetchError}
                        </div>
                    )}

                    <DataTable<PaymentRecord>
                        columns={[
                            {
                                key: 'timestamp',
                                header: 'Date',
                                sortable: true,
                                render: (tx) => (
                                    <span className="whitespace-nowrap">{formatTimestamp(tx.timestamp)}</span>
                                ),
                            },
                            {
                                key: 'description',
                                header: 'Description',
                                render: (tx) => (
                                    <span className="font-medium text-slate-900 dark:text-white">{tx.description}</span>
                                ),
                            },
                            {
                                key: 'reference',
                                header: 'Reference',
                                render: (tx) => (
                                    <span className="font-mono text-xs">{tx.reference}</span>
                                ),
                            },
                            {
                                key: 'amount',
                                header: 'Amount',
                                sortable: true,
                                render: (tx) => (
                                    <span className="font-medium text-slate-900 dark:text-white whitespace-nowrap">
                                        GH₵{money(tx.amount).toFixed(2)}
                                    </span>
                                ),
                            },
                            {
                                key: 'status',
                                header: 'Status',
                                render: (tx) => (
                                    <Badge variant="success">{tx.status}</Badge>
                                ),
                            },
                            {
                                key: 'actions',
                                header: '',
                                className: 'text-right',
                                headerClassName: 'text-right',
                                render: (tx) => (
                                    <Button
                                        variant="ghost"
                                        size="sm"
                                        icon="fa-solid fa-download"
                                        onClick={async (e) => {
                                            e.stopPropagation();
                                            const stu = user as Student;
                                            const [{ default: PaymentReceiptPDF }] = await Promise.all([
                                                import('../components/pdf/PaymentReceiptPDF'),
                                            ]);
                                            const blob = await renderInstitutionPDF(
                                                <PaymentReceiptPDF
                                                    schoolName={branding.displayName || branding.name}
                                                    studentName={user?.name || ''}
                                                    studentId={stu?.studentId || user?.id || ''}
                                                    programme={(stu as any)?.programme || stu?.program}
                                                    level={stu?.level ? `Level ${stu.level}00` : undefined}
                                                    transactionRef={tx.reference}
                                                    date={formatTimestamp(tx.timestamp)}
                                                    amount={money(tx.amount)}
                                                    description={tx.description}
                                                    method={tx.method}
                                                />
                                            );
                                            const url = URL.createObjectURL(blob);
                                            const a = document.createElement('a');
                                            a.href = url;
                                            a.download = `Receipt_${tx.reference}.pdf`;
                                            a.click();
                                            URL.revokeObjectURL(url);
                                        }}
                                    >
                                        Receipt
                                    </Button>
                                ),
                            },
                        ]}
                        data={transactions}
                        loading={loadingTx}
                        rowKey={(tx) => tx.id}
                        pageSize={10}
                        emptyIcon="fa-regular fa-receipt"
                        emptyTitle="No transactions found"
                        emptyDescription="Make your first payment above."
                    />
                </div>
            </div>

            {/* Payment Modal */}
            <Modal
                isOpen={showPayModal}
                onClose={() => !processing && setShowPayModal(false)}
                closeOnBackdrop={!processing}
                closeOnEscape={!processing}
                size="md"
            >
                <div className="bg-[#f1f8f7] dark:bg-slate-800 -mx-6 -mt-4 mb-6 p-6 text-center border-b border-[#bec9c5]/70 dark:border-slate-700">
                    <i className="fa-solid fa-wallet text-4xl mb-3 text-brand-600 dark:text-brand-400"></i>
                    <h3 className="text-xl font-bold text-slate-900 dark:text-white">Secure Payment</h3>
                    <p className="text-slate-500 dark:text-slate-400 text-sm">Powered by Paystack</p>
                </div>

                <form onSubmit={handlePaystackPayment} className="space-y-4">
                    {payError && (
                        <div className="rounded-2xl bg-red-50 dark:bg-red-950/40 border border-red-200 dark:border-red-800 p-3 text-sm text-red-700 dark:text-red-400">
                            <i className="fa-solid fa-triangle-exclamation mr-2"></i>{payError}
                        </div>
                    )}

                    <div>
                        <label className="block text-sm font-medium text-slate-700 dark:text-slate-300 mb-2">
                            Payment Amount
                        </label>
                        <div className="relative">
                            <span className="absolute left-4 top-3.5 text-slate-500 font-bold">GH₵</span>
                            <input
                                type="number"
                                value={amount}
                                onChange={(e) => setAmount(e.target.value)}
                                placeholder={outstanding !== null && outstanding > 0 ? outstanding.toFixed(2) : '0.00'}
                                min="0.01"
                                step="0.01"
                                className="w-full pl-14 pr-4 py-3 rounded-xl border border-[#bec9c5] dark:border-slate-700 bg-[#f1f8f7] dark:bg-slate-800 focus:outline-none focus:ring-2 focus:ring-brand-600/20 text-lg font-bold text-slate-900 dark:text-white"
                                required
                                disabled={processing}
                            />
                        </div>
                        {outstanding !== null && outstanding > 0 && (
                            <button
                                type="button"
                                onClick={() => setAmount(outstanding.toFixed(2))}
                                className="mt-1.5 text-xs text-brand-600 dark:text-brand-400 hover:underline"
                            >
                                Pay full outstanding balance (GH₵{outstanding.toFixed(2)})
                            </button>
                        )}
                    </div>

                    <div className="pt-4">
                        <Button
                            type="submit"
                            variant="primary"
                            size="lg"
                            fullWidth
                            loading={processing}
                            icon={processing ? undefined : 'fa-solid fa-lock'}
                            disabled={processing || !amount}
                        >
                            {processing ? 'Processing…' : 'Pay Now'}
                        </Button>
                        <Button
                            type="button"
                            variant="ghost"
                            fullWidth
                            onClick={() => setShowPayModal(false)}
                            disabled={processing}
                            className="mt-3"
                        >
                            Cancel
                        </Button>
                    </div>
                </form>
            </Modal>
        </div>
    );
};

export default Payments;
