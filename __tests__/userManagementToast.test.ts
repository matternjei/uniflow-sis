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

function creationReporter() {
  const declaration = findNodes(source, ts.isVariableDeclaration).find(
    node => node.name.getText(source) === 'reportCreationResult',
  );
  expect(declaration).toBeDefined();
  return declaration!;
}

describe('admin user management cleanup', () => {
  it('keeps the Admin route on the live directory and removes the legacy page', () => {
    const app = readFileSync(join(root, 'App.tsx'), 'utf8');
    expect(app).toMatch(/const UserManagement\s*=\s*lazy\(\(\)\s*=>\s*import\('\.\/pages\/user-management'\)\)/);
    expect(app).toContain('<Route path="admin/users" element={<RoleRoute allowed={[UserRole.ADMIN]}><UserManagement />');
    expect(existsSync(livePage)).toBe(true);
    expect(readdirSync(join(root, 'pages'))).not.toContain('UserManagement.tsx');
  });

  it('uses credential-free outcome counts in the shared toast', () => {
    const calls = toasts(creationReporter());
    expect(calls).toHaveLength(1);
    expect(calls[0].getText(source)).toContain('result.created');
    expect(calls[0].getText(source)).toContain('skipped.length');
    expect(toasts(source).map(call => call.getText(source)).join(' ')).not.toMatch(/\btempPassword\b/);
  });

  it('keeps confirmed credentials in the separate credential dialog', () => {
    expect(creationReporter().getText(source)).toContain('setCreatedCredentials(result.credentials)');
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
