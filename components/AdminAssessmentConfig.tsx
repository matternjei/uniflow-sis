
import React, { useState, useEffect } from 'react';
import { AssessmentQuestion, AssessmentQuestionType } from '../types';
import {
    fetchAssessmentConfig,
    toggleAssessmentStatus,
    addAssessmentQuestion, 
    deleteAssessmentQuestion, 
    updateAssessmentQuestion,
    seedAssessmentQuestions
} from '../services/dataService';
import { useToast } from './Toast';
import { ConfirmDialog, HelpHint } from './ui';
import { extractErrorMessage } from '../utils/errorMessages';

const AdminAssessmentConfig: React.FC = () => {
  const { showToast } = useToast();
  const [isActive, setIsActive] = useState(false);
  const [questions, setQuestions] = useState<AssessmentQuestion[]>([]);
  const [loading, setLoading] = useState(true);
  
  // Modal States
  const [showModal, setShowModal] = useState(false); // For Add/Edit
  const [showSeedConfirm, setShowSeedConfirm] = useState(false); // For Reset Confirmation
  
  const [editingQuestion, setEditingQuestion] = useState<AssessmentQuestion | null>(null);

  // Confirm dialog
  const [pendingAction, setPendingAction] = useState<(() => void) | null>(null);
  const [confirmConfig, setConfirmConfig] = useState<{title: string; message: string; variant: 'danger' | 'warning' | 'info'} | null>(null);
  
  // Form State
  const [formData, setFormData] = useState({
      text: '',
      type: 'RATING_5_STAR' as AssessmentQuestionType,
      category: '',
      order: 0
  });

  const loadData = async () => {
      try {
          const config = await fetchAssessmentConfig();
          if (config) {
              setIsActive(config.isActive);
              setQuestions(config.questions);
          }
      } catch (error) {
          console.error("Failed to load config", error);
      } finally {
          setLoading(false);
      }
  };

  useEffect(() => {
      loadData();
  }, []);

  const handleToggle = async (checked: boolean) => {
      setIsActive(checked); // Optimistic update
      try {
          await toggleAssessmentStatus(checked);
      } catch (e) {
          setIsActive(!checked); // Revert on failure
          showToast("Failed to update status.", 'error');
      }
  };

  const handleDelete = (id: string) => {
      setPendingAction(() => async () => {
          try {
              await deleteAssessmentQuestion(id);
              setQuestions(prev => prev.filter(q => q.id !== id));
          } catch (e) {
              showToast("Failed to delete question.", 'error');
          }
      });
      setConfirmConfig({
          title: 'Delete Question',
          message: 'Delete this question?',
          variant: 'danger',
      });
  };

  // --- SEEDING LOGIC REPLACEMENT ---
  const handleSeedClick = () => {
      setShowSeedConfirm(true);
  };

  const executeSeed = async () => {
      setShowSeedConfirm(false);
      setLoading(true);
      try {
          await seedAssessmentQuestions();
          await loadData(); 
          showToast("Success! Database updated to the NMC Standard (21 evaluation criteria).", 'success');
      } catch (e) {
          console.error("Seed failed:", e);
          showToast(extractErrorMessage(e, 'Failed to seed assessment questions. Please contact IT support.'), 'error');
      } finally {
          setLoading(false);
      }
  };
  // -------------------------------

  const openAddModal = () => {
      setEditingQuestion(null);
      setFormData({ text: '', type: 'RATING_5_STAR', category: '', order: questions.length + 1 });
      setShowModal(true);
  };

  const openEditModal = (q: AssessmentQuestion) => {
      setEditingQuestion(q);
      setFormData({ text: q.text, type: q.type, category: q.category, order: q.order || 0 });
      setShowModal(true);
  };

  const handleSaveQuestion = async (e: React.FormEvent) => {
      e.preventDefault();
      
      const payload: AssessmentQuestion = {
          id: editingQuestion ? editingQuestion.id : `q_${Date.now()}`,
          text: formData.text,
          type: formData.type,
          category: formData.category,
          order: Number(formData.order)
      };

      try {
          if (editingQuestion) {
              await updateAssessmentQuestion(payload);
              setQuestions(prev => prev.map(q => q.id === payload.id ? payload : q));
          } else {
              await addAssessmentQuestion(payload);
              setQuestions(prev => [...prev, payload]);
          }
          setShowModal(false);
      } catch (error) {
          showToast("Failed to save question.", 'error');
      }
  };

  if (loading) return (
      <div className="p-12 text-center text-slate-500">
          <i className="fa-solid fa-circle-notch fa-spin text-3xl mb-4 text-brand-600"></i>
          <p>Processing Database Update...</p>
      </div>
  );

  const isCompliant = questions.length === 21;

  return (
    <div className="space-y-5">
      {/* SECTION A: STATUS CONTROL */}
      <div className="bg-white/95 dark:bg-slate-800 p-5 rounded-[24px] border border-[#bec9c5]/70 dark:border-slate-700 shadow-soft flex flex-col md:flex-row justify-between items-center gap-4">
          <div>
              <h3 className="text-lg font-bold text-slate-900 dark:text-white inline-flex items-center gap-2">
                  Global Assessment Gate
                  <HelpHint content="When enabled, students are blocked from viewing academic results until they complete evaluations for all registered courses." />
              </h3>
              <p className="text-sm text-slate-500 max-w-md mt-1">
                  Tutor-evaluation enforcement before students can view results.
              </p>
          </div>
          
          <div className="flex items-center gap-4 bg-[#f1f8f7] dark:bg-slate-900/60 p-4 rounded-xl border border-[#bec9c5]/70 dark:border-slate-700">
              <div className={`text-right ${isActive ? 'opacity-100' : 'opacity-50'}`}>
                  <p className="text-xs font-bold uppercase tracking-wider text-slate-400">Current Status</p>
                  <p className={`font-bold ${isActive ? 'text-emerald-600' : 'text-slate-500'}`}>
                      {isActive ? 'ACTIVE (ENFORCED)' : 'DISABLED'}
                  </p>
              </div>
              <label className="relative inline-flex items-center cursor-pointer">
                  <input 
                      type="checkbox" 
                      className="sr-only peer" 
                      checked={isActive}
                      onChange={(e) => handleToggle(e.target.checked)}
                  />
                  <div className="w-14 h-7 bg-slate-200 peer-focus:outline-none rounded-full peer dark:bg-slate-700 peer-checked:after:translate-x-full peer-checked:after:border-white after:content-[''] after:absolute after:top-0.5 after:left-[4px] after:bg-white after:border-gray-300 after:border after:rounded-full after:h-6 after:w-6 after:transition-all peer-checked:bg-emerald-500"></div>
              </label>
          </div>
      </div>

      {/* COMPLIANCE WARNING */}
      {!isCompliant && (
          <div className="bg-amber-50 dark:bg-amber-900/20 border-l-4 border-amber-500 p-4 rounded-r-xl flex items-start gap-4 animate-pulse">
              <div className="text-amber-500 mt-1"><i className="fa-solid fa-triangle-exclamation text-xl"></i></div>
              <div className="flex-1">
                  <h4 className="font-bold text-amber-800 dark:text-amber-400">Standard Non-Compliance Detected</h4>
                  <p className="text-sm text-amber-700 dark:text-amber-300 mt-1">
                      The database currently has <strong>{questions.length}</strong> questions. The NMC-aligned standard requires <strong>21</strong> evaluation criteria across 5 domains (20 rating items + 1 overall feedback).
                      Students may be seeing incorrect or outdated evaluation forms.
                  </p>
                  <button
                      onClick={handleSeedClick}
                      className="mt-3 px-4 py-2 bg-amber-600 hover:bg-amber-700 text-white text-sm font-bold rounded-lg shadow-sm transition"
                  >
                      Fix Now: Reset to NMC Standard (21)
                  </button>
              </div>
          </div>
      )}

      {/* SECTION B: QUESTION MANAGER */}
      <div>
          <div className="flex flex-col md:flex-row justify-between items-end md:items-center mb-4 gap-4">
              <div>
                <h3 className="text-lg font-bold text-slate-900 dark:text-white inline-flex items-center gap-2">
                  Evaluation Questions ({questions.length})
                  <HelpHint content="The survey shown to students after each course. Questions are sorted by Display Order. RATING_5_STAR items contribute to tutor effectiveness scores; TEXT items are stored verbatim for HOD review." />
                </h3>
                <p className="text-xs text-slate-500">Manage the survey content presented to students.</p>
              </div>
              <div className="flex gap-2 items-center">
                  <button
                      type="button"
                      onClick={handleSeedClick}
                      className="px-4 py-2 bg-slate-100 text-slate-600 dark:bg-slate-700 dark:text-slate-300 rounded-lg hover:bg-slate-200 dark:hover:bg-slate-600 text-xs font-bold uppercase tracking-wider transition"
                  >
                      <i className="fa-solid fa-rotate mr-2"></i> Reset Defaults
                  </button>
                  <HelpHint content="Deletes every custom question and reloads the 21-item NMC standard. Destructive — confirms before running." />
                  <button 
                      type="button"
                      onClick={openAddModal}
                      className="px-4 py-2 bg-brand-600 text-white rounded-lg hover:bg-brand-700 text-sm font-bold shadow-sm flex items-center gap-2"
                  >
                      <i className="fa-solid fa-plus"></i> Add Custom
                  </button>
              </div>
          </div>

          <div className="space-y-3">
              {questions.length === 0 ? (
                  <div className="p-12 text-center bg-white dark:bg-slate-800 rounded-xl border border-dashed border-slate-300 dark:border-slate-700 text-slate-500">
                      <i className="fa-solid fa-clipboard-question text-4xl mb-3 text-slate-300"></i>
                      <p>No questions configured.</p>
                      <button onClick={handleSeedClick} className="text-brand-600 font-bold hover:underline mt-2">Load Default Set</button>
                  </div>
              ) : (
                  questions
                    .sort((a, b) => (a.order || 0) - (b.order || 0))
                    .map((q) => (
                      <div key={q.id} className="group bg-white dark:bg-slate-800 p-4 rounded-xl border border-slate-200 dark:border-slate-700 shadow-sm flex items-center justify-between hover:shadow-md transition-shadow">
                          <div className="flex items-center gap-4">
                              <span className="w-8 h-8 rounded-full bg-slate-100 dark:bg-slate-700 flex items-center justify-center text-xs font-bold text-slate-500 flex-shrink-0">
                                  {q.order}
                              </span>
                              <div>
                                  <p className="font-bold text-slate-900 dark:text-white text-sm">{q.text}</p>
                                  <div className="flex gap-2 mt-1">
                                      <span className="text-[10px] uppercase font-bold bg-slate-100 dark:bg-slate-700 text-slate-500 px-2 py-0.5 rounded border border-slate-200 dark:border-slate-600">
                                          {q.category}
                                      </span>
                                      <span className={`text-[10px] uppercase font-bold px-2 py-0.5 rounded border ${
                                          q.type === 'RATING_5_STAR' 
                                          ? 'bg-blue-50 dark:bg-blue-900/20 text-blue-600 dark:text-blue-300 border-blue-100 dark:border-blue-900' 
                                          : 'bg-purple-50 dark:bg-purple-900/20 text-purple-600 dark:text-purple-300 border-purple-100 dark:border-purple-900'
                                      }`}>
                                          {q.type === 'RATING_5_STAR' ? '5-Star Scale' : 'Text Input'}
                                      </span>
                                  </div>
                              </div>
                          </div>
                          <div className="flex gap-2 opacity-0 group-hover:opacity-100 transition-opacity">
                              <button 
                                  onClick={() => openEditModal(q)}
                                  className="p-2 text-slate-400 hover:text-brand-600 transition-colors"
                              >
                                  <i className="fa-solid fa-pen"></i>
                              </button>
                              <button 
                                  onClick={() => handleDelete(q.id)}
                                  className="p-2 text-slate-400 hover:text-red-500 transition-colors"
                              >
                                  <i className="fa-solid fa-trash"></i>
                              </button>
                          </div>
                      </div>
                  ))
              )}
          </div>
      </div>

      {/* CONFIRM SEED MODAL */}
      {showSeedConfirm && (
          <div className="fixed inset-0 z-50 flex items-center justify-center p-4 animate-fade-in">
              <div className="absolute inset-0 bg-black/70 backdrop-blur-sm" onClick={() => setShowSeedConfirm(false)} />
              <div className="relative bg-white dark:bg-slate-900 rounded-2xl w-full max-w-md shadow-2xl p-6 border-2 border-red-500 animate-zoom-in">
                  <div className="flex flex-col items-center text-center">
                      <div className="w-16 h-16 rounded-full bg-red-100 dark:bg-red-900/30 text-red-600 dark:text-red-500 flex items-center justify-center mb-4">
                          <i className="fa-solid fa-database text-3xl"></i>
                      </div>
                      <h3 className="text-xl font-bold text-red-600 dark:text-red-500 mb-2">Reset to NMC Standard?</h3>
                      <p className="text-slate-600 dark:text-slate-300 text-sm mb-6">
                          You are about to <span className="font-bold">DELETE ALL</span> existing custom questions.
                          The database will be repopulated with 21 NMC-aligned evaluation criteria across 5 domains.
                          <br/><br/>
                          This action cannot be undone.
                      </p>
                      
                      <div className="flex gap-3 w-full">
                          <button 
                              onClick={() => setShowSeedConfirm(false)}
                              className="flex-1 py-3 bg-slate-200 dark:bg-slate-700 text-slate-700 dark:text-slate-300 rounded-lg font-bold hover:bg-slate-300 dark:hover:bg-slate-600 transition"
                          >
                              Cancel
                          </button>
                          <button 
                              onClick={executeSeed}
                              className="flex-1 py-3 bg-red-600 text-white rounded-lg font-bold hover:bg-red-700 transition shadow-lg flex items-center justify-center gap-2"
                          >
                              Yes, Reset Database
                          </button>
                      </div>
                  </div>
              </div>
          </div>
      )}

      {/* ADD/EDIT MODAL */}
      {showModal && (
          <div className="fixed inset-0 z-50 flex items-center justify-center p-4 animate-fade-in">
              <div className="absolute inset-0 bg-black/60 backdrop-blur-sm" onClick={() => setShowModal(false)} />
              <div className="relative bg-white dark:bg-slate-900 rounded-2xl w-full max-w-lg shadow-2xl p-6 animate-zoom-in">
                  <h3 className="text-lg font-bold text-slate-900 dark:text-white mb-4">
                      {editingQuestion ? 'Edit Question' : 'Add New Question'}
                  </h3>

                  <form onSubmit={handleSaveQuestion} className="space-y-4">
                      <div>
                          <label className="block text-xs font-bold text-slate-500 uppercase mb-1">Question Text</label>
                          <input
                              type="text"
                              required
                              className="w-full p-3 rounded-lg border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-800 text-slate-900 dark:text-white focus:ring-2 focus:ring-brand-500 outline-none"
                              value={formData.text}
                              onChange={(e) => setFormData({...formData, text: e.target.value})}
                              placeholder="e.g. Was the tutor punctual?"
                          />
                      </div>

                      <div className="grid grid-cols-2 gap-4">
                          <div>
                              <label className="block text-xs font-bold text-slate-500 uppercase mb-1">Category</label>
                              <input
                                  type="text"
                                  required
                                  className="w-full p-3 rounded-lg border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-800 text-slate-900 dark:text-white focus:ring-2 focus:ring-brand-500 outline-none"
                                  value={formData.category}
                                  onChange={(e) => setFormData({...formData, category: e.target.value})}
                                  placeholder="e.g. Performance"
                              />
                          </div>
                          <div>
                              <label className="block text-xs font-bold text-slate-500 uppercase mb-1">Display Order</label>
                              <input
                                  type="number"
                                  required
                                  className="w-full p-3 rounded-lg border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-800 text-slate-900 dark:text-white focus:ring-2 focus:ring-brand-500 outline-none"
                                  value={formData.order}
                                  onChange={(e) => setFormData({...formData, order: parseInt(e.target.value)})}
                              />
                          </div>
                      </div>

                      <div>
                          <label className="block text-xs font-bold text-slate-500 uppercase mb-1">Response Type</label>
                          <select
                              className="w-full p-3 rounded-lg border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-800 text-slate-900 dark:text-white focus:ring-2 focus:ring-brand-500 outline-none"
                              value={formData.type}
                              onChange={(e) => setFormData({...formData, type: e.target.value as AssessmentQuestionType})}
                          >
                              <option value="RATING_5_STAR">5-Star Rating (1-5)</option>
                              <option value="TEXT">Open Text Input</option>
                          </select>
                      </div>

                      <div className="flex justify-end gap-3 mt-6">
                          <button
                              type="button"
                              onClick={() => setShowModal(false)}
                              className="px-4 py-2 text-slate-600 dark:text-slate-300 hover:bg-slate-100 dark:hover:bg-slate-800 rounded-lg font-medium transition"
                          >
                              Cancel
                          </button>
                          <button
                              type="submit"
                              className="px-6 py-2 bg-brand-600 text-white rounded-lg font-bold hover:bg-brand-700 shadow-sm transition"
                          >
                              Save Question
                          </button>
                      </div>
                  </form>
              </div>
          </div>
      )}

      <ConfirmDialog
        isOpen={!!confirmConfig}
        onConfirm={() => { pendingAction?.(); setPendingAction(null); setConfirmConfig(null); }}
        onCancel={() => { setPendingAction(null); setConfirmConfig(null); }}
        title={confirmConfig?.title || ''}
        message={confirmConfig?.message || ''}
        variant={confirmConfig?.variant || 'danger'}
        confirmLabel="Confirm"
      />
    </div>
  );
};

export default AdminAssessmentConfig;
