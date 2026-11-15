import { existsSync, readdirSync, readFileSync } from 'node:fs';
import { join, resolve } from 'node:path';
import ts from 'typescript';
import { describe, expect, it } from 'vitest';

const root = resolve(import.meta.dirname, '..');
const livePage = join(root, 'pages', 'user-management', 'index.tsx');
const source = ts.createSourceFile(livePage, readFileSync(livePage, 'utf8'), ts.ScriptTarget.Latest, true);

function findNodes<T extends ts.Node>(rootNode: ts.Node, matches: (node: ts.Node) => node is T): T[] {
  const nodes: T[] = [];
  const visit = (node: ts.Node) => {
    if (matches(node)) nodes.push(node);
    ts.forEachChild(node, visit);
  };
  visit(rootNode);
  return nodes;
}

function toasts(node: ts.Node) {
  return findNodes(node, ts.isCallExpression).filter((call) => call.expression.getText(source) === 'showToast');
}

function credentialsBranch() {
  const branches = findNodes(source, ts.isIfStatement).filter(
    (node) => node.expression.getText(source) === 'result.credentials.length > 0' && node.elseStatement,
  );
  expect(branches).toHaveLength(1);
  return branches[0];
}

describe('admin user management cleanup', () => {
  it('keeps the Admin route on the live directory and removes the legacy page', () => {
    const app = readFileSync(join(root, 'App.tsx'), 'utf8');
    expect(app).toMatch(/const UserManagement\s*=\s*lazy\(\(\)\s*=>\s*import\('\.\/pages\/user-management'\)\)/);
    expect(app).toContain('<Route path="admin/users" element={<RoleRoute allowed={[UserRole.ADMIN]}><UserManagement />');
    expect(existsSync(livePage)).toBe(true);
    expect(readdirSync(join(root, 'pages'))).not.toContain('UserManagement.tsx');
  });

  it('uses a credential-free success toast at the actual single-user call site', () => {
    const calls = toasts(credentialsBranch().thenStatement);
    expect(calls).toHaveLength(1);
    expect(calls[0].arguments.map((arg) => arg.getText(source))).toEqual([
      '`User ${createdUser.name} created successfully with ID: ${createdUser.id}. Temporary password shown in the dialog.`',
      "'success'",
    ]);
    expect(toasts(source).map((call) => call.getText(source)).join('\n')).not.toMatch(/\btempPassword\b/);
  });

  it('preserves the existing-account message and the credential dialog wiring', () => {
    const branch = credentialsBranch();
    const calls = toasts(branch.elseStatement!);
    expect(calls).toHaveLength(1);
    expect(calls[0].getText(source)).toContain('Existing auth account was not changed.');
    expect(branch.thenStatement.getText(source)).toContain('setCreatedCredentials(result.credentials)');

    const modal = findNodes(source, ts.isJsxSelfClosingElement).find(
      (node) => node.tagName.getText(source) === 'TemporaryCredentialsModal',
    );
    expect(modal?.getText(source)).toContain('credentials={createdCredentials}');
    expect(modal?.getText(source)).toContain('onClose={() => setCreatedCredentials([])}');
    const implementation = findNodes(source, ts.isVariableDeclaration).find(
      (node) => node.name.getText(source) === 'TemporaryCredentialsModal',
    );
    const dialog = implementation?.getText(source);
    expect(dialog).toContain('isOpen={credentials.length > 0}');
    expect(dialog).toContain('{item.tempPassword}');
    expect(dialog).toContain('onClick={copyAll}>Copy All');
    expect(dialog).toContain('onClick={onClose}>Done');
  });
});
