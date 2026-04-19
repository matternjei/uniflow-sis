
import React, { useState, useEffect, useMemo } from 'react';
import { AssessmentQuestion } from '../types';
import { useToast } from './Toast';

interface AssessmentModalProps {
  isOpen: boolean;
  onClose: () => void;
  onSubmit: (responses: Record<string, number | string>, questionComments: Record<string, string>, globalComment: string) => void;
  courseName: string;
  tutorName: string;
  questions: AssessmentQuestion[];
}

const StarRating: React.FC<{ 
  label: string; 
  value: number; 
  onChange: (val: number) => void 
}> = ({ label, value, onChange }) => {
  return (
    <div className="flex flex-col gap-2">
      <span className="text-sm font-bold text-slate-800 dark:text-slate-200">{label}</span>
      <div className="flex gap-2">
        {[1, 2, 3, 4, 5].map((star) => (
          <button
            key={star}
            type="button"
            onClick={() => onChange(star)}
            className={`text-3xl focus:outline-none transition-transform hover:scale-110 p-1 ${
              star <= value ? 'text-amber-400 drop-shadow-sm' : 'text-slate-200 dark:text-slate-700 hover:text-amber-200'
            }`}
          >
            <i className="fa-solid fa-star"></i>
          </button>
        ))}
      </div>
    </div>
  );
};

const TextInput: React.FC<{
    label: string;
    value: string;
    onChange: (val: string) => void;
}> = ({ label, value, onChange }) => (
    <div>
        <label className="block text-sm font-bold text-slate-800 dark:text-slate-200 mb-2">{label}</label>
        <textarea 
            value={value}
            onChange={(e) => onChange(e.target.value)}
            className="w-full p-3 border border-slate-200 dark:border-slate-700 rounded-lg bg-white dark:bg-slate-900 text-sm focus:ring-2 focus:ring-brand-500 outline-none resize-y min-h-[100px]"
            placeholder="Type your answer here..."
        />
    </div>
);

const AssessmentModal: React.FC<AssessmentModalProps> = ({ 
  isOpen, onClose, onSubmit, courseName, tutorName, questions = []
}) => {
  const { showToast } = useToast();
  // Store responses indexed by question ID
  const [responses, setResponses] = useState<Record<string, number | string>>({});
  // Store specific comments per question
  const [questionComments, setQuestionComments] = useState<Record<string, string>>({});
  
  const [globalComment, setGlobalComment] = useState('');
  const [isSubmitting, setIsSubmitting] = useState(false);
  
  // Wizard State
  const [currentStep, setCurrentStep] = useState(0);

  // 1. Group Questions by Category
  const categories = useMemo(() => {
      const cats: string[] = [];
      // Preserve order based on question order
      questions.forEach(q => {
          if (!cats.includes(q.category)) {
              cats.push(q.category);
          }
      });
      return cats;
  }, [questions]);

  // Total steps = Categories + Final Remarks
  const totalSteps = categories.length + 1;
  const isFinalStep = currentStep === categories.length;
  
  const currentCategory = categories[currentStep];
  const stepQuestions = questions.filter(q => q.category === currentCategory);

  // Initialize responses when questions change
  useEffect(() => {
      const initialResp: Record<string, number | string> = {};
      const initialComments: Record<string, string> = {};
      questions.forEach(q => {
          initialResp[q.id] = q.type === 'RATING_5_STAR' ? 0 : '';
          initialComments[q.id] = '';
      });
      setResponses(initialResp);
      setQuestionComments(initialComments);
      setCurrentStep(0); // Reset step on open
  }, [questions, isOpen]);

  if (!isOpen) return null;

  // Validation for Current Step. Anything that isn't a rating is treated as
  // text-like (covers legacy 'FREE_TEXT' data and guards against future drift).
  const isStepValid = () => {
      if (isFinalStep) return true; // Final remarks are optional

      return stepQuestions.every(q => {
          const val = responses[q.id];
          if (q.type === 'RATING_5_STAR') return (val as number) > 0;
          return ((val as string) || '').trim().length > 0;
      });
  };

  const handleNext = () => {
      if (isStepValid()) {
          setCurrentStep(prev => Math.min(prev + 1, totalSteps - 1));
      }
  };

  const handleBack = () => {
      setCurrentStep(prev => Math.max(prev - 1, 0));
  };

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    
    // Final check (same rating-vs-text-like rule as isStepValid).
    const isAllValid = questions.every(q => {
        const val = responses[q.id];
        if (q.type === 'RATING_5_STAR') return (val as number) > 0;
        return ((val as string) || '').trim().length > 0;
    });

    if (!isAllValid) {
        showToast("Please ensure all sections are completed.", 'warning');
        return;
    }
    
    setIsSubmitting(true);
    setTimeout(() => {
        onSubmit(responses, questionComments, globalComment);
        setIsSubmitting(false);
        setGlobalComment('');
        setResponses({});
        setQuestionComments({});
        setCurrentStep(0);
    }, 500);
  };

  const handleResponseChange = (id: string, value: number | string) => {
      setResponses(prev => ({ ...prev, [id]: value }));
  };

  const handleQuestionCommentChange = (id: string, value: string) => {
      setQuestionComments(prev => ({ ...prev, [id]: value }));
  };

  // Progress Bar Width
  const progressPercentage = ((currentStep + 1) / totalSteps) * 100;

  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center p-4 animate-fade-in">
      <div className="absolute inset-0 bg-black/60 backdrop-blur-sm" />
      <div className="relative bg-white dark:bg-slate-900 rounded-2xl w-full max-w-xl shadow-2xl overflow-hidden flex flex-col animate-zoom-in max-h-[90vh]">
        
        {/* Header */}
        <div className="bg-slate-900 text-white p-6 text-center flex-shrink-0 relative overflow-hidden">
            <div className="relative z-10">
                <h3 className="text-xl font-bold tracking-tight">Tutor Evaluation</h3>
                <p className="text-slate-300 text-sm mt-1">{courseName} • {tutorName}</p>
            </div>
            {/* Background Decoration */}
            <div className="absolute top-0 left-0 w-full h-1 bg-slate-800">
                <div 
                    className="h-full bg-brand-500 transition-all duration-500 ease-out"
                    style={{ width: `${progressPercentage}%` }}
                ></div>
            </div>
        </div>

        {/* Wizard Body */}
        <div className="flex-1 overflow-y-auto bg-slate-50 dark:bg-slate-950">
            <div className="p-6">
                
                {/* Step Indicator */}
                <div className="mb-6 flex justify-between items-center">
                    <span className="text-xs font-bold uppercase tracking-widest text-slate-400">
                        {isFinalStep ? 'Final Step' : `Part ${currentStep + 1} of ${categories.length}`}
                    </span>
                    <span className="text-sm font-bold text-brand-600 dark:text-brand-400">
                        {isFinalStep ? 'Additional Remarks' : currentCategory}
                    </span>
                </div>

                <form onSubmit={handleSubmit} className="space-y-6 min-h-[300px]">
                    {questions.length === 0 ? (
                        <div className="text-center py-10 text-slate-500 italic">
                            No evaluation questions configured.
                        </div>
                    ) : isFinalStep ? (
                        /* FINAL REMARKS STEP */
                        <div className="bg-white dark:bg-slate-800 p-6 rounded-xl shadow-sm border border-slate-200 dark:border-slate-700 animate-slide-up">
                            <label className="block text-base font-bold text-slate-800 dark:text-slate-200 mb-3">
                                Any other comments or suggestions?
                            </label>
                            <p className="text-xs text-slate-500 mb-3">
                                Your feedback is anonymous and helps us improve the quality of teaching.
                            </p>
                            <textarea 
                                value={globalComment}
                                onChange={(e) => setGlobalComment(e.target.value)}
                                className="w-full p-4 rounded-lg border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-900 text-sm focus:ring-2 focus:ring-brand-500 outline-none resize-none min-h-[150px]"
                                placeholder="Share your thoughts..."
                            />
                        </div>
                    ) : (
                        /* QUESTION STEPS */
                        <div className="space-y-6 animate-slide-up">
                            {stepQuestions.map(q => (
                                <div key={q.id} className="bg-white dark:bg-slate-800 p-5 rounded-xl shadow-sm border border-slate-200 dark:border-slate-700 transition-all hover:shadow-md">
                                    {q.type === 'RATING_5_STAR' ? (
                                        <>
                                            <StarRating 
                                                label={q.text} 
                                                value={responses[q.id] as number || 0} 
                                                onChange={(v) => handleResponseChange(q.id, v)} 
                                            />
                                            <div className="mt-4">
                                                <input 
                                                    type="text"
                                                    placeholder="Optional: Add specific details for this rating..."
                                                    value={questionComments[q.id] || ''}
                                                    onChange={(e) => handleQuestionCommentChange(q.id, e.target.value)}
                                                    className="w-full text-xs px-3 py-2 bg-slate-50 dark:bg-slate-900 border border-slate-100 dark:border-slate-700 rounded-lg focus:ring-2 focus:ring-brand-500 outline-none text-slate-700 dark:text-slate-300 placeholder-slate-400 transition-colors"
                                                />
                                            </div>
                                        </>
                                    ) : (
                                        <TextInput 
                                            label={q.text} 
                                            value={responses[q.id] as string || ''} 
                                            onChange={(v) => handleResponseChange(q.id, v)} 
                                        />
                                    )}
                                </div>
                            ))}
                        </div>
                    )}
                </form>
            </div>
        </div>

        {/* Footer Actions */}
        <div className="p-4 bg-white dark:bg-slate-900 border-t border-slate-200 dark:border-slate-800 flex gap-3 flex-shrink-0 z-10 shadow-[0_-4px_6px_-1px_rgba(0,0,0,0.05)]">
            {/* Left Button (Cancel or Back) */}
            {currentStep === 0 ? (
                <button 
                    type="button" 
                    onClick={onClose}
                    className="px-6 py-3 text-slate-600 dark:text-slate-400 font-bold hover:bg-slate-100 dark:hover:bg-slate-800 rounded-xl transition"
                >
                    Cancel
                </button>
            ) : (
                <button 
                    type="button" 
                    onClick={handleBack}
                    className="px-6 py-3 text-slate-700 dark:text-slate-300 font-bold bg-slate-100 dark:bg-slate-800 hover:bg-slate-200 dark:hover:bg-slate-700 rounded-xl transition flex items-center gap-2"
                >
                    <i className="fa-solid fa-arrow-left"></i> Back
                </button>
            )}

            {/* Right Button (Next or Submit) */}
            {isFinalStep ? (
                <button 
                    onClick={handleSubmit}
                    disabled={isSubmitting}
                    className="flex-1 py-3 bg-brand-600 text-white rounded-xl font-bold hover:bg-brand-700 disabled:opacity-50 disabled:cursor-not-allowed transition shadow-lg shadow-brand-500/30 flex items-center justify-center gap-2 transform active:scale-95"
                >
                    {isSubmitting ? <i className="fa-solid fa-spinner fa-spin"></i> : <i className="fa-solid fa-paper-plane"></i>}
                    Submit Evaluation
                </button>
            ) : (
                <button 
                    onClick={handleNext}
                    disabled={!isStepValid()}
                    className="flex-1 py-3 bg-slate-900 dark:bg-white text-white dark:text-slate-900 rounded-xl font-bold hover:opacity-90 disabled:opacity-50 disabled:cursor-not-allowed transition flex items-center justify-center gap-2 transform active:scale-95"
                >
                    Next <i className="fa-solid fa-arrow-right"></i>
                </button>
            )}
        </div>
      </div>
    </div>
  );
};

export default AssessmentModal;
