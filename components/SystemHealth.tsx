import React, { useState } from 'react';
import { performDatabaseWriteTest } from '../services/dataService';
import { extractErrorMessage } from '../utils/errorMessages';

const SystemHealth: React.FC = () => {
    const [status, setStatus] = useState<'IDLE' | 'LOADING' | 'SUCCESS' | 'ERROR'>('IDLE');
    const [message, setMessage] = useState('');

    const handleTest = async () => {
        setStatus('LOADING');
        setMessage('Contacting Cloud Firestore...');
        
        try {
            const result = await performDatabaseWriteTest();
            if (result.success) {
                setStatus('SUCCESS');
                setMessage(result.message);
            } else {
                throw new Error(result.message || 'Unknown Error');
            }
        } catch (error: unknown) {
            setStatus('ERROR');
            setMessage(extractErrorMessage(error, 'Database write test failed. Please contact IT support.'));
        }
    };

    return (
        <div className="bg-white dark:bg-slate-800 p-4 rounded-2xl border border-slate-200 dark:border-slate-700 shadow-sm flex items-center justify-between gap-4">
            <div className="flex items-center gap-3">
                <div className={`w-10 h-10 rounded-full flex items-center justify-center transition-colors ${
                    status === 'SUCCESS' ? 'bg-emerald-100 text-emerald-600' :
                    status === 'ERROR' ? 'bg-red-100 text-red-600' :
                    'bg-brand-100 text-brand-600'
                }`}>
                    {status === 'LOADING' ? <i className="fa-solid fa-spinner fa-spin"></i> : <i className="fa-solid fa-cloud-bolt"></i>}
                </div>
                <div>
                    <h4 className="text-sm font-bold text-slate-900 dark:text-white">Cloud Database Sync</h4>
                    <p className="text-[10px] font-bold text-slate-500 uppercase tracking-widest truncate max-w-[180px]">
                        {status === 'IDLE' ? 'Verify real-time link' : message}
                    </p>
                </div>
            </div>

            <button 
                onClick={handleTest}
                disabled={status === 'LOADING'}
                className={`px-4 py-2 rounded-lg text-[10px] font-black uppercase transition-all shadow-sm ${
                    status === 'SUCCESS' ? 'bg-emerald-600 text-white' :
                    status === 'ERROR' ? 'bg-red-600 text-white' :
                    'bg-slate-900 dark:bg-white text-white dark:text-slate-900 hover:opacity-90'
                }`}
            >
                {status === 'SUCCESS' ? 'Linked OK' : status === 'ERROR' ? 'Retry Link' : 'Test Database Write'}
            </button>
        </div>
    );
};

export default SystemHealth;
