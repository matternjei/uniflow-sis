
import React, { useState, useEffect } from 'react';
import { GraduationRecord, UserRole } from '../types';
import { useAuth } from '../context/AuthContext';
import { Navigate } from 'react-router-dom';
import { getGraduationList } from '../services/firebaseService';
import { downloadPDF } from '../services/pdfService';
import GraduationListPDF from '../components/pdf/GraduationListPDF';
import { PageHeader, Badge, Button, Card, DataTable, EmptyState } from '../components/ui';

const AWARD_STYLES: Record<string, string> = {
    Distinction: 'bg-yellow-100 text-yellow-800 dark:bg-yellow-900/30 dark:text-yellow-400',
    Merit: 'bg-blue-100 text-blue-800 dark:bg-blue-900/30 dark:text-blue-400',
    Credit: 'bg-emerald-100 text-emerald-800 dark:bg-emerald-900/30 dark:text-emerald-400',
    Pass: 'bg-slate-100 text-slate-700 dark:bg-slate-700 dark:text-slate-300',
};

const GraduationList: React.FC = () => {
    const { user } = useAuth();
    const [records, setRecords] = useState<GraduationRecord[]>([]);
    const [loading, setLoading] = useState(true);
    const [searchTerm, setSearchTerm] = useState('');
    const [filterAward, setFilterAward] = useState<string>('ALL');
    const [pdfLoading, setPdfLoading] = useState(false);

    if (user?.role !== UserRole.ADMIN && user?.role !== UserRole.HOD) {
        return <Navigate to="/" replace />;
    }

    useEffect(() => {
        const load = async () => {
            setLoading(true);
            try {
                const data = await getGraduationList();
                // Sort by graduation year descending, then by award
                data.sort((a, b) => (b.graduationYear ?? 0) - (a.graduationYear ?? 0));
                setRecords(data);
            } catch (e) {
                console.error('Failed to load graduation list:', e);
            } finally {
                setLoading(false);
            }
        };
        load();
    }, []);

    const filteredRecords = records.filter(r => {
        const nameMatch = r.studentName.toLowerCase().includes(searchTerm.toLowerCase()) ||
            r.studentId.toLowerCase().includes(searchTerm.toLowerCase());
        const awardMatch = filterAward === 'ALL' || r.award === filterAward;
        return nameMatch && awardMatch;
    });

    const handleExportCSV = () => {
        const header = 'Student ID,Name,CGPA,Award,Programme,Graduation Year,Credits Earned\n';
        const rows = filteredRecords.map(r =>
            `${r.studentId},"${r.studentName}",${r.cgpa.toFixed(2)},${r.award},"${r.programName || ''}",${r.graduationYear},${r.creditsEarned || ''}`
        ).join('\n');
        const blob = new Blob([header + rows], { type: 'text/csv' });
        const url = URL.createObjectURL(blob);
        const a = document.createElement('a');
        a.href = url;
        a.download = `graduation_list_${new Date().getFullYear()}.csv`;
        document.body.appendChild(a);
        a.click();
        document.body.removeChild(a);
        URL.revokeObjectURL(url);
    };

    const awardCounts = {
        Distinction: records.filter(r => r.award === 'Distinction').length,
        Merit: records.filter(r => r.award === 'Merit').length,
        Credit: records.filter(r => r.award === 'Credit').length,
        Pass: records.filter(r => r.award === 'Pass').length,
    };

    return (
        <div className="space-y-6">
            <PageHeader
                title="Graduation List"
                subtitle="All graduated students with degree classification and award."
                icon="fa-solid fa-graduation-cap"
                actions={
                    <div className="flex items-center gap-2">
                        <Button
                            icon="fa-solid fa-file-csv"
                            onClick={handleExportCSV}
                            disabled={filteredRecords.length === 0}
                        >
                            Export CSV
                        </Button>
                        <Button
                            variant="danger"
                            icon="fa-solid fa-file-pdf"
                            loading={pdfLoading}
                            disabled={filteredRecords.length === 0}
                            onClick={async () => {
                                setPdfLoading(true);
                                try {
                                    const year = filteredRecords[0]?.graduationYear ?? new Date().getFullYear();
                                    await downloadPDF(
                                        <GraduationListPDF records={filteredRecords} ceremonyYear={year} />,
                                        `graduation_list_${year}.pdf`,
                                    );
                                } finally {
                                    setPdfLoading(false);
                                }
                            }}
                        >
                            Download PDF
                        </Button>
                    </div>
                }
            />

            {/* Award Summary Cards */}
            <div className="grid grid-cols-2 md:grid-cols-4 gap-4">
                {(Object.entries(awardCounts) as [string, number][]).map(([award, count]) => (
                    <Card
                        key={award}
                        hover
                        padding="sm"
                        onClick={() => setFilterAward(filterAward === award ? 'ALL' : award)}
                        className={`text-left ${
                            filterAward === award
                                ? 'border-brand-500 ring-1 ring-brand-500 shadow-sm'
                                : ''
                        }`}
                    >
                        <p className="text-2xl font-black text-slate-900 dark:text-white">{count}</p>
                        <Badge variant={
                            award === 'Distinction' ? 'warning' :
                            award === 'Merit' ? 'info' :
                            award === 'Credit' ? 'success' : 'neutral'
                        } className="mt-1">
                            {award}
                        </Badge>
                    </Card>
                ))}
            </div>

            {/* Search + Filter */}
            <div className="flex flex-col md:flex-row gap-3 items-center">
                <div className="relative flex-1">
                    <i className="fa-solid fa-magnifying-glass absolute left-3 top-3 text-slate-400 text-sm"></i>
                    <input
                        type="text"
                        placeholder="Search by name or student ID..."
                        value={searchTerm}
                        onChange={e => setSearchTerm(e.target.value)}
                        className="w-full pl-9 pr-4 py-2 rounded-lg border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-800 text-slate-900 dark:text-white text-sm focus:outline-none focus:ring-2 focus:ring-brand-500"
                    />
                </div>
                {filterAward !== 'ALL' && (
                    <Button variant="ghost" size="sm" onClick={() => setFilterAward('ALL')}>
                        Clear filter
                    </Button>
                )}
                <p className="text-sm text-slate-500 shrink-0">{filteredRecords.length} graduate{filteredRecords.length !== 1 ? 's' : ''}</p>
            </div>

            {/* Table */}
            <DataTable<GraduationRecord>
                columns={[
                    {
                        key: 'studentName',
                        header: 'Student',
                        sortable: true,
                        render: (record) => (
                            <div>
                                <p className="font-medium text-slate-900 dark:text-white">{record.studentName}</p>
                                <p className="text-xs text-slate-500 font-mono">{record.studentId}</p>
                            </div>
                        ),
                    },
                    {
                        key: 'cgpa',
                        header: 'CGPA',
                        sortable: true,
                        headerClassName: 'text-center',
                        className: 'text-center font-bold text-brand-600',
                        render: (record) => record.cgpa.toFixed(2),
                    },
                    {
                        key: 'award',
                        header: 'Award',
                        sortable: true,
                        headerClassName: 'text-center',
                        className: 'text-center',
                        render: (record) => (
                            <Badge variant={
                                record.award === 'Distinction' ? 'warning' :
                                record.award === 'Merit' ? 'info' :
                                record.award === 'Credit' ? 'success' : 'neutral'
                            }>
                                {record.award}
                            </Badge>
                        ),
                    },
                    {
                        key: 'programName',
                        header: 'Programme',
                        render: (record) => record.programName || '\u2014',
                    },
                    {
                        key: 'graduationYear',
                        header: 'Year',
                        sortable: true,
                        headerClassName: 'text-center',
                        className: 'text-center',
                    },
                    {
                        key: 'creditsEarned',
                        header: 'Credits',
                        headerClassName: 'text-center',
                        className: 'text-center',
                        render: (record) => record.creditsEarned ?? '\u2014',
                    },
                ]}
                data={filteredRecords}
                loading={loading}
                rowKey={(record) => record.id}
                emptyIcon="fa-solid fa-graduation-cap"
                emptyTitle="No graduation records found"
                emptyDescription="Graduate students using the Promotions page to generate records here."
                pageSize={20}
            />
        </div>
    );
};

export default GraduationList;
