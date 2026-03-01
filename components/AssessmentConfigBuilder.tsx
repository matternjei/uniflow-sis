
import React, { useState, useEffect } from 'react';
import { AssessmentConfig, AssessmentQuestion, AssessmentQuestionType } from '../types';
import { fetchAssessmentConfig, saveAssessmentConfig } from '../services/firebaseService';
import { useToast } from './Toast';

const AssessmentConfigBuilder: React.FC = () => {
  const { showToast } = useToast();
  const [config, setConfig] = useState<AssessmentConfig>({
    isActive: false,
    semester: '1',
    questions: []
  });
  const [loading, setLoading] = useState(true);
  const [saving, setSaving] = useState(false);

  // New Question Form State
  const [newQuestionText, setNewQuestionText] = useState('');
  const [newQuestionType, setNewQuestionType] = useState<AssessmentQuestionType>('RATING_5_STAR');
  const [newQuestionCategory, setNewQuestionCategory] = useState('');

  useEffect(() => {
    const load = async () => {
      try {
        const data = await fetchAssessmentConfig();
        if (data) setConfig(data);
      } catch (error) {
        console.error("Failed to load assessment config", error);
      } finally {
        setLoading(false);
      }
    };
    load();
  }, []);

  const handleAddQuestion = () => {
    if (!newQuestionText.trim() || !newQuestionCategory.trim()) return;

    const newQuestion: AssessmentQuestion = {
      id: `q_${Date.now()}`,
      text: newQuestionText,
      type: newQuestionType,
      category: newQuestionCategory
    };

    setConfig(prev => ({
      ...prev,
      questions: [...prev.questions, newQuestion]
    }));

    // Reset Form
    setNewQuestionText('');
    setNewQuestionCategory('');
  };

  const handleDeleteQuestion = (id: string) => {
    setConfig(prev => ({
      ...prev,
      questions: prev.questions.filter(q => q.id !== id)
    }));
  };

  const handleSave = async () => {
    setSaving(true);
    try {
      await saveAssessmentConfig(config);
      showToast('Assessment configuration saved successfully!', 'success');
    } catch (error) {
      console.error("Failed to save", error);
      showToast('Failed to save configuration.', 'error');
    } finally {
      setSaving(false);
    }
  };

  if (loading) return <div className="p-8 text-center text-slate-500">Loading Configuration...</div>;

  return (
    <div className="space-y-6">
      <div className="flex flex-col md:flex-row justify-between items-start md:items-center gap-4 border-b border-slate-200 dark:border-slate-700 pb-4">
        <div>
          <h3 className="text-lg font-bold text-slate-900 dark:text-white">Tutor Assessment Settings</h3>
          <p className="text-sm text-slate-500">Configure the questions students must answer to view results.</p>
        </div>
        
        {/* Master Switch */}
        <div className="flex items-center gap-3 bg-slate-50 dark:bg-slate-700/50 p-3 rounded-lg border border-slate-200 dark:border-slate-600">
            <span className={`text-sm font-bold ${config.isActive ? 'text-brand-600' : 'text-slate-500'}`}>
                {config.isActive ? 'Gate Active' : 'Gate Disabled'}
            </span>
            <label className="relative inline-flex items-center cursor-pointer">
                <input 
                    type="checkbox" 
                    className="sr-only peer" 
                    checked={config.isActive}
                    onChange={(e) => setConfig({ ...config, isActive: e.target.checked })}
                />
                <div className="w-11 h-6 bg-slate-200 peer-focus:outline-none rounded-full peer dark:bg-slate-600 peer-checked:after:translate-x-full peer-checked:after:border-white after:content-[''] after:absolute after:top-[2px] after:left-[2px] after:bg-white after:border-gray-300 after:border after:rounded-full after:h-5 after:w-5 after:transition-all peer-checked:bg-brand-600"></div>
            </label>
        </div>
      </div>

      {/* Question List */}
      <div className="space-y-3">
          <h4 className="text-sm font-bold text-slate-700 dark:text-slate-300 uppercase tracking-wider">Current Questions ({config.questions.length})</h4>
          
          {config.questions.length === 0 ? (
              <div className="text-center py-8 bg-slate-50 dark:bg-slate-800/50 rounded-lg border border-dashed border-slate-300 dark:border-slate-700 text-slate-500 text-sm">
                  No questions configured. Students will see an empty form if active.
              </div>
          ) : (
              <div className="grid gap-3">
                  {config.questions.map((q, index) => (
                      <div key={q.id} className="flex items-center justify-between p-4 bg-white dark:bg-slate-800 rounded-lg border border-slate-200 dark:border-slate-700 shadow-sm">
                          <div className="flex items-center gap-4">
                              <span className="flex-shrink-0 w-6 h-6 rounded-full bg-slate-100 dark:bg-slate-700 text-slate-500 text-xs font-bold flex items-center justify-center">
                                  {index + 1}
                              </span>
                              <div>
                                  <p className="text-sm font-medium text-slate-900 dark:text-white">{q.text}</p>
                                  <div className="flex gap-2 mt-1">
                                      <span className="text-[10px] bg-slate-100 dark:bg-slate-700 text-slate-500 px-2 py-0.5 rounded border border-slate-200 dark:border-slate-600">
                                          {q.category}
                                      </span>
                                      <span className="text-[10px] bg-blue-50 dark:bg-blue-900/20 text-blue-600 dark:text-blue-300 px-2 py-0.5 rounded border border-blue-100 dark:border-blue-800">
                                          {q.type === 'RATING_5_STAR' ? '5-Star Rating' : 'Text Input'}
                                      </span>
                                  </div>
                              </div>
                          </div>
                          <button 
                              onClick={() => handleDeleteQuestion(q.id)}
                              className="text-slate-400 hover:text-red-500 transition-colors p-2"
                              title="Delete Question"
                          >
                              <i className="fa-solid fa-trash"></i>
                          </button>
                      </div>
                  ))}
              </div>
          )}
      </div>

      {/* Add Question Form */}
      <div className="bg-slate-50 dark:bg-slate-800/50 p-5 rounded-xl border border-slate-200 dark:border-slate-700">
          <h4 className="text-sm font-bold text-slate-700 dark:text-slate-300 mb-3">Add New Question</h4>
          <div className="grid grid-cols-1 md:grid-cols-12 gap-3 items-end">
              <div className="md:col-span-6">
                  <label className="block text-xs font-medium text-slate-500 mb-1">Question Text</label>
                  <input 
                      type="text" 
                      value={newQuestionText}
                      onChange={(e) => setNewQuestionText(e.target.value)}
                      placeholder="e.g., Is the tutor punctual?"
                      className="w-full p-2 rounded-lg border border-slate-300 dark:border-slate-600 bg-white dark:bg-slate-900 text-sm focus:ring-2 focus:ring-brand-500 outline-none"
                  />
              </div>
              <div className="md:col-span-3">
                  <label className="block text-xs font-medium text-slate-500 mb-1">Category</label>
                  <input 
                      type="text" 
                      value={newQuestionCategory}
                      onChange={(e) => setNewQuestionCategory(e.target.value)}
                      placeholder="e.g., Performance"
                      className="w-full p-2 rounded-lg border border-slate-300 dark:border-slate-600 bg-white dark:bg-slate-900 text-sm focus:ring-2 focus:ring-brand-500 outline-none"
                  />
              </div>
              <div className="md:col-span-2">
                  <label className="block text-xs font-medium text-slate-500 mb-1">Type</label>
                  <select 
                      value={newQuestionType}
                      onChange={(e) => setNewQuestionType(e.target.value as AssessmentQuestionType)}
                      className="w-full p-2 rounded-lg border border-slate-300 dark:border-slate-600 bg-white dark:bg-slate-900 text-sm focus:ring-2 focus:ring-brand-500 outline-none"
                  >
                      <option value="RATING_5_STAR">5-Star Rating</option>
                      <option value="TEXT">Text Input</option>
                  </select>
              </div>
              <div className="md:col-span-1">
                  <button 
                      onClick={handleAddQuestion}
                      disabled={!newQuestionText || !newQuestionCategory}
                      className="w-full p-2 bg-slate-900 dark:bg-white text-white dark:text-slate-900 rounded-lg text-sm font-bold hover:opacity-90 disabled:opacity-50 disabled:cursor-not-allowed transition"
                  >
                      Add
                  </button>
              </div>
          </div>
      </div>

      {/* Save Button */}
      <div className="flex justify-end pt-4 border-t border-slate-200 dark:border-slate-700">
          <button 
              onClick={handleSave}
              disabled={saving}
              className="px-6 py-2.5 bg-brand-600 hover:bg-brand-700 text-white rounded-lg font-bold shadow-lg shadow-brand-500/30 transition flex items-center gap-2 disabled:opacity-50"
          >
              {saving ? <i className="fa-solid fa-spinner fa-spin"></i> : <i className="fa-solid fa-save"></i>}
              Save Configuration
          </button>
      </div>
    </div>
  );
};

export default AssessmentConfigBuilder;
