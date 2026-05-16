
import React, { useState, useEffect, useMemo } from 'react';
import { useAuth } from '../context/AuthContext';
import { useToast } from '../components/Toast';
import { announcementSchema, validate } from '../services/validation';
import { Announcement, AnnouncementPriority, AnnouncementAudience, UserRole } from '../types';
import { draftAnnouncement } from '../services/geminiService';
import {
  fetchAcademicConfig,
  fetchAnnouncements,
  fetchAssessmentConfig,
  fetchMountedCourses,
  fetchStudentAssessments,
  fetchStudentRegistrations,
  createAnnouncement,
  deleteAnnouncement as deleteAnnouncementService,
} from '../services/dataService';
import { PageHeader, Badge, Button, Card, Modal, EmptyState, ConfirmDialog } from '../components/ui';
import { useFeatures } from '../context/FeatureContext';
import { Link } from 'react-router-dom';

const academicYearStart = (value?: string | number | null) => String(value || '').split('/')[0];

const Announcements: React.FC = () => {
  const { user } = useAuth();
  const { showToast } = useToast();
  const { flags: featureFlags } = useFeatures();
  const [announcements, setAnnouncements] = useState<Announcement[]>([]);
  const [showCreateModal, setShowCreateModal] = useState(false);
  const [isLoading, setIsLoading] = useState(true);
  const [filterMode, setFilterMode] = useState<'all' | 'department' | 'urgent'>('all');
  const [pendingAction, setPendingAction] = useState<(() => void) | null>(null);
  const [confirmConfig, setConfirmConfig] = useState<{title: string; message: string; variant: 'danger' | 'warning' | 'info'} | null>(null);
  const [pendingEvaluationCount, setPendingEvaluationCount] = useState(0);

  const filtered = useMemo(() => {
    if (filterMode === 'urgent') return announcements.filter(n => n.priority === AnnouncementPriority.URGENT);
    if (filterMode === 'department') return announcements.filter(n =>
      !n.targetDepartmentId || n.targetDepartmentId === user?.department
    );
    return announcements;
  }, [announcements, filterMode, user]);
  
  // Create Form State
  const [formData, setFormData] = useState({
      title: '',
      content: '',
      audience: AnnouncementAudience.ALL,
      priority: AnnouncementPriority.NORMAL,
      department: ''
  });

  // AI Draft State
  const [aiPrompt, setAiPrompt] = useState('');
  const [aiTone, setAiTone] = useState<'FORMAL' | 'URGENT' | 'FRIENDLY' | 'STRICT'>('FORMAL');
  const [isDrafting, setIsDrafting] = useState(false);
  const [aiDraftError, setAiDraftError] = useState<string | null>(null);

  // Load Data
  useEffect(() => {
    const loadData = async () => {
        setIsLoading(true);
        try {
            const data = await fetchAnnouncements(user?.role, user?.department);
            setAnnouncements(data);
        } catch (error) {
            console.error("Failed to load announcements", error);
        } finally {
            setIsLoading(false);
        }
    };
    loadData();
  }, []);

  useEffect(() => {
    const loadPendingEvaluations = async () => {
      if (user?.role !== UserRole.STUDENT || !featureFlags.student_lecturer_assessment) {
        setPendingEvaluationCount(0);
        return;
      }

      try {
        const [assessmentConfig, activeAcademicConfig, mounted, registrations, assessments] = await Promise.all([
          fetchAssessmentConfig(),
          fetchAcademicConfig(),
          fetchMountedCourses(),
          fetchStudentRegistrations(user.id),
          fetchStudentAssessments(user.id),
        ]);

        if (!assessmentConfig?.isActive || !activeAcademicConfig) {
          setPendingEvaluationCount(0);
          return;
        }

        const registeredMountIds = new Set(
          registrations
            .filter(r => {
              const status = (r as any).status || (r as any).registrationStatus;
              return !status || status === 'REGISTERED' || status === 'PAID';
            })
            .map(r => String((r as any).mountId || (r as any).courseId))
        );
        const submittedIds = new Set(assessments.map(a => String(a.courseId)));
        const activeRegisteredMountIds = new Set(
          mounted.raw
            .filter(m =>
              registeredMountIds.has(String(m.mountId || '')) &&
              academicYearStart(m.academicYear) === academicYearStart(activeAcademicConfig.academicYear) &&
              String(m.semester) === String(activeAcademicConfig.semester)
            )
            .map(m => String(m.mountId))
        );

        setPendingEvaluationCount([...activeRegisteredMountIds].filter(id => !submittedIds.has(id)).length);
      } catch (error) {
        console.error('Failed to load pending tutor evaluations for notice board', error);
        setPendingEvaluationCount(0);
      }
    };

    loadPendingEvaluations();
  }, [user, featureFlags.student_lecturer_assessment]);

  // Sync department when user loads
  useEffect(() => {
    if (user?.department) {
        setFormData(prev => ({ ...prev, department: user.department || '' }));
    }
  }, [user]);

  const handlePostAnnouncement = async (e: React.FormEvent) => {
      e.preventDefault();

      if (!user) {
          showToast('You must be logged in to post.', 'warning');
          return;
      }

      const v = validate(announcementSchema, formData);
      if (!v.success) { showToast((v as { success: false; error: string }).error, 'error'); return; }
      const safe = v.data;

      // Check if user is valid before creating object
      const safeUserName = user.name || 'Unknown';
      const safeUserRole = user.role || UserRole.TUTOR; // Fallback to avoid null role

      const newAnnouncement: Announcement = {
          id: `not_${Date.now()}`,
          title: safe.title,
          content: safe.content,
          authorName: safeUserName,
          authorRole: safeUserRole,
          datePosted: new Date().toISOString(),
          priority: formData.priority,
          audience: formData.audience,
          department: formData.department
      };

      try {
          await createAnnouncement(newAnnouncement);
          setAnnouncements([newAnnouncement, ...announcements]);
          setShowCreateModal(false);
          
          // Reset form
          setFormData({
              title: '',
              content: '',
              audience: AnnouncementAudience.ALL,
              priority: AnnouncementPriority.NORMAL,
              department: user.department || ''
          });
          setAiPrompt('');
      } catch (error) {
          showToast('Failed to post announcement.', 'error');
          console.error(error);
      }
  };

  const handleAiDraft = async () => {
      if (!aiPrompt.trim()) return;
      setIsDrafting(true);
      setAiDraftError(null);
      try {
          const result = await draftAnnouncement(aiPrompt, aiTone, user?.role || 'Staff', formData.audience);
          setFormData(prev => ({
              ...prev,
              title: result.title,
              content: result.body
          }));
      } catch (error) {
          setAiDraftError("Failed to generate draft. Please try again.");
      } finally {
          setIsDrafting(false);
      }
  };

  const handleDelete = (id: string) => {
      if (!id) return;
      setPendingAction(() => async () => {
          const previousAnnouncements = [...announcements];
          setAnnouncements(prev => prev.filter(a => a.id !== id));
          try {
              await deleteAnnouncementService(id);
          } catch (error) {
              console.error("Delete failed", error);
              showToast('Failed to delete announcement from server. Restoring...', 'error');
              setAnnouncements(previousAnnouncements);
          }
      });
      setConfirmConfig({ title: 'Delete Announcement', message: 'Are you sure you want to permanently delete this announcement?', variant: 'danger' });
  };

  const getPriorityBadge = (priority: AnnouncementPriority) => {
      switch(priority) {
          case AnnouncementPriority.URGENT: return 'bg-red-100 text-red-700 border-red-200 animate-pulse';
          case AnnouncementPriority.HIGH: return 'bg-amber-100 text-amber-700 border-amber-200';
          default: return 'bg-blue-50 text-blue-700 border-blue-100';
      }
  };

  // Ensure 'user' exists before checking role to avoid crash
  const canCreate = !!user && user.role !== UserRole.STUDENT;

  return (
    <div className="space-y-6 pb-20">
      <PageHeader
        title="Notice Board"
        subtitle="Latest updates, news, and urgent alerts."
        icon="fa-solid fa-bullhorn"
        actions={
          canCreate ? (
            <Button icon="fa-solid fa-bullhorn" onClick={() => setShowCreateModal(true)} className="shadow-lg shadow-brand-500/30">
              Post Announcement
            </Button>
          ) : undefined
        }
      />

      <div className="grid grid-cols-1 lg:grid-cols-3 gap-6">
          {/* Main Feed */}
          <div className="lg:col-span-2 space-y-4">
              {/* Pinned System Notice: Tutor Evaluation */}
              {user?.role === UserRole.STUDENT && featureFlags.student_lecturer_assessment && pendingEvaluationCount > 0 && (
                  <div className="flex items-center gap-4 p-4 bg-amber-50 dark:bg-amber-900/20 border-2 border-amber-300 dark:border-amber-700 rounded-xl shadow-sm">
                      <div className="flex-shrink-0 w-10 h-10 bg-amber-100 dark:bg-amber-800/40 rounded-xl flex items-center justify-center text-amber-600 dark:text-amber-400">
                          <i className="fa-solid fa-star text-lg"></i>
                      </div>
                      <div className="flex-1 min-w-0">
                          <div className="flex items-center gap-2 mb-0.5">
                              <span className="text-[10px] font-black text-amber-600 dark:text-amber-400 uppercase tracking-widest">System Notice</span>
                              <span className="w-1.5 h-1.5 rounded-full bg-amber-500 animate-pulse"></span>
                          </div>
                          <p className="text-sm font-bold text-amber-900 dark:text-amber-200">
                              {pendingEvaluationCount} tutor evaluation{pendingEvaluationCount === 1 ? '' : 's'} pending — rate your tutors to view your results.
                          </p>
                      </div>
                      <Link
                          to="/evaluation"
                          className="flex-shrink-0 px-4 py-2 bg-amber-500 hover:bg-amber-600 text-white text-xs font-bold rounded-lg transition-colors"
                      >
                          Rate Now
                      </Link>
                  </div>
              )}
              {isLoading ? (
                  <div className="p-12 text-center">
                      <i className="fa-solid fa-circle-notch fa-spin text-brand-600 text-2xl"></i>
                  </div>
              ) : announcements.length === 0 ? (
                  <Card className="border-dashed border-slate-300 dark:border-slate-700">
                      <EmptyState
                          icon="fa-solid fa-bullhorn"
                          title="No announcements yet"
                          description="Check back later for updates."
                      />
                  </Card>
              ) : filtered.length === 0 ? (
                  <Card className="border-dashed border-slate-300 dark:border-slate-700">
                      <EmptyState
                          icon="fa-solid fa-filter"
                          title="No matching announcements"
                          description="No announcements match this filter."
                          actionLabel="Show all"
                          onAction={() => setFilterMode('all')}
                      />
                  </Card>
              ) : (
                  filtered.map(item => (
                      <Card key={item.id} className="p-6 relative group animate-slide-up">
                          <div className="flex justify-between items-start mb-3">
                              <div className="flex items-center gap-2">
                                  <Badge
                                      variant={item.priority === AnnouncementPriority.URGENT ? 'danger' : item.priority === AnnouncementPriority.HIGH ? 'warning' : 'info'}
                                      size="sm"
                                      className={item.priority === AnnouncementPriority.URGENT ? 'animate-pulse uppercase tracking-wide' : 'uppercase tracking-wide'}
                                  >
                                      {item.priority}
                                  </Badge>
                                  {item.audience !== AnnouncementAudience.ALL && (
                                      <Badge variant="neutral" size="sm" className="uppercase tracking-wide">
                                          {item.audience}
                                      </Badge>
                                  )}
                              </div>
                              <span className="text-xs text-slate-400">
                                  {new Date(item.datePosted).toLocaleDateString('en-GB', { weekday: 'short', month: 'short', day: 'numeric' })}
                              </span>
                          </div>
                          
                          <h3 className="text-xl font-bold text-slate-900 dark:text-white mb-2">{item.title}</h3>
                          <div className="prose dark:prose-invert max-w-none text-sm text-slate-600 dark:text-slate-300 mb-4 whitespace-pre-line">
                              {item.content || ''}
                          </div>

                          <div className="flex items-center justify-between pt-4 border-t border-slate-50 dark:border-slate-700">
                              <div className="flex items-center gap-2">
                                  <div className="w-6 h-6 rounded-full bg-slate-200 dark:bg-slate-700 flex items-center justify-center text-[10px] font-bold text-slate-500">
                                      {(item.authorName || '?').charAt(0)}
                                  </div>
                                  <div>
                                      <p className="text-xs font-bold text-slate-900 dark:text-white">{item.authorName}</p>
                                      <p className="text-[10px] text-slate-500 uppercase">{item.authorRole}</p>
                                  </div>
                              </div>
                              {canCreate && (
                                  <Button
                                      variant="ghost"
                                      size="sm"
                                      icon="fa-solid fa-trash"
                                      onClick={() => handleDelete(item.id)}
                                      title="Delete Announcement"
                                      className="text-slate-400 hover:text-red-500 hover:bg-red-50"
                                  />
                              )}
                          </div>
                      </Card>
                  ))
              )}
          </div>

          {/* Sidebar / Filters (Static for now) */}
          <div className="space-y-6">
              <div className="bg-brand-600 rounded-xl p-6 text-white shadow-lg relative overflow-hidden">
                  <i className="fa-solid fa-bell absolute -right-6 -bottom-6 text-9xl text-white opacity-10 rotate-12"></i>
                  <h3 className="font-bold text-lg mb-2 relative z-10">Stay Updated</h3>
                  <p className="text-brand-100 text-sm mb-4 relative z-10">
                      Check this board daily for important academic updates, exam schedules, and department news.
                  </p>
                  <div className="flex gap-2 relative z-10">
                      <div className="px-3 py-1 rounded bg-white/20 backdrop-blur text-xs font-bold">
                          {announcements.length} Total
                      </div>
                      <div className="px-3 py-1 rounded bg-white/20 backdrop-blur text-xs font-bold">
                          {announcements.filter(a => a.priority === AnnouncementPriority.URGENT).length} Urgent
                      </div>
                  </div>
              </div>

              <Card padding="sm">
                  <h4 className="font-bold text-slate-900 dark:text-white mb-3 text-sm">Filter Feed</h4>
                  <div className="space-y-2">
                      {(['all', 'department', 'urgent'] as const).map(mode => (
                          <Button
                              key={mode}
                              variant={filterMode === mode ? 'secondary' : 'ghost'}
                              size="sm"
                              fullWidth
                              onClick={() => setFilterMode(mode)}
                              className={`justify-start ${filterMode === mode ? 'text-brand-600 dark:text-brand-400' : ''}`}
                          >
                              {mode === 'all' ? 'All Updates' : mode === 'department' ? 'My Department' : 'Urgent Only'}
                          </Button>
                      ))}
                  </div>
              </Card>
          </div>
      </div>

      {/* CREATE MODAL */}
      <Modal
          isOpen={showCreateModal}
          onClose={() => setShowCreateModal(false)}
          title="New Announcement"
          size="xl"
          footer={
              <>
                  <Button variant="secondary" onClick={() => setShowCreateModal(false)}>
                      Cancel
                  </Button>
                  <Button type="submit" form="noticeForm">
                      Post Notice
                  </Button>
              </>
          }
      >
          {/* AI Drafter Section */}
          <div className="bg-gradient-to-r from-indigo-50 to-purple-50 dark:from-indigo-900/20 dark:to-purple-900/20 p-4 rounded-xl border border-indigo-100 dark:border-indigo-800 mb-6">
              <div className="flex items-center gap-2 mb-2">
                  <i className="fa-solid fa-wand-magic-sparkles text-indigo-600 dark:text-indigo-400"></i>
                  <h4 className="font-bold text-indigo-900 dark:text-indigo-300 text-sm">AI Magic Draft</h4>
              </div>
              <div className="flex gap-2 mb-2">
                  <input
                      type="text"
                      value={aiPrompt}
                      onChange={(e) => setAiPrompt(e.target.value)}
                      placeholder="E.g., 'Notify students about early closure on Friday due to sports'"
                      className="flex-1 px-3 py-2 rounded-lg border border-indigo-200 dark:border-indigo-800 bg-white dark:bg-slate-800 text-sm focus:ring-2 focus:ring-indigo-500 outline-none"
                  />
                  <select
                      value={aiTone}
                      onChange={(e) => setAiTone(e.target.value as 'FORMAL' | 'URGENT' | 'FRIENDLY' | 'STRICT')}
                      className="px-3 py-2 rounded-lg border border-indigo-200 dark:border-indigo-800 bg-white dark:bg-slate-800 text-sm text-slate-700 dark:text-slate-300"
                  >
                      <option value="FORMAL">Formal</option>
                      <option value="URGENT">Urgent</option>
                      <option value="FRIENDLY">Friendly</option>
                      <option value="STRICT">Strict</option>
                  </select>
              </div>
              <Button
                  fullWidth
                  loading={isDrafting}
                  disabled={isDrafting || !aiPrompt}
                  icon="fa-solid fa-pen-nib"
                  onClick={handleAiDraft}
                  className="bg-indigo-600 hover:bg-indigo-700 focus:ring-indigo-500 border-transparent"
              >
                  Generate Draft
              </Button>
              {aiDraftError && (
                  <p className="text-xs text-red-600 dark:text-red-400 mt-1">{aiDraftError}</p>
              )}
          </div>

          <div className="border-t border-slate-100 dark:border-slate-800 mb-6"></div>

          <form id="noticeForm" onSubmit={handlePostAnnouncement} className="space-y-4">
              <div className="grid grid-cols-2 gap-4">
                  <div>
                      <label className="block text-xs font-bold text-slate-500 uppercase mb-1">Audience</label>
                      <select
                          value={formData.audience}
                          onChange={(e) => setFormData({...formData, audience: e.target.value as AnnouncementAudience})}
                          className="w-full px-3 py-2 rounded-lg border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-800 dark:text-white"
                      >
                          {Object.values(AnnouncementAudience).map(a => <option key={a} value={a}>{a}</option>)}
                      </select>
                  </div>
                  <div>
                      <label className="block text-xs font-bold text-slate-500 uppercase mb-1">Priority</label>
                      <select
                          value={formData.priority}
                          onChange={(e) => setFormData({...formData, priority: e.target.value as AnnouncementPriority})}
                          className="w-full px-3 py-2 rounded-lg border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-800 dark:text-white"
                      >
                          {Object.values(AnnouncementPriority).map(p => <option key={p} value={p}>{p}</option>)}
                      </select>
                  </div>
              </div>

              <div>
                  <label className="block text-sm font-medium text-slate-700 dark:text-slate-300 mb-1">Title</label>
                  <input
                      type="text"
                      required
                      value={formData.title}
                      onChange={(e) => setFormData({...formData, title: e.target.value})}
                      className="w-full px-3 py-2 rounded-lg border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-800 dark:text-white focus:ring-2 focus:ring-brand-500 outline-none"
                  />
              </div>

              <div>
                  <label className="block text-sm font-medium text-slate-700 dark:text-slate-300 mb-1">Content</label>
                  <textarea
                      required
                      rows={6}
                      value={formData.content}
                      onChange={(e) => setFormData({...formData, content: e.target.value})}
                      className="w-full px-3 py-2 rounded-lg border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-800 dark:text-white focus:ring-2 focus:ring-brand-500 outline-none"
                  />
              </div>
          </form>
      </Modal>
      <ConfirmDialog
        isOpen={!!confirmConfig}
        onConfirm={() => { pendingAction?.(); setPendingAction(null); setConfirmConfig(null); }}
        onCancel={() => { setPendingAction(null); setConfirmConfig(null); }}
        title={confirmConfig?.title || ''}
        message={confirmConfig?.message || ''}
        variant={confirmConfig?.variant || 'danger'}
        confirmLabel="Delete"
      />
    </div>
  );
};

export default Announcements;
