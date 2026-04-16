
import * as django from "./api";

/**
 * OPTION A: Clear Student Activity
 * Now routes through Django management commands — not available client-side.
 */
export const performActivityReset = async () => {
    return django.performActivityReset();
};

/**
 * OPTION B: Full Academic Reset
 * Now routes through Django management commands — not available client-side.
 */
export const performFullAcademicReset = async () => {
    return django.performFullAcademicReset();
};
