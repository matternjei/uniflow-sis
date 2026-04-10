import React from 'react';

interface TextareaProps extends React.TextareaHTMLAttributes<HTMLTextAreaElement> {
  label?: string;
  error?: string;
  helperText?: string;
  fullWidth?: boolean;
}

const Textarea: React.FC<TextareaProps> = ({
  label,
  error,
  helperText,
  fullWidth = true,
  className = '',
  id,
  ...props
}) => {
  const textareaId = id || label?.toLowerCase().replace(/\s+/g, '-');
  const errorId = error ? `${textareaId}-error` : undefined;
  const helperId = helperText && !error ? `${textareaId}-helper` : undefined;
  const describedBy = [errorId, helperId].filter(Boolean).join(' ') || undefined;

  return (
    <div className={fullWidth ? 'w-full' : ''}>
      {label && (
        <label
          htmlFor={textareaId}
          className="block text-sm font-medium text-slate-700 dark:text-slate-300 mb-1"
        >
          {label}
        </label>
      )}
      <textarea
        id={textareaId}
        aria-invalid={error ? true : undefined}
        aria-describedby={describedBy}
        aria-required={props.required || undefined}
        className={`
          w-full px-3 py-2 rounded-xl border text-sm
          bg-white dark:bg-slate-700
          text-slate-900 dark:text-white
          placeholder-slate-400 dark:placeholder-slate-500
          focus:ring-2 focus:ring-brand-500/30 focus:border-brand-400 focus:outline-none
          disabled:opacity-60 disabled:cursor-not-allowed
          transition-colors resize-y
          ${error
            ? 'border-red-400 dark:border-red-500 focus:ring-red-500'
            : 'border-slate-200 dark:border-slate-600'}
          ${className}
        `.trim()}
        {...props}
      />
      {error && (
        <p id={errorId} role="alert" className="mt-1 text-xs text-red-500 dark:text-red-400">{error}</p>
      )}
      {helperText && !error && (
        <p id={helperId} className="mt-1 text-xs text-slate-500 dark:text-slate-400">{helperText}</p>
      )}
    </div>
  );
};

export default Textarea;
