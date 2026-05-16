
import React, { useState, useEffect, useMemo } from 'react';
import { useAuth } from '../context/AuthContext';
import { UserRole, TutorAssessment, AssessmentQuestion, User } from '../types';
import { fetchAllAssessments, fetchAssessmentsForTutor, fetchAssessmentConfig, fetchStaffUsers } from '../services/dataService';
import { Radar, RadarChart, PolarGrid, PolarAngleAxis, PolarRadiusAxis, ResponsiveContainer, Tooltip as RechartsTooltip, Legend } from 'recharts';
import { generateAssistantResponse } from '../services/geminiService';
import { Navigate } from 'react-router-dom';
import { PageHeader, Card, Badge } from '../components/ui';

// Data Structures for Analysis
interface TutorStats {
    tutorId: string;
    tutorName: string;
    totalResponses: number;
    categoryScores: Record<string, number>; // Avg score per category
    rawComments: string[]; // Aggregated text comments
    aiSummary?: string;
    overallAverage: number;
}

const staffIdentityValues = (staff?: Partial<User> | null): string[] => {
    if (!staff) return [];
    return [
        staff.id,
        staff.authUid,
        (staff as any).firebaseUid,
        (staff as any).firebase_uid,
        (staff as any).userId,
        (staff as any).user_id,
    ]
        .map(value => value == null ? '' : String(value))
        .flatMap(value => value.startsWith('local:') ? [value, value.slice(6)] : [value])
        .filter(Boolean);
};

const TutorAnalytics: React.FC = () => {
    const { user } = useAuth();
    const [loading, setLoading] = useState(true);
    const [loadError, setLoadError] = useState<string | null>(null);
    const [assessments, setAssessments] = useState<TutorAssessment[]>([]);
    const [questions, setQuestions] = useState<AssessmentQuestion[]>([]);
    const [currentSemester, setCurrentSemester] = useState<string>('1');
    const [stats, setStats] = useState<TutorStats[]>([]);
    const [selectedTutorId, setSelectedTutorId] = useState<string | null>(null);
    const [staffUsers, setStaffUsers] = useState<User[]>([]);
    
    // AI Insights State
    const [generatingReport, setGeneratingReport] = useState(false);
    const [reportContent, setReportContent] = useState<string>('');

    // Permission Check
    if (user?.role !== UserRole.HOD && user?.role !== UserRole.ADMIN && user?.role !== UserRole.TUTOR) {
        return <Navigate to="/" replace />;
    }

    const isHOD = user.role === UserRole.HOD || user.role === UserRole.ADMIN;

    useEffect(() => {
        const init = async () => {
            try {
                // Tutors can only query their own assessments (Firestore rule: tutorId == getUserId)
                // HOD/Admin can fetch all assessments
                const assessmentPromise = isHOD
                    ? fetchAllAssessments()
                    : fetchAssessmentsForTutor(user.id);

                const [allData, config] = await Promise.all([
                    assessmentPromise,
                    fetchAssessmentConfig(),
                ]);
                setAssessments(allData);
                if (config) {
                    setQuestions(config.questions);
                    setCurrentSemester(config.semester || '1');
                }

                // Staff list is non-critical for tutor self-view
                try {
                    setStaffUsers(await fetchStaffUsers());
                } catch {
                    // Tutor may not have permission to list all staff
                }
            } catch (e) {
                console.error("Failed to load analytics data", e);
                setLoadError('Failed to load analytics data. Please refresh the page.');
            } finally {
                setLoading(false);
            }
        };
        init();
    }, []);

    // --- AGGREGATION LOGIC ---
    useEffect(() => {
        if (assessments.length === 0 || questions.length === 0) return;

        // Map Question IDs to Categories
        const questionMap = new Map<string, AssessmentQuestion>();
        questions.forEach(q => questionMap.set(q.id, q));

        // Group by Tutor
        const tutorMap = new Map<string, { 
            scores: Record<string, number[]>, 
            comments: string[], 
            name: string 
        }>();

        const staffByIdentifier = new Map<string, User>();
        const staff = isHOD ? staffUsers : [user];
        staff.forEach(s => {
            staffIdentityValues(s).forEach(identifier => staffByIdentifier.set(identifier, s));
            const primaryId = staffIdentityValues(s)[0] || s.id;
            tutorMap.set(primaryId, { scores: {}, comments: [], name: s.name });
        });

        let filteredCount = 0;

        assessments.forEach(ass => {
            // 1. Semester Filter
            if (ass.semester !== currentSemester) {
                return; 
            }

            // 2. Role Filter
            // If Tutor, filter only own assessments
            const currentUserIdentifiers = new Set(staffIdentityValues(user));
            if (!isHOD && !currentUserIdentifiers.has(String(ass.tutorId))) return;

            filteredCount++;

            // Get or Init Tutor Record
            const matchedStaff = staffByIdentifier.get(String(ass.tutorId));
            const tutorKey = matchedStaff ? (staffIdentityValues(matchedStaff)[0] || String(ass.tutorId)) : String(ass.tutorId);
            let tData = tutorMap.get(tutorKey);
            if (!tData) {
                const tName = matchedStaff?.name || ass.tutorId;
                tData = { scores: {}, comments: [], name: tName };
                tutorMap.set(tutorKey, tData);
            }

            // Process Responses
            Object.entries(ass.responses).forEach(([qId, val]) => {
                const question = questionMap.get(qId);
                if (!question) return;

                if (question.type === 'RATING_5_STAR') {
                    const numVal = Number(val);
                    if (numVal > 0) {
                        const cat = question.category;
                        if (!tData!.scores[cat]) tData!.scores[cat] = [];
                        tData!.scores[cat].push(numVal);
                    }
                } else {
                    // Treat anything non-rating as text-like (covers legacy
                    // 'FREE_TEXT' data and future type-string drift).
                    const strVal = String(val);
                    if (strVal && strVal.trim().length > 3) {
                        tData!.comments.push(strVal);
                    }
                }
            });

            // Process specific comments
            if (ass.questionComments) {
                Object.values(ass.questionComments).forEach(c => {
                    const comment = String(c);
                    if (comment && comment.trim().length > 3) tData!.comments.push(comment);
                });
            }
            if (ass.comments) tData.comments.push(ass.comments);
        });

        // Calculate Averages
        const calculatedStats: TutorStats[] = [];
        tutorMap.forEach((data, tId) => {
            const staffForTutor = staffByIdentifier.get(tId);
            const tutorIdentifiers = new Set([
                tId,
                ...staffIdentityValues(staffForTutor),
            ]);
            const catAvg: Record<string, number> = {};
            let totalSum = 0;
            let totalCount = 0;

            Object.entries(data.scores).forEach(([cat, vals]) => {
                const avg = vals.reduce((a, b) => a + b, 0) / vals.length;
                catAvg[cat] = Number(avg.toFixed(1));
                totalSum += avg;
                totalCount++;
            });

            const overall = totalCount > 0 ? Number((totalSum / totalCount).toFixed(1)) : 0;

            calculatedStats.push({
                tutorId: tId,
                tutorName: data.name,
                totalResponses: assessments.filter(a =>
                    tutorIdentifiers.has(String(a.tutorId)) &&
                    a.semester === currentSemester
                ).length,
                categoryScores: catAvg,
                rawComments: data.comments,
                overallAverage: overall
            });
        });

        setStats(calculatedStats);
        const selectionExists = calculatedStats.some(stat => stat.tutorId === selectedTutorId);
        if ((!selectedTutorId || !selectionExists) && calculatedStats.length > 0) {
            setSelectedTutorId(calculatedStats[0].tutorId);
        }

    }, [assessments, questions, isHOD, user, currentSemester, staffUsers]);

    // --- AI ANALYSIS GENERATOR ---
    const generateAiReport = async (tutorId: string) => {
        const tutorStat = stats.find(s => s.tutorId === tutorId);
        if (!tutorStat) return;

        setGeneratingReport(true);
        setReportContent('');

        // Prepare context for Gemini
        const context = `
            Tutor Name: ${tutorStat.tutorName}
            Overall Rating: ${tutorStat.overallAverage}/5
            Category Scores: ${JSON.stringify(tutorStat.categoryScores)}
            Student Comments:
            ${tutorStat.rawComments.slice(0, 50).join('\n')}
        `;

        const prompt = `
            Analyze the following tutor assessment data.
            Write a professional, constructive performance review for the tutor.
            Structure:
            1. **Executive Summary**: Brief overview of performance.
            2. **Key Strengths**: Highlight 2-3 areas where they excel (based on high scores and positive comments).
            3. **Areas for Improvement**: Constructively identify 1-2 weak points.
            4. **Actionable Recommendations**: Suggest specific teaching strategies.
            
            Tone: Encouraging but objective. Professional.
            Format: Markdown.
        `;

        try {
            const result = await generateAssistantResponse(prompt, context);
            setReportContent(result);
        } catch (e) {
            setReportContent("Analysis failed. Please try again.");
        } finally {
            setGeneratingReport(false);
        }
    };

    // --- CHART DATA PREPARATION ---
    const getRadarData = (tutorId: string) => {
        const tutor = stats.find(s => s.tutorId === tutorId);
        if (!tutor) return [];

        // Calculate Dept Average
        const deptCats: Record<string, {sum: number, count: number}> = {};
        stats.forEach(s => {
            Object.entries(s.categoryScores).forEach(([cat, val]) => {
                if (!deptCats[cat]) deptCats[cat] = {sum: 0, count: 0};
                deptCats[cat].sum += Number(val);
                deptCats[cat].count++;
            });
        });

        const data = Object.keys(tutor.categoryScores).map(cat => ({
            subject: cat,
            A: tutor.categoryScores[cat], // Tutor Score
            B: deptCats[cat] ? Number((deptCats[cat].sum / deptCats[cat].count).toFixed(1)) : 0, // Dept Average
            fullMark: 5
        }));
        
        return data;
    };

    if (loading) return <div className="p-10 text-center">Loading Analytics...</div>;

    const currentTutor = stats.find(s => s.tutorId === selectedTutorId);
    const radarData = selectedTutorId ? getRadarData(selectedTutorId) : [];

    return (
        <div className="space-y-6 pb-20">
            {loadError && (
                <div className="px-4 py-3 rounded-lg bg-red-50 dark:bg-red-900/20 border border-red-200 dark:border-red-800 text-red-700 dark:text-red-400 text-sm">
                    <i className="fa-solid fa-triangle-exclamation mr-2"></i>{loadError}
                </div>
            )}
            <PageHeader
                title={isHOD ? 'Faculty Performance Analytics' : 'My Performance Review'}
                subtitle={`Comprehensive analysis of feedback for Semester ${currentSemester}.`}
                icon="fa-solid fa-chart-line"
                actions={isHOD ? (
                    <select
                        className="p-2 rounded-lg border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-800"
                        value={selectedTutorId || ''}
                        onChange={(e) => { setSelectedTutorId(e.target.value); setReportContent(''); }}
                    >
                        {stats.map(s => (
                            <option key={s.tutorId} value={s.tutorId}>{s.tutorName}</option>
                        ))}
                    </select>
                ) : undefined}
            />

            {/* KPI CARDS */}
            {currentTutor && (
                <div className="grid grid-cols-1 md:grid-cols-4 gap-6">
                    <Card>
                        <p className="text-xs font-bold text-slate-400 uppercase tracking-wider">Overall Rating</p>
                        <h3 className={`text-3xl font-black mt-2 ${currentTutor.overallAverage >= 4 ? 'text-emerald-600' : currentTutor.overallAverage >= 3 ? 'text-amber-500' : 'text-red-500'}`}>
                            {currentTutor.overallAverage} <span className="text-sm text-slate-400 font-medium">/ 5.0</span>
                        </h3>
                    </Card>
                    <Card>
                        <p className="text-xs font-bold text-slate-400 uppercase tracking-wider">Evaluations</p>
                        <h3 className="text-3xl font-black mt-2 text-slate-900 dark:text-white">
                            {currentTutor.totalResponses}
                        </h3>
                    </Card>
                    <Card>
                        <p className="text-xs font-bold text-slate-400 uppercase tracking-wider">Comments</p>
                        <h3 className="text-3xl font-black mt-2 text-blue-600">
                            {currentTutor.rawComments.length}
                        </h3>
                    </Card>
                    <Card className="flex items-center justify-center">
                        <button
                            onClick={() => window.print()}
                            className="flex flex-col items-center text-slate-500 hover:text-brand-600 transition"
                        >
                            <i className="fa-solid fa-file-pdf text-2xl mb-1"></i>
                            <span className="text-xs font-bold uppercase">Export Report</span>
                        </button>
                    </Card>
                </div>
            )}

            <div className="grid grid-cols-1 lg:grid-cols-2 gap-6">
                
                {/* RADAR CHART */}
                <Card className="min-h-[400px]">
                    <h3 className="text-lg font-bold text-slate-900 dark:text-white mb-4">Competency Radar</h3>
                    <div className="h-80 w-full">
                        <ResponsiveContainer width="100%" height="100%">
                            <RadarChart cx="50%" cy="50%" outerRadius="80%" data={radarData}>
                                <PolarGrid stroke="#e2e8f0" />
                                <PolarAngleAxis dataKey="subject" tick={{ fill: '#64748b', fontSize: 12 }} />
                                <PolarRadiusAxis angle={30} domain={[0, 5]} tick={false} axisLine={false} />
                                <Radar
                                    name={currentTutor?.tutorName || "Tutor"}
                                    dataKey="A"
                                    stroke="#8884d8"
                                    fill="#8884d8"
                                    fillOpacity={0.6}
                                />
                                <Radar
                                    name="Dept Avg"
                                    dataKey="B"
                                    stroke="#82ca9d"
                                    fill="#82ca9d"
                                    fillOpacity={0.1}
                                />
                                <Legend />
                                <RechartsTooltip 
                                    contentStyle={{ borderRadius: '8px', border: 'none', boxShadow: '0 4px 6px -1px rgb(0 0 0 / 0.1)' }}
                                />
                            </RadarChart>
                        </ResponsiveContainer>
                    </div>
                    <div className="text-center text-xs text-slate-400 mt-2">
                        Comparing {currentTutor?.tutorName} (Purple) vs Department Average (Green)
                    </div>
                </Card>

                {/* AI INSIGHTS PANEL */}
                <Card className="flex flex-col">
                    <div className="flex justify-between items-center mb-4">
                        <h3 className="text-lg font-bold text-slate-900 dark:text-white flex items-center gap-2">
                            <i className="fa-solid fa-robot text-brand-600"></i> AI Performance Review
                        </h3>
                        {!reportContent && (
                            <button 
                                onClick={() => selectedTutorId && generateAiReport(selectedTutorId)}
                                disabled={generatingReport}
                                className="px-4 py-2 bg-brand-600 text-white rounded-lg text-sm font-bold shadow-sm hover:bg-brand-700 disabled:opacity-50 transition"
                            >
                                {generatingReport ? <i className="fa-solid fa-spinner fa-spin"></i> : "Generate Analysis"}
                            </button>
                        )}
                    </div>

                    <div className="flex-1 overflow-y-auto min-h-[300px] bg-slate-50 dark:bg-slate-900/50 rounded-xl p-4 border border-slate-100 dark:border-slate-800">
                        {generatingReport ? (
                            <div className="flex flex-col items-center justify-center h-full text-slate-500 gap-3">
                                <i className="fa-solid fa-wand-magic-sparkles fa-bounce text-2xl text-brand-400"></i>
                                <p className="text-sm">Analyzing {currentTutor?.rawComments.length} student comments...</p>
                            </div>
                        ) : reportContent ? (
                            <div className="prose dark:prose-invert max-w-none text-sm whitespace-pre-line">
                                {reportContent}
                            </div>
                        ) : (
                            <div className="flex flex-col items-center justify-center h-full text-slate-400 text-center p-4">
                                <i className="fa-solid fa-chart-line text-4xl mb-2 opacity-20"></i>
                                <p className="text-sm">Click "Generate Analysis" to let AI summarize qualitative feedback and identify trends.</p>
                            </div>
                        )}
                    </div>
                </Card>
            </div>

            {/* PERFORMANCE MATRIX (HOD ONLY) */}
            {isHOD && (
                <Card padding="none" className="overflow-hidden"
                    header={
                        <div>
                            <h3 className="text-lg font-bold text-slate-900 dark:text-white">Department Matrix</h3>
                            <p className="text-sm text-slate-500">Comparative view of all staff across key metrics.</p>
                        </div>
                    }
                >
                    <div className="overflow-x-auto">
                        <table className="w-full text-left text-sm">
                            <thead className="bg-slate-50 dark:bg-slate-900/50 text-slate-500 font-medium border-b border-slate-100 dark:border-slate-800">
                                <tr>
                                    <th className="px-6 py-4">Tutor</th>
                                    <th className="px-6 py-4 text-center">Overall</th>
                                    {radarData.map(d => (
                                        <th key={d.subject} className="px-6 py-4 text-center">{d.subject}</th>
                                    ))}
                                    <th className="px-6 py-4 text-right">Responses</th>
                                </tr>
                            </thead>
                            <tbody className="divide-y divide-slate-100 dark:divide-slate-800">
                                {stats.sort((a,b) => b.overallAverage - a.overallAverage).map(s => (
                                    <tr 
                                        key={s.tutorId} 
                                        onClick={() => setSelectedTutorId(s.tutorId)}
                                        className={`cursor-pointer transition-colors hover:bg-slate-50 dark:hover:bg-slate-700/50 ${selectedTutorId === s.tutorId ? 'bg-blue-50 dark:bg-blue-900/20' : ''}`}
                                    >
                                        <td className="px-6 py-4 font-bold text-slate-900 dark:text-white">{s.tutorName}</td>
                                        <td className="px-6 py-4 text-center">
                                            <Badge variant={
                                                s.overallAverage >= 4.5 ? 'success' :
                                                s.overallAverage >= 3.5 ? 'info' :
                                                s.overallAverage >= 2.5 ? 'warning' :
                                                'danger'
                                            }>
                                                {s.overallAverage}
                                            </Badge>
                                        </td>
                                        {radarData.map(d => (
                                            <td key={d.subject} className="px-6 py-4 text-center text-slate-600 dark:text-slate-400">
                                                {s.categoryScores[d.subject] || '-'}
                                            </td>
                                        ))}
                                        <td className="px-6 py-4 text-right text-slate-500">{s.totalResponses}</td>
                                    </tr>
                                ))}
                            </tbody>
                        </table>
                    </div>
                </Card>
            )}
        </div>
    );
};

export default TutorAnalytics;
