
import React, { useState, useRef } from 'react';
import { Navigate } from 'react-router-dom';
import { useAuth } from '../context/AuthContext';
import { useToast } from '../components/Toast';
import { UserRole, NmcRecord, NmcExamStatus } from '../types';
import {
    getNmcRecord,
    addNmcRecord,
    generateNmcExportData,
} from '../services/dataService';
import { getStudentById } from '../services/dataService';
import { PageHeader, Badge, Button, Card, EmptyState } from '../components/ui';

// ── Status badge helpers ──────────────────────────────────────────────────────
const STATUS_STYLES: Record<NmcExamStatus, string> = {
    NOT_REGISTERED: 'bg-slate-100 text-slate-600 dark:bg-slate-700 dark:text-slate-300',
    REGISTERED:     'bg-blue-100 text-blue-700 dark:bg-blue-900/30 dark:text-blue-400',
    PASSED:         'bg-emerald-100 text-emerald-700 dark:bg-emerald-900/30 dark:text-emerald-400',
    REFERRED:       'bg-amber-100 text-amber-700 dark:bg-amber-900/30 dark:text-amber-400',
    FAILED:         'bg-red-100 text-red-700 dark:bg-red-900/30 dark:text-red-400',
};

const NMC_STATUSES: NmcExamStatus[] = ['NOT_REGISTERED', 'REGISTERED', 'PASSED', 'REFERRED', 'FAILED'];

const CURRENT_YEAR = new Date().getFullYear();
const ACADEMIC_YEARS = Array.from({ length: 5 }, (_, i) => {
    const y = CURRENT_YEAR - 2 + i;
    return `${y}/${y + 1}`;
});

// ── Component ─────────────────────────────────────────────────────────────────
const NmcManagement: React.FC = () => {
    const { user } = useAuth();
    const { showToast } = useToast();

    // ── Search state ──
    const [searchId, setSearchId] = useState('');
    const [searchLoading, setSearchLoading] = useState(false);
    const [foundRecord, setFoundRecord] = useState<NmcRecord | null | undefined>(undefined); // undefined = not searched yet
    const [foundStudentName, setFoundStudentName] = useState('');

    // ── Form state ──
    const [formStatus, setFormStatus] = useState<NmcExamStatus>('NOT_REGISTERED');
    const [formIndexNo, setFormIndexNo] = useState('');
    const [formExamYear, setFormExamYear] = useState(ACADEMIC_YEARS[2]);
    const [formLicenseNo, setFormLicenseNo] = useState('');
    const [formLicenseDate, setFormLicenseDate] = useState('');
    const [formNotes, setFormNotes] = useState('');
    const [saving, setSaving] = useState(false);
    const [saveSuccess, setSaveSuccess] = useState(false);

    // ── CSV bulk import state ──
    const csvRef = useRef<HTMLInputElement>(null);
    const [csvPreview, setCsvPreview] = useState<Array<Record<string, string>>>([]);
    const [csvImporting, setCsvImporting] = useState(false);
    const [csvResults, setCsvResults] = useState<{ ok: number; errors: string[] } | null>(null);

    // ── Export state ──
    const [exportYear, setExportYear] = useState(ACADEMIC_YEARS[2]);
    const [exportProgramme, setExportProgramme] = useState('');
    const [exportLoading, setExportLoading] = useState(false);
    const [exportStats, setExportStats] = useState<{ total: number; complete: number } | null>(null);

    // ── Role guard ──
    if (
        user?.role !== UserRole.ADMIN &&
        user?.role !== UserRole.HOD
    ) {
        return <Navigate to="/" replace />;
    }

    // ── Search handler ──
    const handleSearch = async () => {
        if (!searchId.trim()) return;
        setSearchLoading(true);
        setSaveSuccess(false);
        try {
            const record = await getNmcRecord(searchId.trim());
            setFoundRecord(record);
            if (record) {
                // Pre-fill form from existing record
                setFoundStudentName(record.studentName);
                setFormStatus(record.examStatus);
                setFormIndexNo(record.nmcIndexNumber || '');
                setFormExamYear(record.examYear || ACADEMIC_YEARS[2]);
                setFormLicenseNo(record.licenseNumber || '');
                setFormLicenseDate(record.licenseDate || '');
                setFormNotes(record.notes || '');
            } else {
                // Try to fetch student name from users collection
                try {
                    const student = await getStudentById(searchId.trim());
                    setFoundStudentName(student?.name || searchId.trim());
                } catch {
                    setFoundStudentName(searchId.trim());
                }
                // Reset form for new record
                setFormStatus('NOT_REGISTERED');
                setFormIndexNo('');
                setFormExamYear(ACADEMIC_YEARS[2]);
                setFormLicenseNo('');
                setFormLicenseDate('');
                setFormNotes('');
            }
        } catch (e) {
            showToast('Failed to find student record.', 'error');
        } finally {
            setSearchLoading(false);
        }
    };

    // ── Save NMC record ──
    const handleSave = async () => {
        if (!searchId.trim() || foundRecord === undefined) return;
        setSaving(true);
        try {
            await addNmcRecord(
                {
                    studentId: searchId.trim(),
                    studentName: foundStudentName,
                    examStatus: formStatus,
                    nmcIndexNumber: formIndexNo || undefined,
                    examYear: formExamYear,
                    licenseNumber: formLicenseNo || undefined,
                    licenseDate: formLicenseDate || undefined,
                    notes: formNotes || undefined,
                    recordedBy: user!.id,
                },
                user!.id
            );
            setSaveSuccess(true);
            // Refresh
            const updated = await getNmcRecord(searchId.trim());
            setFoundRecord(updated);
        } catch (e) {
            showToast('Failed to save NMC record: ' + (e as Error).message, 'error');
        } finally {
            setSaving(false);
        }
    };

    // ── CSV import ──
    const parseCsvLine = (line: string): string[] => {
        const result: string[] = [];
        let current = '';
        let inQuotes = false;
        for (const ch of line) {
            if (ch === '"') { inQuotes = !inQuotes; }
            else if (ch === ',' && !inQuotes) { result.push(current.trim()); current = ''; }
            else { current += ch; }
        }
        result.push(current.trim());
        return result;
    };

    const handleCsvFile = (e: React.ChangeEvent<HTMLInputElement>) => {
        const file = e.target.files?.[0];
        if (!file) return;
        const reader = new FileReader();
        reader.onload = (ev) => {
            const text = ev.target?.result as string;
            const lines = text.split(/\r?\n/).filter(l => l.trim());
            if (lines.length < 2) { showToast('CSV must have a header row and at least one data row.', 'warning'); return; }
            const headers = parseCsvLine(lines[0]).map(h => h.toLowerCase().replace(/\s/g, ''));
            const rows = lines.slice(1).map(line => {
                const vals = parseCsvLine(line);
                return headers.reduce<Record<string, string>>((acc, h, i) => {
                    acc[h] = vals[i] || '';
                    return acc;
                }, {});
            });
            setCsvPreview(rows);
            setCsvResults(null);
        };
        reader.readAsText(file);
    };

    const handleCsvImport = async () => {
        if (csvPreview.length === 0) return;
        setCsvImporting(true);
        const errors: string[] = [];
        let ok = 0;
        for (const row of csvPreview) {
            const studentId = row['studentid'] || row['studentnumber'] || row['id'];
            const examStatus = ((row['examstatus'] || row['status'] || 'NOT_REGISTERED').toUpperCase()) as NmcExamStatus;
            if (!studentId) { errors.push(`Row missing student ID: ${JSON.stringify(row)}`); continue; }
            if (!NMC_STATUSES.includes(examStatus)) { errors.push(`Invalid status "${examStatus}" for ${studentId}`); continue; }
            try {
                await addNmcRecord(
                    {
                        studentId,
                        studentName: row['name'] || row['studentname'] || studentId,
                        examStatus,
                        nmcIndexNumber: row['nmcindexnumber'] || row['indexnumber'] || undefined,
                        examYear: row['examyear'] || row['academicyear'] || undefined,
                        licenseNumber: row['licensenumber'] || undefined,
                        licenseDate: row['licensedate'] || undefined,
                        notes: row['notes'] || undefined,
                        recordedBy: user!.id,
                    },
                    user!.id
                );
                ok++;
            } catch (e) {
                errors.push(`${studentId}: ${(e as Error).message}`);
            }
        }
        setCsvResults({ ok, errors });
        setCsvImporting(false);
        if (errors.length === 0) setCsvPreview([]);
    };

    // ── Export ──
    const handleExportCheck = async () => {
        setExportLoading(true);
        setExportStats(null);
        try {
            const rows = await generateNmcExportData(exportYear, exportProgramme || undefined);
            const complete = rows.filter(r =>
                r.NMCIndexNumber && r.LicenseNumber && r.LicenseDate &&
                r.DateOfBirth && r.Sex && r.NationalID
            ).length;
            setExportStats({ total: rows.length, complete });
        } catch (e) {
            showToast('Failed to check completeness: ' + (e as Error).message, 'error');
        } finally {
            setExportLoading(false);
        }
    };

    const handleExportCsv = async () => {
        setExportLoading(true);
        try {
            const rows = await generateNmcExportData(exportYear, exportProgramme || undefined);
            if (rows.length === 0) { showToast('No graduates found for the selected year/programme.', 'warning'); return; }
            const headers = Object.keys(rows[0]);
            const csvContent = [
                headers.join(','),
                ...rows.map(row =>
                    headers.map(h => `"${(row[h] || '').replace(/"/g, '""')}"`).join(',')
                ),
            ].join('\n');
            const blob = new Blob([csvContent], { type: 'text/csv' });
            const url = URL.createObjectURL(blob);
            const a = document.createElement('a');
            a.href = url;
            a.download = `nmc_export_${exportYear.replace('/', '-')}.csv`;
            document.body.appendChild(a);
            a.click();
            document.body.removeChild(a);
            URL.revokeObjectURL(url);
        } catch (e) {
            showToast('Export failed: ' + (e as Error).message, 'error');
        } finally {
            setExportLoading(false);
        }
    };

    // ── Render ──
    return (
        <div className="space-y-5 pb-20">
            {/* Header */}
            <PageHeader
                title="NMC Management"
                subtitle="Manage Nursing & Midwifery Council exam records and generate submission exports."
                icon="fa-solid fa-user-nurse"
            />

            {/* ── Section 1: Student Search & Record Entry ── */}
            <Card padding="md" variant="panel" header={
                <h2 className="text-lg font-semibold text-slate-800 dark:text-white flex items-center gap-2">
                    <i className="fa-solid fa-user-nurse text-brand-600"></i>
                    Student NMC Record
                </h2>
            }>
              <div className="space-y-6">

                {/* Search */}
                <div className="flex gap-3">
                    <input
                        type="text"
                        placeholder="Enter Student ID (e.g. S1001)..."
                        value={searchId}
                        onChange={e => { setSearchId(e.target.value); setFoundRecord(undefined); setSaveSuccess(false); }}
                        onKeyDown={e => e.key === 'Enter' && handleSearch()}
                        className="flex-1 px-4 py-2 rounded-lg border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-900 text-slate-900 dark:text-white focus:outline-none focus:ring-2 focus:ring-brand-500 text-sm"
                    />
                    <Button
                        onClick={handleSearch}
                        disabled={!searchId.trim()}
                        loading={searchLoading}
                        icon="fa-solid fa-magnifying-glass"
                    >
                        Search
                    </Button>
                </div>

                {/* Results / Form */}
                {foundRecord !== undefined && (
                    <>
                        {/* Student info banner */}
                        <div className={`flex items-center gap-3 p-3 rounded-lg text-sm ${
                            foundRecord
                                ? 'bg-blue-50 dark:bg-blue-900/20 text-blue-700 dark:text-blue-400'
                                : 'bg-amber-50 dark:bg-amber-900/20 text-amber-700 dark:text-amber-400'
                        }`}>
                            <i className={`fa-solid ${foundRecord ? 'fa-circle-check' : 'fa-circle-plus'}`}></i>
                            {foundRecord
                                ? `Existing NMC record found for ${foundStudentName}`
                                : `No NMC record yet for "${foundStudentName}" — creating new`}
                        </div>

                        {/* NMC Form */}
                        <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
                            <div>
                                <label className="block text-xs font-medium text-slate-500 mb-1">Exam Status</label>
                                <select
                                    value={formStatus}
                                    onChange={e => setFormStatus(e.target.value as NmcExamStatus)}
                                    className="w-full p-2 rounded-lg border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-900 text-slate-900 dark:text-white text-sm"
                                >
                                    {NMC_STATUSES.map(s => (
                                        <option key={s} value={s}>{s.replace(/_/g, ' ')}</option>
                                    ))}
                                </select>
                            </div>
                            <div>
                                <label className="block text-xs font-medium text-slate-500 mb-1">Exam Academic Year</label>
                                <select
                                    value={formExamYear}
                                    onChange={e => setFormExamYear(e.target.value)}
                                    className="w-full p-2 rounded-lg border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-900 text-slate-900 dark:text-white text-sm"
                                >
                                    {ACADEMIC_YEARS.map(y => <option key={y} value={y}>{y}</option>)}
                                </select>
                            </div>
                            <div>
                                <label className="block text-xs font-medium text-slate-500 mb-1">NMC Index Number</label>
                                <input
                                    type="text"
                                    value={formIndexNo}
                                    onChange={e => setFormIndexNo(e.target.value)}
                                    placeholder="e.g. NMC/2025/00123"
                                    className="w-full px-3 py-2 rounded-lg border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-900 text-slate-900 dark:text-white text-sm focus:outline-none focus:ring-2 focus:ring-brand-500"
                                />
                            </div>
                            <div>
                                <label className="block text-xs font-medium text-slate-500 mb-1">License Number</label>
                                <input
                                    type="text"
                                    value={formLicenseNo}
                                    onChange={e => setFormLicenseNo(e.target.value)}
                                    placeholder="License number (if PASSED)"
                                    className="w-full px-3 py-2 rounded-lg border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-900 text-slate-900 dark:text-white text-sm focus:outline-none focus:ring-2 focus:ring-brand-500"
                                />
                            </div>
                            <div>
                                <label className="block text-xs font-medium text-slate-500 mb-1">License Date</label>
                                <input
                                    type="date"
                                    value={formLicenseDate}
                                    onChange={e => setFormLicenseDate(e.target.value)}
                                    className="w-full px-3 py-2 rounded-lg border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-900 text-slate-900 dark:text-white text-sm focus:outline-none focus:ring-2 focus:ring-brand-500"
                                />
                            </div>
                            <div>
                                <label className="block text-xs font-medium text-slate-500 mb-1">Notes</label>
                                <input
                                    type="text"
                                    value={formNotes}
                                    onChange={e => setFormNotes(e.target.value)}
                                    placeholder="Optional notes"
                                    className="w-full px-3 py-2 rounded-lg border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-900 text-slate-900 dark:text-white text-sm focus:outline-none focus:ring-2 focus:ring-brand-500"
                                />
                            </div>
                        </div>

                        {/* Status preview badge */}
                        <div className="flex items-center gap-3">
                            <Badge variant={
                                formStatus === 'PASSED' ? 'success' :
                                formStatus === 'REGISTERED' ? 'info' :
                                formStatus === 'REFERRED' ? 'warning' :
                                formStatus === 'FAILED' ? 'danger' : 'neutral'
                            } size="md">
                                {formStatus.replace(/_/g, ' ')}
                            </Badge>
                            {saveSuccess && (
                                <span className="text-emerald-600 text-sm flex items-center gap-1">
                                    <i className="fa-solid fa-check"></i> Saved successfully
                                </span>
                            )}
                        </div>

                        <Button
                            onClick={handleSave}
                            loading={saving}
                            icon="fa-solid fa-floppy-disk"
                        >
                            {saving ? 'Saving...' : 'Save NMC Record'}
                        </Button>
                    </>
                )}
              </div>
            </Card>

            {/* ── Section 2: CSV Bulk Import ── */}
            <Card padding="md" header={
                <h2 className="text-lg font-semibold text-slate-800 dark:text-white flex items-center gap-2">
                    <i className="fa-solid fa-file-import text-brand-600"></i>
                    CSV Bulk Import
                </h2>
            }>
              <div className="space-y-4">
                <p className="text-sm text-slate-500">
                    Import multiple NMC records at once. The CSV must have a header row with at least:
                    <code className="ml-1 px-1 bg-slate-100 dark:bg-slate-700 rounded text-xs">StudentID, ExamStatus</code>.
                    Optional columns: <code className="px-1 bg-slate-100 dark:bg-slate-700 rounded text-xs">Name, NMCIndexNumber, ExamYear, LicenseNumber, LicenseDate, Notes</code>.
                    Valid statuses: NOT_REGISTERED, REGISTERED, PASSED, REFERRED, FAILED.
                </p>
                <div className="flex gap-3 items-center flex-wrap">
                    <input
                        ref={csvRef}
                        type="file"
                        accept=".csv"
                        onChange={handleCsvFile}
                        className="hidden"
                    />
                    <Button
                        variant="outline"
                        icon="fa-solid fa-download"
                        onClick={() => {
                            const template = [
                                'StudentID,Name,NMCIndexNumber,ExamStatus,ExamYear,LicenseNumber,LicenseDate,Notes',
                                'S1001,Jane Doe,NMC-2026-001,PASSED,2026,LIC-001,2026-06-15,First attempt',
                                'S1002,John Smith,,NOT_REGISTERED,,,,'
                            ].join('\n');
                            const blob = new Blob([template], { type: 'text/csv' });
                            const url = URL.createObjectURL(blob);
                            const a = document.createElement('a');
                            a.href = url;
                            a.download = 'nmc_import_template.csv';
                            document.body.appendChild(a);
                            a.click();
                            document.body.removeChild(a);
                            URL.revokeObjectURL(url);
                        }}
                    >
                        Download Template
                    </Button>
                    <Button
                        variant="outline"
                        icon="fa-solid fa-upload"
                        onClick={() => csvRef.current?.click()}
                    >
                        Choose CSV File
                    </Button>
                    {csvPreview.length > 0 && (
                        <span className="text-sm text-slate-500">{csvPreview.length} rows loaded</span>
                    )}
                </div>

                {csvPreview.length > 0 && (
                    <>
                        {/* Preview table */}
                        <div className="overflow-x-auto rounded-lg border border-slate-200 dark:border-slate-700 max-h-52 overflow-y-auto">
                            <table className="w-full text-xs text-left">
                                <thead className="bg-slate-50 dark:bg-slate-900/50 text-slate-500 sticky top-0">
                                    <tr>
                                        {Object.keys(csvPreview[0]).map(h => (
                                            <th key={h} className="px-4 py-2 font-medium">{h}</th>
                                        ))}
                                    </tr>
                                </thead>
                                <tbody className="divide-y divide-slate-100 dark:divide-slate-700">
                                    {csvPreview.slice(0, 10).map((row, i) => (
                                        <tr key={i}>
                                            {Object.values(row).map((v, j) => (
                                                <td key={j} className="px-4 py-2 text-slate-700 dark:text-slate-300">{v}</td>
                                            ))}
                                        </tr>
                                    ))}
                                </tbody>
                            </table>
                        </div>
                        {csvPreview.length > 10 && (
                            <p className="text-xs text-slate-400">Showing first 10 of {csvPreview.length} rows.</p>
                        )}

                        <Button
                            onClick={handleCsvImport}
                            loading={csvImporting}
                            icon="fa-solid fa-cloud-arrow-up"
                            className="bg-emerald-600 hover:bg-emerald-700 border-transparent"
                        >
                            {csvImporting ? 'Importing...' : `Import ${csvPreview.length} Records`}
                        </Button>
                    </>
                )}

                {csvResults && (
                    <div className={`p-4 rounded-lg ${csvResults.errors.length === 0 ? 'bg-emerald-50 dark:bg-emerald-900/20' : 'bg-amber-50 dark:bg-amber-900/20'}`}>
                        <p className="text-sm font-medium text-slate-800 dark:text-white">
                            Import complete: {csvResults.ok} records saved
                            {csvResults.errors.length > 0 && `, ${csvResults.errors.length} errors`}
                        </p>
                        {csvResults.errors.length > 0 && (
                            <ul className="mt-2 text-xs text-red-600 dark:text-red-400 space-y-1 list-disc list-inside">
                                {csvResults.errors.map((err, i) => <li key={i}>{err}</li>)}
                            </ul>
                        )}
                    </div>
                )}
              </div>
            </Card>

            {/* ── Section 3: NMC Export ── */}
            <Card padding="md" header={
                <h2 className="text-lg font-semibold text-slate-800 dark:text-white flex items-center gap-2">
                    <i className="fa-solid fa-file-export text-brand-600"></i>
                    Export for NMC Submission
                </h2>
            }>
              <div className="space-y-4">
                <p className="text-sm text-slate-500">
                    Generate the 13-column CSV required for NMC submission. Data is joined from graduation records,
                    student profiles, and NMC records.
                </p>

                <div className="flex flex-wrap gap-3 items-end">
                    <div>
                        <label className="block text-xs font-medium text-slate-500 mb-1">Academic Year</label>
                        <select
                            value={exportYear}
                            onChange={e => { setExportYear(e.target.value); setExportStats(null); }}
                            className="p-2 rounded-lg border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-900 text-slate-900 dark:text-white text-sm"
                        >
                            {ACADEMIC_YEARS.map(y => <option key={y} value={y}>{y}</option>)}
                        </select>
                    </div>
                    <div>
                        <label className="block text-xs font-medium text-slate-500 mb-1">Programme Filter (optional)</label>
                        <input
                            type="text"
                            placeholder="e.g. Nursing, Midwifery"
                            value={exportProgramme}
                            onChange={e => { setExportProgramme(e.target.value); setExportStats(null); }}
                            className="px-3 py-2 rounded-lg border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-900 text-slate-900 dark:text-white text-sm focus:outline-none focus:ring-2 focus:ring-brand-500 w-52"
                        />
                    </div>
                    <Button
                        variant="outline"
                        icon="fa-solid fa-chart-simple"
                        onClick={handleExportCheck}
                        disabled={exportLoading}
                    >
                        Check Completeness
                    </Button>
                    <Button
                        icon="fa-solid fa-file-csv"
                        onClick={handleExportCsv}
                        loading={exportLoading}
                    >
                        Export CSV
                    </Button>
                </div>

                {/* Completeness indicator */}
                {exportStats && (
                    <div className="p-4 bg-slate-50 dark:bg-slate-900/50 rounded-lg">
                        <div className="flex items-center justify-between mb-2">
                            <span className="text-sm font-medium text-slate-700 dark:text-slate-300">
                                Data Completeness — {exportYear}
                            </span>
                            <span className="text-sm text-slate-500">
                                {exportStats.complete} / {exportStats.total} records complete
                            </span>
                        </div>
                        <div className="w-full bg-slate-200 dark:bg-slate-700 rounded-full h-2">
                            <div
                                className={`h-2 rounded-full transition-all ${
                                    exportStats.total === 0 ? 'w-0' :
                                    exportStats.complete === exportStats.total ? 'bg-emerald-500' : 'bg-amber-500'
                                }`}
                                style={{ width: exportStats.total > 0 ? `${(exportStats.complete / exportStats.total) * 100}%` : '0%' }}
                            ></div>
                        </div>
                        {exportStats.total > 0 && exportStats.complete < exportStats.total && (
                            <p className="text-xs text-amber-600 dark:text-amber-400 mt-2">
                                <i className="fa-solid fa-triangle-exclamation mr-1"></i>
                                {exportStats.total - exportStats.complete} records are missing NMC Index Number, License, Date of Birth, Sex, or National ID.
                            </p>
                        )}
                        {exportStats.total === 0 && (
                            <p className="text-xs text-slate-500 mt-2">No graduates found for the selected year/programme.</p>
                        )}
                    </div>
                )}

                {/* Column reference */}
                <details className="text-xs text-slate-500">
                    <summary className="cursor-pointer hover:text-slate-700 dark:hover:text-slate-300">
                        View exported columns (13)
                    </summary>
                    <div className="mt-2 grid grid-cols-2 md:grid-cols-3 gap-1 pl-2">
                        {['StudentNumber','Surname','OtherNames','DateOfBirth','Sex','NationalID',
                          'Programme','AwardClass','GraduationDate','AcademicYear',
                          'NMCIndexNumber','LicenseNumber','LicenseDate'].map(col => (
                            <span key={col} className="font-mono bg-slate-100 dark:bg-slate-700 px-1 rounded">{col}</span>
                        ))}
                    </div>
                </details>
              </div>
            </Card>
        </div>
    );
};

export default NmcManagement;
