import { z } from 'zod';

// ─── Sanitization ──────────────────────────────────────────────────────────────

const HTML_TAG_RE = /<[^>]*>/g;
const SCRIPT_RE = /javascript:|data:|on\w+\s*=/gi;

/** Strip HTML tags and dangerous patterns from a string value. */
export function sanitize(value: string): string {
  return value.replace(HTML_TAG_RE, '').replace(SCRIPT_RE, '').trim();
}

/** Recursively sanitize all string values in a plain object. */
export function sanitizeObject<T extends Record<string, unknown>>(obj: T): T {
  const out = { ...obj } as Record<string, unknown>;
  for (const key of Object.keys(out)) {
    const v = out[key];
    if (typeof v === 'string') {
      out[key] = sanitize(v);
    } else if (v && typeof v === 'object' && !Array.isArray(v)) {
      out[key] = sanitizeObject(v as Record<string, unknown>);
    }
  }
  return out as T;
}

// ─── Zod helpers ────────────────────────────────────────────────────────────────

/** A z.string() with min length that sanitizes via transform. */
const safeString = (min = 0, msg?: string) =>
  z.string().min(min, msg).transform(sanitize);

/** A z.string() with min + max that sanitizes via transform. */
const safeStringMax = (min: number, max: number, minMsg?: string, maxMsg?: string) =>
  z.string().min(min, minMsg).max(max, maxMsg).transform(sanitize);

// ─── Schemas ────────────────────────────────────────────────────────────────────

export const loginSchema = z.object({
  identifier: safeString(1, 'Username or email is required'),
  password: z.string().min(1, 'Password is required'),
});

export const userFormSchema = z.object({
  id: z.string().optional().default('').transform(sanitize),
  name: safeString(2, 'Name must be at least 2 characters'),
  email: z.string().email('Invalid email address').transform(sanitize),
  role: z.string().min(1, 'Role is required'),
  program: z.string().optional().default('').transform(sanitize),
  sex: z.string().refine((value) => value === 'MALE' || value === 'FEMALE', 'Sex is required'),
  dateOfBirth: z.string().optional().default(''),
});

export const announcementSchema = z.object({
  title: safeStringMax(3, 200, 'Title must be at least 3 characters', 'Title too long'),
  content: safeString(10, 'Content must be at least 10 characters'),
  audience: z.string().min(1, 'Audience is required'),
  priority: z.string().min(1, 'Priority is required'),
  department: z.string().optional().default('').transform(sanitize),
});

export const holdSchema = z.object({
  reason: safeString(5, 'Reason must be at least 5 characters'),
  type: z.string().min(1, 'Hold type is required'),
});

export const paymentSchema = z.object({
  amount: z.number().positive('Amount must be positive'),
  reference: safeString(1, 'Reference is required'),
  description: safeString(1, 'Description is required'),
  channel: z.string().min(1, 'Payment channel is required'),
});

export const transcriptRequestSchema = z.object({
  type: z.string().min(1, 'Request type is required'),
  notes: z.string().optional().default('').transform(sanitize),
});

// ─── Validate helper ────────────────────────────────────────────────────────────

/**
 * Validate data against a Zod schema.
 * Returns `{ success: true, data }` or `{ success: false, error }` with a
 * user-friendly message from the first failing field.
 */
export function validate<T>(schema: z.ZodType<T>, data: unknown):
  | { success: true; data: T }
  | { success: false; error: string } {
  const result = schema.safeParse(data);
  if (result.success) {
    return { success: true, data: result.data };
  }
  const firstIssue = result.error.issues[0];
  return { success: false, error: firstIssue.message };
}
