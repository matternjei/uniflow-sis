
import { User } from '../types';

/**
 * UNI-FLOW CORE API SERVICE
 * Connects to the Django Rest Framework backend.
 */

// In development, the backend is expected on port 8000.
// If running in a hosted environment, update this to your deployed API URL.
const API_BASE_URL = 'http://localhost:8000/api/v1';

export const checkBackendHealth = async (): Promise<{ status: 'ONLINE' | 'OFFLINE'; latency?: number; version?: string }> => {
  const start = Date.now();
  
  // Create a timeout to prevent UI hang on connectivity failure
  const controller = new AbortController();
  const timeoutId = setTimeout(() => controller.abort(), 3000); // Increased to 3s

  try {
    const response = await fetch(`${API_BASE_URL}/health/`, {
      method: 'GET',
      headers: { 'Content-Type': 'application/json' },
      mode: 'cors',
      signal: controller.signal
    });
    
    clearTimeout(timeoutId);

    if (response.ok) {
      const data = await response.json();
      return { 
        status: 'ONLINE', 
        latency: Date.now() - start,
        version: data.version || '1.0.0'
      };
    }
    throw new Error(`Server Response: ${response.status}`);
  } catch (error: unknown) {
    clearTimeout(timeoutId);

    const name = error instanceof Error ? error.name : '';
    const msg = error instanceof Error ? error.message : String(error);

    // Detailed Diagnostic Log
    console.group("CoreAPI Connectivity Audit");
    if (name === 'AbortError') {
        console.warn("Status: OFFLINE (Timeout)");
        console.info("Reason: The server took too long to respond (>3s).");
    } else if (msg.includes('Failed to fetch')) {
        console.warn("Status: OFFLINE (Unreachable)");
        console.info("Reason: Browser could not connect to localhost:8000.");
        console.info("Fix: 1. Ensure 'python manage.py runserver' is running. 2. Verify 'django-cors-headers' allows localhost:3000.");
    } else {
        console.warn("Status: OFFLINE", msg);
    }
    console.groupEnd();

    return { status: 'OFFLINE' };
  }
};

/**
 * Example of a standard API call to the Django backend
 */
export const fetchStaffProfile = async (staffId: string): Promise<any> => {
  try {
    const response = await fetch(`${API_BASE_URL}/staff/${staffId}/`);
    if (!response.ok) throw new Error('Failed to fetch profile');
    return await response.json();
  } catch (error) {
    console.error('API Error:', error);
    throw error;
  }
};
