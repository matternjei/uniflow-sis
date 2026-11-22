import { readFileSync } from 'node:fs';
import ts from 'typescript';
import React from 'react';

export function source(file:string) {
  const root=process.env.WP7C_BASE?'../test-results/wp7c-20261120/base/':'../';
  return ts.createSourceFile(file,readFileSync(new URL(root+file+(process.env.WP7C_BASE?'.txt':''),import.meta.url),'utf8'),ts.ScriptTarget.Latest,true);
}
export function nodes(file:string,predicate:(node:ts.Node)=>boolean) {
  const ast=source(file),found:ts.Node[]=[];
  function visit(node:ts.Node){if(predicate(node))found.push(node);ts.forEachChild(node,visit);}visit(ast);
  return {ast,found};
}
export function expression(text:string,deps:Record<string,any>={}) {
  const js=ts.transpileModule('const value=('+text+');',{compilerOptions:{target:ts.ScriptTarget.ES2022,jsx:ts.JsxEmit.React,module:ts.ModuleKind.None}}).outputText;
  return new Function(...Object.keys(deps),js+';return value;')(...Object.values(deps));
}
export function declarations(file:string,names:string[],deps:Record<string,any>) {
  const {ast,found}=nodes(file,n=>ts.isVariableDeclaration(n)&&names.includes(n.name.getText())||ts.isFunctionDeclaration(n)&&!!n.name&&names.includes(n.name.text));
  const text=found.map(n=>ts.isVariableDeclaration(n)?'const '+n.getText(ast)+';':n.getText(ast)).join('\n');
  const js=ts.transpileModule(text,{compilerOptions:{target:ts.ScriptTarget.ES2022,jsx:ts.JsxEmit.React,module:ts.ModuleKind.None}}).outputText;
  return new Function(...Object.keys(deps),js+';return {'+names.join(',')+'};')(...Object.values(deps));
}
export const Box=({children}:any)=>React.createElement('div',null,children);
