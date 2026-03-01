import { getFunctions, httpsCallable } from 'firebase/functions';
import { signInWithCustomToken } from 'firebase/auth';
import { startRegistration, startAuthentication } from '@simplewebauthn/browser';
import type {
    RegistrationResponseJSON,
    AuthenticationResponseJSON,
    PublicKeyCredentialCreationOptionsJSON,
    PublicKeyCredentialRequestOptionsJSON,
} from '@simplewebauthn/types';
import { auth } from '../firebaseConfig';

// ─── Support check ─────────────────────────────────────────────────────────

/** Returns true if this browser supports the WebAuthn API (FIDO2 passkeys). */
export const isWebAuthnSupported = (): boolean =>
    typeof window !== 'undefined' && !!window.PublicKeyCredential;

// ─── Types ─────────────────────────────────────────────────────────────────

export interface PasskeyInfo {
    id: string;
    deviceName: string;
    transports: string[];
    createdAt: string; // ISO 8601 string from server
}

// ─── Registration ──────────────────────────────────────────────────────────

/**
 * Full passkey registration ceremony:
 * 1. Fetch options from Cloud Function (authenticated).
 * 2. Invoke browser WebAuthn API via @simplewebauthn/browser.
 * 3. Send credential to Cloud Function for verification and storage.
 */
export const registerPasskey = async (deviceName: string): Promise<void> => {
    const functions = getFunctions();

    // Step 1 — get options from server
    const genOpts = httpsCallable<{ deviceName: string }, Record<string, unknown>>(
        functions, 'webauthnGenerateRegistrationOptions'
    );
    const { data: optionsJSON } = await genOpts({ deviceName });

    // Step 2 — browser ceremony (v9 API: pass options directly, not wrapped)
    const regResponse: RegistrationResponseJSON = await startRegistration(
        optionsJSON as unknown as PublicKeyCredentialCreationOptionsJSON
    );

    // Step 3 — verify on server
    const verifyFn = httpsCallable<
        { response: RegistrationResponseJSON; deviceName: string },
        { verified: boolean }
    >(functions, 'webauthnVerifyRegistration');
    const { data: result } = await verifyFn({ response: regResponse, deviceName });

    if (!result.verified) {
        throw new Error('Passkey registration could not be verified by the server.');
    }
};

// ─── Authentication ────────────────────────────────────────────────────────

/**
 * Full passkey authentication ceremony:
 * 1. Fetch challenge from Cloud Function (no auth needed).
 * 2. Invoke browser WebAuthn API — browser shows passkey picker.
 * 3. Send assertion to Cloud Function for verification.
 * 4. Cloud Function returns a Firebase custom token.
 * 5. Sign in to Firebase with the custom token.
 *
 * After this resolves, AuthContext.onAuthStateChanged will fire and
 * resolve the UniFlow user profile automatically.
 */
export const authenticateWithPasskey = async (): Promise<void> => {
    const functions = getFunctions();

    // Step 1 — get authentication options (challenge) from server
    const genOpts = httpsCallable<Record<string, never>, Record<string, unknown>>(
        functions, 'webauthnGenerateAuthOptions'
    );
    const { data: optionsJSON } = await genOpts({});

    // Step 2 — browser ceremony (native passkey picker; v9 API: options passed directly)
    const authResponse: AuthenticationResponseJSON = await startAuthentication(
        optionsJSON as unknown as PublicKeyCredentialRequestOptionsJSON
    );

    // Step 3 — verify on server and receive Firebase custom token
    const verifyFn = httpsCallable<
        { response: AuthenticationResponseJSON },
        { verified: boolean; customToken: string }
    >(functions, 'webauthnVerifyAuthentication');
    const { data: result } = await verifyFn({ response: authResponse });

    if (!result.verified || !result.customToken) {
        throw new Error('Passkey authentication failed.');
    }

    // Step 4 — exchange custom token for a Firebase session
    await signInWithCustomToken(auth, result.customToken);
    // AuthContext onAuthStateChanged will resolve the UniFlow profile
};

// ─── Credential management ─────────────────────────────────────────────────

/** Lists all passkeys registered for the currently signed-in user. */
export const listPasskeys = async (): Promise<PasskeyInfo[]> => {
    const functions = getFunctions();
    const listFn = httpsCallable<Record<string, never>, PasskeyInfo[]>(
        functions, 'webauthnListCredentials'
    );
    const { data } = await listFn({});
    return data;
};

/** Removes a single registered passkey by its credential ID. */
export const removePasskey = async (credentialId: string): Promise<void> => {
    const functions = getFunctions();
    const removeFn = httpsCallable<{ credentialId: string }, { success: boolean }>(
        functions, 'webauthnRemoveCredential'
    );
    await removeFn({ credentialId });
};
