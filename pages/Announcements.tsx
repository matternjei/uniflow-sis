
import React, { useState, useEffect, useMemo } from 'react';
import { useAuth } from '../context/AuthContext';
import { useToast } from '../components/Toast';
import { Announcement, AnnouncementPriority, AnnouncementAudience, UserRole } from '../types';
import { draftAnnouncement } from '../services/geminiService';
import { fetchAnnouncements, createAnnouncement, deleteAnnouncement as deleteAnnouncementService } from '../services/firebaseService';

const Announcements: React.FC = () => {
  const { user } = useAuth();
  const { showToast } = useToast();
  const [announcements, setAnnouncements] = useState<Announcement[]>([]);
  const [showCreateModal, setShowCreateModal] = useState(false);
  const [isLoading, setIsLoading] = useState(true);
  const [filterMode, setFilterMode] = useState<'all' | 'department' | 'urgent'>('all');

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

      // Check if user is valid before creating object
      const safeUserName = user.name || 'Unknown';
      const safeUserRole = user.role || UserRole.TUTOR; // Fallback to avoid null role

      const newAnnouncement: Announcement = {
          id: `not_${Date.now()}`,
          title: formData.title,
          content: formData.content,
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

  const handleDelete = async (id: string) => {
      if (!id) return;
      if (window.confirm("Are you sure you want to permanently delete this announcement?")) {
          // Optimistic update: Remove from UI immediately
          const previousAnnouncements = [...announcements];
          setAnnouncements(prev => prev.filter(a => a.id !== id));

          try {
              await deleteAnnouncementService(id);
          } catch (error) {
              console.error("Delete failed", error);
              showToast('Failed to delete announcement from server. Restoring...', 'error');
              // Rollback UI
              setAnnouncements(previousAnnouncements);
          }
      }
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
      <div className="flex flex-col md:flex-row md:items-center justify-between gap-4">
        <div>
          <h1 className="text-2xl font-bold text-slate-900 dark:text-white">Notice Board</h1>
          <p className="text-slate-500">Latest updates, news, and urgent alerts.</p>
        </div>
        {canCreate && (
            <button 
                onClick={() => setShowCreateModal(true)}
                className="px-6 py-2.5 bg-brand-600 text-white rounded-lg hover:bg-brand-700 transition shadow-lg shadow-brand-500/30 flex items-center gap-2 font-medium"
            >
                <i className="fa-solid fa-bullhorn"></i>
                <span>Post Announcement</span>
            </button>
        )}
      </div>

      <div className="grid grid-cols-1 lg:grid-cols-3 gap-6">
          {/* Main Feed */}
          <div className="lg:col-span-2 space-y-4">
              {isLoading ? (
                  <div className="p-12 text-center">
                      <i className="fa-solid fa-circle-notch fa-spin text-brand-600 text-2xl"></i>
                  </div>
              ) : announcements.length === 0 ? (
                  <div className="p-12 text-center bg-white dark:bg-slate-800 rounded-xl border border-dashed border-slate-300 dark:border-slate-700">
                      <p className="text-slate-500">No announcements yet.</p>
                  </div>
              ) : filtered.length === 0 ? (
                  <div className="p-12 text-center bg-white dark:bg-slate-800 rounded-xl border border-dashed border-slate-300 dark:border-slate-700">
                      <i className="fa-solid fa-filter text-2xl text-slate-300 mb-3 block"></i>
                      <p className="text-slate-500">No announcements match this filter.</p>
                      <button onClick={() => setFilterMode('all')} className="mt-2 text-xs text-brand-600 hover:text-brand-700 font-medium">Show all</button>
                  </div>
              ) : (
                  filtered.map(item => (
                      <div key={item.id} className="bg-white dark:bg-slate-800 p-6 rounded-xl border border-slate-100 dark:border-slate-700 shadow-sm relative group transition-all hover:shadow-md animate-slide-up">
                          <div className="flex justify-between items-start mb-3">
                              <div className="flex items-center gap-2">
                                  <span className={`text-[10px] font-bold px-2 py-0.5 rounded border uppercase tracking-wide ${getPriorityBadge(item.priority)}`}>
                                      {item.priority}
                                  </span>
                                  {item.audience !== AnnouncementAudience.ALL && (
                                      <span className="text-[10px] font-bold px-2 py-0.5 rounded bg-slate-100 dark:bg-slate-700 text-slate-600 dark:text-slate-300 uppercase tracking-wide">
                                          {item.audience}
                                      </span>
                                  )}
                              </div>
                              <span className="text-xs text-slate-400">
                                  {new Date(item.datePosted).toLocaleDateString('en-GB', { weekday: 'short', month: 'short', day: 'numeric' })}
                              </span>
                          </div>
                          
                          <h3 className="text-xl font-bold text-slate-900 dark:text-white mb-2">{item.title}</h3>
                          <div className="prose dark:prose-invert max-w-none text-sm text-slate-600 dark:text-slate-300 mb-4">
                              <div dangerouslySetInnerHTML={{ __html: (item.content || '').replace(/\n/g, '<br/>') }} />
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
                                  <button 
                                      onClick={() => handleDelete(item.id)}
                                      className="p-2 text-slate-400 hover:text-red-500 hover:bg-red-50 rounded-full transition-all"
                                      title="Delete Announcement"
                                  >
                                      <i className="fa-solid fa-trash"></i>
                                  </button>
                              )}
                          </div>
                      </div>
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

              <div className="bg-white dark:bg-slate-800 rounded-xl border border-slate-100 dark:border-slate-700 p-4">
                  <h4 className="font-bold text-slate-900 dark:text-white mb-3 text-sm">Filter Feed</h4>
                  <div className="space-y-2">
                      {(['all', 'department', 'urgent'] as const).map(mode => (
                          <button
                              key={mode}
                              onClick={() => setFilterMode(mode)}
                              className={`w-full text-left px-3 py-2 rounded-lg text-sm font-medium transition-colors ${
                                  filterMode === mode
                                      ? 'bg-slate-50 dark:bg-slate-700 text-brand-600 dark:text-brand-400'
                                      : 'text-slate-600 dark:text-slate-400 hover:bg-slate-50 dark:hover:bg-slate-700'
                              }`}
                          >
                              {mode === 'all' ? 'All Updates' : mode === 'department' ? 'My Department' : 'Urgent Only'}
                          </button>
                      ))}
                  </div>
              </div>
          </div>
      </div>

      {/* CREATE MODAL */}
      {showCreateModal && (
          <div className="fixed inset-0 z-50 flex items-center justify-center p-4 animate-fade-in">
              <div className="absolute inset-0 bg-black/60 backdrop-blur-sm" onClick={() => setShowCreateModal(false)} />
              <div className="relative bg-white dark:bg-slate-900 rounded-2xl w-full max-w-2xl shadow-2xl overflow-hidden flex flex-col max-h-[90vh] animate-zoom-in">
                  <div className="px-6 py-4 border-b border-slate-100 dark:border-slate-800 flex justify-between items-center bg-slate-50 dark:bg-slate-900">
                      <h3 className="text-lg font-bold text-slate-900 dark:text-white">New Announcement</h3>
                      <button onClick={() => setShowCreateModal(false)} className="text-slate-400 hover:text-slate-600">
                          <i className="fa-solid fa-xmark text-xl"></i>
                      </button>
                  </div>

                  <div className="flex-1 overflow-y-auto p-6 space-y-6">
                      
                      {/* AI Drafter Section */}
                      <div className="bg-gradient-to-r from-indigo-50 to-purple-50 dark:from-indigo-900/20 dark:to-purple-900/20 p-4 rounded-xl border border-indigo-100 dark:border-indigo-800">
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
                          <button
                              onClick={handleAiDraft}
                              disabled={isDrafting || !aiPrompt}
                              className="w-full py-2 bg-indigo-600 hover:bg-indigo-700 text-white rounded-lg text-sm font-bold transition flex justify-center items-center gap-2 disabled:opacity-50"
                          >
                              {isDrafting ? <i className="fa-solid fa-spinner fa-spin"></i> : <i className="fa-solid fa-pen-nib"></i>}
                              Generate Draft
                          </button>
                          {aiDraftError && (
                              <p className="text-xs text-red-600 dark:text-red-400 mt-1">{aiDraftError}</p>
                          )}
                      </div>

                      <div className="border-t border-slate-100 dark:border-slate-800"></div>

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
                  </div>

                  <div className="px-6 py-4 border-t border-slate-100 dark:border-slate-800 flex gap-3 bg-white dark:bg-slate-900">
                      <button 
                          type="button" 
                          onClick={() => setShowCreateModal(false)}
                          className="flex-1 py-2 text-slate-600 bg-slate-100 hover:bg-slate-200 rounded-lg dark:bg-slate-800 dark:text-slate-300"
                      >
                          Cancel
                      </button>
                      <button 
                          type="submit"
                          form="noticeForm"
                          className="flex-1 py-2 text-white bg-brand-600 hover:bg-brand-700 rounded-lg shadow-lg"
                      >
                          Post Notice
                      </button>
                  </div>
              </div>
          </div>
      )}
    </div>
  );
};

export default Announcements;
