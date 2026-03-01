/**
 * ApiErrorBanner — user-facing error banner for Django API failures.
 *
 * Renders nothing when `error` is null/undefined, so it is safe to include
 * unconditionally in any page that might call the Django REST backend.
 *
 * Usage:
 *   const [apiError, setApiError] = useState<ApiError | null>(null);
 *
 *   // In your data-fetching try/catch:
 *   catch (err: unknown) {
 *     if (err instanceof ApiError) setApiError(err);
 *     else throw err;   // re-throw unexpected errors
 *   }
 *
 *   // In JSX (place near the top of the page body):
 *   <ApiErrorBanner error={apiError} onDismiss={() => setApiError(null)} />
 */

import React from 'react';
import { ApiError } from '../services/apiClient';

interface ApiErrorBannerProps {
    /** The caught error.  Accepts ApiError, plain Error, null, or undefined. */
    error: ApiError | Error | null | undefined;
    /** Optional dismiss handler.  Shows an × button when provided. */
    onDismiss?: () => void;
}

const ApiErrorBanner: React.FC<ApiErrorBannerProps> = ({ error, onDismiss }) => {
    if (!error) return null;

    const isNetwork = error instanceof ApiError && error.isNetworkError;
    const heading = isNetwork ? 'Connection Error' : 'Server Error';
    const body = isNetwork
        ? 'Unable to reach the server. Please try again later.'
        : error.message || 'An unexpected server error occurred. Please try again.';

    return (
        <div
            role="alert"
            className="bg-red-50 border border-red-200 dark:bg-red-900/20 dark:border-red-800 rounded-xl p-4 mb-4 flex items-start gap-3"
        >
            {/* Icon */}
            <svg
                xmlns="http://www.w3.org/2000/svg"
                className="h-5 w-5 text-red-500 dark:text-red-400 mt-0.5 flex-shrink-0"
                viewBox="0 0 20 20"
                fill="currentColor"
                aria-hidden="true"
            >
                <path
                    fillRule="evenodd"
                    d="M8.257 3.099c.765-1.36 2.722-1.36 3.486 0l5.58 9.92c.75 1.334-.213 2.98-1.742 2.98H4.42c-1.53 0-2.493-1.646-1.743-2.98l5.58-9.92zM11 13a1 1 0 11-2 0 1 1 0 012 0zm-1-8a1 1 0 00-1 1v3a1 1 0 002 0V6a1 1 0 00-1-1z"
                    clipRule="evenodd"
                />
            </svg>

            {/* Message */}
            <div className="flex-1 min-w-0">
                <p className="text-sm font-semibold text-red-800 dark:text-red-300">{heading}</p>
                <p className="mt-0.5 text-sm text-red-700 dark:text-red-400">{body}</p>
            </div>

            {/* Dismiss button */}
            {onDismiss && (
                <button
                    type="button"
                    onClick={onDismiss}
                    className="flex-shrink-0 text-red-400 hover:text-red-600 dark:hover:text-red-300 transition-colors"
                    aria-label="Dismiss error"
                >
                    <svg
                        xmlns="http://www.w3.org/2000/svg"
                        className="h-4 w-4"
                        viewBox="0 0 20 20"
                        fill="currentColor"
                        aria-hidden="true"
                    >
                        <path
                            fillRule="evenodd"
                            d="M4.293 4.293a1 1 0 011.414 0L10 8.586l4.293-4.293a1 1 0 111.414 1.414L11.414 10l4.293 4.293a1 1 0 01-1.414 1.414L10 11.414l-4.293 4.293a1 1 0 01-1.414-1.414L8.586 10 4.293 5.707a1 1 0 010-1.414z"
                            clipRule="evenodd"
                        />
                    </svg>
                </button>
            )}
        </div>
    );
};

export default ApiErrorBanner;
