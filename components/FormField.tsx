import React from 'react';

interface FormFieldProps {
  label: string;
  error?: string;
  children: React.ReactNode;
  htmlFor?: string;
}

/** Form field wrapper that displays inline validation errors. */
const FormField: React.FC<FormFieldProps> = ({ label, error, children, htmlFor }) => (
  <div className="space-y-1">
    <label htmlFor={htmlFor} className="block text-sm font-medium text-gray-700 dark:text-gray-300">
      {label}
    </label>
    {children}
    {error && (
      <p className="text-sm text-red-600 dark:text-red-400 mt-1">{error}</p>
    )}
  </div>
);

export default FormField;
