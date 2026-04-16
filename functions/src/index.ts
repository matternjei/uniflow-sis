import * as admin from "firebase-admin";

// Initialize Firebase Admin SDK once for all functions.
admin.initializeApp();

export { geminiProxy } from "./geminiProxy";
export { bootstrapAuthMap } from "./bootstrapAuthMap";
export {
    webauthnGenerateRegistrationOptions,
    webauthnVerifyRegistration,
    webauthnGenerateAuthOptions,
    webauthnVerifyAuthentication,
    webauthnListCredentials,
    webauthnRemoveCredential,
} from "./webauthnVerify";
export { cleanupWebauthnChallenges } from "./cleanupChallenges";
export { resolveUserEmail } from "./resolveUserEmail";
export { adminResetPassword } from "./adminResetPassword";
export { sendPasswordReset } from "./sendPasswordReset";
