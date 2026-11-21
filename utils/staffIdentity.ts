import type { User } from '../types';

export const staffIdentityValues = (staff?: Partial<User> | null): string[] => {
    if (!staff) return [];
    return [
        staff.id,
        staff.authUid,
        (staff as any).firebaseUid,
        (staff as any).firebase_uid,
        (staff as any).userId,
        (staff as any).user_id,
    ]
        .map(value => value == null ? '' : String(value))
        .flatMap(value => value.startsWith('local:') ? [value, value.slice(6)] : [value])
        .filter(Boolean);
};
