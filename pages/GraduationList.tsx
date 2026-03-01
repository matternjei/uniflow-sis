
import React, { useState, useEffect } from 'react';
import { GraduationRecord, UserRole } from '../types';
import { useAuth } from '../context/AuthContext';
import { Navigate } from 'react-router-dom';
import { getGraduationList } from '../services/firebaseService';
import { downloadPDF } from '../services/pdfService';
import GraduationListPDF from '../components/pdf/GraduationListPDF';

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

    if (user?.role !== UserRole.ADMIN && user?.role !== UserRole.HOD && user?.role !== UserRole.REGISTRAR) {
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
            <div className="flex flex-col md:flex-row md:items-center justify-between gap-4">
                <div>
                    <h1 className="text-2xl font-bold text-slate-900 dark:text-white">Graduation List</h1>
                    <p className="text-slate-500">All graduated students with degree classification and award.</p>
                </div>
                <div className="flex items-center gap-2">
                    <button
                        onClick={handleExportCSV}
                        disabled={filteredRecords.length === 0}
                        className="px-4 py-2 bg-brand-600 text-white rounded-lg hover:bg-brand-700 transition shadow-sm flex items-center gap-2 disabled:opacity-50"
                    >
                        <i className="fa-solid fa-file-csv"></i>
                        Export CSV
                    </button>
                    <button
                        disabled={filteredRecords.length === 0 || pdfLoading}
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
                        className="px-4 py-2 bg-red-600 text-white rounded-lg hover:bg-red-700 transition shadow-sm flex items-center gap-2 disabled:opacity-50"
                    >
                        {pdfLoading
                            ? <i className="fa-solid fa-spinner fa-spin"></i>
                            : <i className="fa-solid fa-file-pdf"></i>
                        }
                        Download PDF
                    </button>
                </div>
            </div>

            {/* Award Summary Cards */}
            <div className="grid grid-cols-2 md:grid-cols-4 gap-4">
                {(Object.entries(awardCounts) as [string, number][]).map(([award, count]) => (
                    <button
                        key={award}
                        onClick={() => setFilterAward(filterAward === award ? 'ALL' : award)}
                        className={`p-4 rounded-xl border transition-all text-left ${
                            filterAward === award
                                ? 'border-brand-500 ring-1 ring-brand-500 shadow-sm'
                                : 'bg-white dark:bg-slate-800 border-slate-100 dark:border-slate-700 hover:bg-slate-50'
                        } bg-white dark:bg-slate-800`}
                    >
                        <p className="text-2xl font-black text-slate-900 dark:text-white">{count}</p>
                        <span className={`inline-block mt-1 px-2 py-0.5 rounded-full text-xs font-bold ${AWARD_STYLES[award]}`}>
                            {award}
                        </span>
                    </button>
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
                    <button
                        onClick={() => setFilterAward('ALL')}
                        className="text-sm text-slate-500 hover:text-slate-700 underline"
                    >
                        Clear filter
                    </button>
                )}
                <p className="text-sm text-slate-500 shrink-0">{filteredRecords.length} graduate{filteredRecords.length !== 1 ? 's' : ''}</p>
            </div>

            {/* Table */}
            <div className="bg-white dark:bg-slate-800 rounded-xl shadow-sm border border-slate-100 dark:border-slate-700 overflow-hidden">
                {loading ? (
                    <div className="p-12 text-center text-slate-500">
                        <i className="fa-solid fa-circle-notch fa-spin text-2xl mb-3 text-brand-600"></i>
                        <p>Loading graduation records...</p>
                    </div>
                ) : filteredRecords.length === 0 ? (
                    <div className="p-12 text-center">
                        <i className="fa-solid fa-graduation-cap text-5xl text-slate-300 mb-4"></i>
                        <h3 className="text-lg font-medium text-slate-900 dark:text-white">No graduation records found</h3>
                        <p className="text-slate-500">Graduate students using the Promotions page to generate records here.</p>
                    </div>
                ) : (
                    <div className="overflow-x-auto">
                        <table className="w-full text-left text-sm">
                            <thead className="bg-slate-50 dark:bg-slate-900/50 text-slate-500 dark:text-slate-400 font-medium text-xs uppercase tracking-wider">
                                <tr>
                                    <th className="px-6 py-4">Student</th>
                                    <th className="px-6 py-4 text-center">CGPA</th>
                                    <th className="px-6 py-4 text-center">Award</th>
                                    <th className="px-6 py-4">Programme</th>
                                    <th className="px-6 py-4 text-center">Year</th>
                                    <th className="px-6 py-4 text-center">Credits</th>
                                </tr>
                            </thead>
                            <tbody className="divide-y divide-slate-100 dark:divide-slate-700">
                                {filteredRecords.map(record => (
                                    <tr key={record.id} className="hover:bg-slate-50 dark:hover:bg-slate-800/50 transition-colors">
                                        <td className="px-6 py-4">
                                            <p className="font-medium text-slate-900 dark:text-white">{record.studentName}</p>
                                            <p className="text-xs text-slate-500 font-mono">{record.studentId}</p>
                                        </td>
                                        <td className="px-6 py-4 text-center font-bold text-brand-600">
                                            {record.cgpa.toFixed(2)}
                                        </td>
                                        <td className="px-6 py-4 text-center">
                                            <span className={`px-2.5 py-0.5 rounded-full text-xs font-bold ${AWARD_STYLES[record.award] || ''}`}>
                                                {record.award}
                                            </span>
                                        </td>
                                        <td className="px-6 py-4 text-slate-600 dark:text-slate-400">
                                            {record.programName || '—'}
                                        </td>
                                        <td className="px-6 py-4 text-center text-slate-600 dark:text-slate-400">
                                            {record.graduationYear}
                                        </td>
                                        <td className="px-6 py-4 text-center text-slate-600 dark:text-slate-400">
                                            {record.creditsEarned ?? '—'}
                                        </td>
                                    </tr>
                                ))}
                            </tbody>
                        </table>
                    </div>
                )}
            </div>
        </div>
    );
};

export default GraduationList;
