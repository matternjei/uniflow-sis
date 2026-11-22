import { useInstitution } from '../services/api/institutionService';
import { renderInstitutionPDF } from '../services/pdfService';
import React, { useState, useEffect, useCallback } from 'react';
import { useAuth } from '../context/AuthContext';
import { PageHeader, Card, Button, Badge, DataTable, EmptyState } from '../components/ui';
import {
    fetchStudentPayments,
    fetchAcademicConfig,
    getStudentBill,
    getStudentBillItems,
    checkHoldsForAction,
    getActiveHolds,
    fetchSessionConfig,
} from '../services/dataService';
import { PaymentRecord, StudentBill, StudentBillItem, UserRole, SessionConfig, Student } from '../types';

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
                const deadline = session.feeDeadline || session.registrationCloseAt || session.registrationCloseDate || '';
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


    return (
        <div className="space-y-5 pb-20">
            {/* Header */}
            <PageHeader
                title="Payments"
                subtitle="Review fees, balances, and receipts."
                icon="fa-solid fa-wallet"
                actions={user?.role !== UserRole.ADMIN ? (
                    <p className="text-sm text-slate-500 italic px-4 py-2.5 bg-brand-50 dark:bg-slate-700 rounded-2xl">
                        <i className="fa-solid fa-circle-pause mr-2"></i>
                        Payment processing is temporarily unavailable.
                    </p>
                ) : undefined}
            />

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
                    />
                </div>
            </div>


        </div>
    );
};

export default Payments;
