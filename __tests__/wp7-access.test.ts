import React from 'react';
import {readFileSync} from 'node:fs';
import {execFileSync} from 'node:child_process';
import ts from 'typescript';
import {describe,it,expect,vi} from 'vitest';
import {UserRole} from '../types';
import {canAccessRoleOrPermission} from '../utils/accessControl';
function source(file:string) {
 const text=process.env.WP7_SOURCE_REF ? execFileSync('git',['show',process.env.WP7_SOURCE_REF+':'+file],{encoding:'utf8'}) : readFileSync(new URL('../'+file,import.meta.url),'utf8');
 return ts.createSourceFile(file,text,ts.ScriptTarget.Latest,true,ts.ScriptKind.TSX);
}
function find<T extends ts.Node>(s:ts.Node,p:(n:ts.Node)=>boolean):T[]{const out:T[]=[];function v(n:ts.Node){if(p(n))out.push(n as T);ts.forEachChild(n,v);}v(s);return out;}
function evaluate(text:string,deps:Record<string,any>){
 const js=ts.transpileModule('const evaluated='+text,{compilerOptions:{jsx:ts.JsxEmit.React,target:ts.ScriptTarget.ES2022,module:ts.ModuleKind.None}}).outputText;
 return new Function(...Object.keys(deps),js+';return evaluated')(...Object.values(deps));
}
describe('actual route and menu gates',()=>{
 it.each([['guardian',UserRole.GUARDIAN,true],['guardian',UserRole.STUDENT,false],['guardian',UserRole.TUTOR,false],['registration-status',UserRole.REGISTRAR,true],['registration-status',UserRole.TUTOR,false]])('%s role %s admitted %s',(path,role,admitted)=>{
  const s=source('App.tsx');
  const route=find<ts.JsxSelfClosingElement>(s,n=>ts.isJsxSelfClosingElement(n)&&n.tagName.getText(s)==='Route'&&n.attributes.properties.some(p=>ts.isJsxAttribute(p)&&p.name.getText(s)==='path'&&p.initializer?.getText(s)===JSON.stringify(path)))[0];
  const roleGate=find<ts.JsxAttribute>(route,n=>ts.isJsxAttribute(n)&&n.name.getText(s)==='allowed')[0];
  const allowed=evaluate((roleGate.initializer as ts.JsxExpression).expression!.getText(s),{UserRole});
  const decl=find<ts.VariableDeclaration>(s,n=>ts.isVariableDeclaration(n)&&n.name.getText(s)==='RoleRoute')[0];
  const Navigate=vi.fn();const child=React.createElement('main');
  const guard=evaluate(decl.initializer!.getText(s),{React,Navigate,canAccessRoleOrPermission,useAuth:()=>({user:{id:'actor',role,permissions:[]}})});
  const result=guard({allowed,children:child});
  expect(result.type===Navigate).toBe(!admitted);
 });
 it.each([UserRole.REGISTRAR,UserRole.TUTOR])('Registrar-only sidebar branch for %s',(role)=>{
  const s=source('components/Sidebar.tsx');
  const expressions=find<ts.JsxExpression>(s,n=>ts.isJsxExpression(n)&&!!n.expression&&n.expression.getText(s).startsWith('user?.role === UserRole.REGISTRAR')&&n.expression.getText(s).includes('registration-status'));
  if (!expressions.length) { expect(role).not.toBe(UserRole.REGISTRAR); return; }
  expect(expressions).toHaveLength(1);
  const item=evaluate(expressions[0].expression!.getText(s),{React,UserRole,user:{role},NavItem:()=>null,isActive:()=>false,onClose:()=>{}});
  if(role===UserRole.REGISTRAR)expect(item.props.label).toBe('Registration Status');else expect(item).toBe(false);
 });
});
