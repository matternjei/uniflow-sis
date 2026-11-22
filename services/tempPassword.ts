export interface CreatedUserCredential {
    id: string;
    email: string;
    tempPassword: string;
}

export interface BulkCreateUsersResult {
    created: number;
    credentials: CreatedUserCredential[];
    results?: BulkUserRowResult[];
    skipped?: { row: number; id: string; reason: string }[];
    orphanLogins?: string[];
    unknownLogins?: string[];
}

export interface BulkUserRowResult {
    row: number;
    inputId: string;
    status: 'accepted' | 'created' | 'skipped' | 'unknown';
    reason: string;
    profilePk?: number | null;
    firebaseUid?: string;
}

export interface BulkCreateUsersOutcome extends BulkCreateUsersResult {
    results: BulkUserRowResult[];
    skipped: { row: number; id: string; reason: string }[];
    orphanLogins: string[];
    unknownLogins: string[];
}

export interface DeleteAccountResult {
    deleted: boolean;
    authAccountRemoved: boolean;
    accountDeactivated?: boolean;
    firebaseUid?: string;
    reason?: 'login_kept_shared_profile' | 'auth_delete_failed' | 'no_login_found';
}

const PASSWORD_GROUPS = [
    'ABCDEFGHJKLMNPQRSTUVWXYZ',
    'abcdefghijkmnopqrstuvwxyz',
    '23456789',
    '!@#$%&*?',
];
const PASSWORD_CHARS = PASSWORD_GROUPS.join('');

function secureRandomIndex(maxExclusive: number): number {
    const values = new Uint32Array(1);
    globalThis.crypto.getRandomValues(values);
    return values[0] % maxExclusive;
}

export function generateTemporaryPassword(length = 16): string {
    if (!globalThis.crypto?.getRandomValues) {
        throw new Error('Secure random password generation is not available in this browser.');
    }
    const chars = [
        ...PASSWORD_GROUPS.map(group => group[secureRandomIndex(group.length)]),
    ];
    while (chars.length < length) {
        chars.push(PASSWORD_CHARS[secureRandomIndex(PASSWORD_CHARS.length)]);
    }
    for (let i = chars.length - 1; i > 0; i -= 1) {
        const j = secureRandomIndex(i + 1);
        [chars[i], chars[j]] = [chars[j], chars[i]];
    }
    return chars.join('');
}
