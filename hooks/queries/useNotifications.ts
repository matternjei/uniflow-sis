import { useQuery, useMutation, useQueryClient } from '@tanstack/react-query';
import {
    getNotifications,
    markNotificationRead,
    getAnnouncements,
    createAnnouncement,
} from '../../services/api';
import { NOTIFICATION_KEYS } from './keys';

export function useNotifications(userId?: string) {
    return useQuery({
        queryKey: [...NOTIFICATION_KEYS.all, userId ?? null],
        queryFn: () => getNotifications(userId),
    });
}

export function useMarkNotificationRead() {
    const qc = useQueryClient();
    return useMutation({
        mutationFn: (id: string) => markNotificationRead(id),
        onSuccess: () => {
            qc.invalidateQueries({ queryKey: NOTIFICATION_KEYS.all });
        },
    });
}

export function useAnnouncements(role?: string, department?: string) {
    return useQuery({
        queryKey: [...NOTIFICATION_KEYS.announcements, role ?? null, department ?? null],
        queryFn: () => getAnnouncements(role, department),
    });
}

export function useCreateAnnouncement() {
    const qc = useQueryClient();
    return useMutation({
        mutationFn: createAnnouncement,
        onSuccess: () => {
            qc.invalidateQueries({ queryKey: NOTIFICATION_KEYS.announcements });
        },
    });
}
