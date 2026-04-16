import { useMutation, useQueryClient } from '@tanstack/react-query';
import { registerCourse } from '../../services/api';
import { REGISTRATION_KEYS, STUDENT_KEYS } from './keys';

export function useRegisterCourse() {
    const qc = useQueryClient();
    return useMutation({
        mutationFn: (payload: Parameters<typeof registerCourse>[0]) => registerCourse(payload),
        onSuccess: (_, payload) => {
            qc.invalidateQueries({ queryKey: REGISTRATION_KEYS.all });
            qc.invalidateQueries({ queryKey: STUDENT_KEYS.detail(payload.student) });
        },
    });
}
