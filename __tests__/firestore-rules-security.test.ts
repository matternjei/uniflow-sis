import { describe, expect, it } from 'vitest';
import { readFileSync } from 'node:fs';
import { dirname, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';

const rules = readFileSync(resolve(dirname(fileURLToPath(import.meta.url)), '../firestore.rules'), 'utf8');

const denyRuleFor = (collection: string) =>
  `match /${collection}/{document=**} { allow read, write: if false; }`;

describe('Firestore security rules hardening', () => {
  it('keeps only auth and support metadata writable by browser clients', () => {
    expect(rules).toContain('match /user_auth_map/{uid}');
    expect(rules).toContain('match /users/{userId}');
    expect(rules).toContain('match /mail_queue/{docId}');
  });

  it('denies direct SIS result and registration reads and writes', () => {
    expect(rules).toContain(denyRuleFor('results'));
    expect(rules).toContain(denyRuleFor('registrations'));
    expect(rules).toContain(denyRuleFor('student_bills'));
    expect(rules).toContain(denyRuleFor('payments'));
  });

  it('denies direct attendance, clinical, notification, and audit collections', () => {
    expect(rules).toContain(denyRuleFor('attendance'));
    expect(rules).toContain(denyRuleFor('clinical_attendance'));
    expect(rules).toContain(denyRuleFor('notifications'));
    expect(rules).toContain(denyRuleFor('audit_logs'));
  });
});
