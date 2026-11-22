import type { User } from '../types';

/** Resolve untyped legacy keys globally, preferring exact UIDs to aliases. */
export const buildStaffIdentityIndex = (staff: User[]): { ownerOf: Map<string, User>; owners: User[] } => {
    const owners = [...staff];
    const ordered = [...owners].sort((a, b) => {
        const left = String(a.id), right = String(b.id);
        const leftNumeric = /^\d+$/.test(left), rightNumeric = /^\d+$/.test(right);
        if (leftNumeric && rightNumeric) return Number(left) - Number(right);
        if (leftNumeric !== rightNumeric) return leftNumeric ? -1 : 1;
        return left < right ? -1 : left > right ? 1 : 0;
    });
    const text = (value: unknown): string => value == null ? '' : String(value);
    const tiers = ordered.map(owner => {
        const fields = owner as User & { firebaseUid?: string; firebase_uid?: string; userId?: string | number; user_id?: string | number };
        const auth = text(owner.authUid);
        const values = [owner.id, auth, fields.firebaseUid, fields.firebase_uid, fields.userId, fields.user_id].map(text);
        return { owner, keys: [
            [text(fields.firebaseUid), text(fields.firebase_uid), auth.startsWith('local:') ? '' : auth],
            [text(fields.userId), text(fields.user_id)],
            [text(owner.id)],
            [...values.filter(value => value.startsWith('local:')).map(value => value.slice(6)), auth.startsWith('local:') ? auth : ''],
        ] };
    });
    const ownerOf = new Map<string, User>();
    for (let tier = 0; tier < 4; tier++) {
        for (const { owner, keys } of tiers) {
            for (const key of keys[tier]) {
                if (key && !ownerOf.has(key)) ownerOf.set(key, owner);
            }
        }
    }
    return { ownerOf, owners };
};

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
/** ClassSchedule tutor keys are Django User PKs, never document/profile aliases. */
export function isScheduleForTutor(tutorId: string | undefined, user: Pick<User, 'userId'> | null | undefined): boolean {
    const id = String(user?.userId ?? '');
    return /^[1-9]\d*$/.test(id) && Number.isSafeInteger(Number(id)) && tutorId === id;
}
