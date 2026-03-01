import React, { useState } from 'react';
import { generateAssistantResponse } from '../services/geminiService';
import { useAuth } from '../context/AuthContext';
import { UserRole } from '../types';

const AiAssistant: React.FC = () => {
  const [isOpen, setIsOpen] = useState(false);
  const [prompt, setPrompt] = useState('');
  const [response, setResponse] = useState('');
  const [loading, setLoading] = useState(false);
  const { user } = useAuth();

  const handleAsk = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!prompt.trim()) return;

    setLoading(true);
    setResponse('');
    
    // Construct simulated context based on role
    let context = `User: ${user?.name}, Role: ${user?.role}. `;
    if (user?.role === UserRole.HOD) {
      context += "Pending approvals: 5. Department avg performance: 78%.";
    } else if (user?.role === UserRole.STUDENT) {
      context += "GPA: 3.8. Next assignment due: Friday.";
    }

    const result = await generateAssistantResponse(prompt, context);
    setResponse(result || 'No response generated.');
    setLoading(false);
  };

  return (
    <>
      <button
        onClick={() => setIsOpen(true)}
        className="fixed bottom-6 right-6 z-40 w-14 h-14 bg-brand-600 hover:bg-brand-700 text-white rounded-full shadow-lg flex items-center justify-center transition-transform hover:scale-105"
        title="UniFlow AI Assistant"
      >
        <i className="fa-solid fa-wand-magic-sparkles text-xl"></i>
      </button>

      {isOpen && (
        <div className="fixed inset-0 z-50 flex items-end sm:items-center justify-center sm:justify-end sm:p-6 animate-fade-in">
          <div 
            className="fixed inset-0 bg-black/20 backdrop-blur-sm"
            onClick={() => setIsOpen(false)}
          />
          <div className="relative w-full sm:w-96 bg-white dark:bg-slate-900 rounded-t-2xl sm:rounded-2xl shadow-2xl flex flex-col max-h-[80vh] animate-slide-up">
            {/* Header */}
            <div className="p-4 border-b border-slate-100 dark:border-slate-800 flex items-center justify-between bg-brand-600 text-white rounded-t-2xl">
              <div className="flex items-center gap-2">
                <i className="fa-solid fa-robot"></i>
                <h3 className="font-semibold">UniFlow Assistant</h3>
              </div>
              <button onClick={() => setIsOpen(false)} className="hover:text-slate-200">
                <i className="fa-solid fa-xmark text-lg"></i>
              </button>
            </div>

            {/* Body */}
            <div className="flex-1 overflow-y-auto p-4 space-y-4">
              {response ? (
                <div className="flex gap-3">
                   <div className="w-8 h-8 rounded-full bg-brand-100 dark:bg-brand-900 flex items-center justify-center flex-shrink-0">
                    <i className="fa-solid fa-robot text-brand-600 dark:text-brand-400 text-xs"></i>
                  </div>
                  <div className="bg-slate-100 dark:bg-slate-800 p-3 rounded-lg rounded-tl-none text-sm text-slate-700 dark:text-slate-300">
                     <div dangerouslySetInnerHTML={{ __html: response.replace(/\n/g, '<br/>') }} />
                  </div>
                </div>
              ) : (
                <div className="text-center text-slate-400 py-8">
                  <i className="fa-solid fa-comment-dots text-3xl mb-2"></i>
                  <p className="text-sm">How can I help you today?</p>
                </div>
              )}
            </div>

            {/* Input */}
            <form onSubmit={handleAsk} className="p-4 border-t border-slate-100 dark:border-slate-800">
              <div className="relative">
                <input
                  type="text"
                  value={prompt}
                  onChange={(e) => setPrompt(e.target.value)}
                  placeholder="Ask about results, courses..."
                  className="w-full pl-4 pr-12 py-3 rounded-xl border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-800 focus:outline-none focus:ring-2 focus:ring-brand-500 text-sm dark:text-white"
                />
                <button
                  type="submit"
                  disabled={loading || !prompt}
                  className="absolute right-2 top-2 p-1.5 bg-brand-600 text-white rounded-lg disabled:opacity-50 hover:bg-brand-700 transition-colors"
                >
                  {loading ? (
                    <i className="fa-solid fa-spinner fa-spin"></i>
                  ) : (
                    <i className="fa-solid fa-paper-plane"></i>
                  )}
                </button>
              </div>
            </form>
          </div>
        </div>
      )}
    </>
  );
};

export default AiAssistant;