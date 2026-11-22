import { readFileSync,existsSync,readdirSync } from 'node:fs';
import { chromium } from 'playwright';
import React from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import ts from 'typescript';
import {beforeAll,afterAll,describe,it,expect} from 'vitest';
import {source,nodes,expression,Box} from './wp7c-source';
let browser:any;
beforeAll(async()=>{browser=await chromium.launch({headless:true});});
afterAll(async()=>{await browser?.close();});
function pageMarkup(file:string) {
  const ast=source(file);let jsx='';
  function visit(n:ts.Node){if(ts.isVariableDeclaration(n)&&['Login','ForgotPassword'].includes(n.name.getText(ast))&&n.initializer&&ts.isArrowFunction(n.initializer)&&ts.isBlock(n.initializer.body)){
    const ret=n.initializer.body.statements.find(ts.isReturnStatement);jsx=ret?.expression?.getText(ast)||'';
  }ts.forEachChild(n,visit);}visit(ast);
  const deps:any={React,Date,identifier:'',password:'',loading:false,authLoading:false,error:'',submitted:false,passkeySupported:false,webAuthnSupported:false,
    SCHOOL_ASSETS:{name:'College',schoolName:'College',logo:'/logo.png'},NurseIllustration:()=>null,BookIllustration:()=>null,
    Link:({to,children,...props}:any)=>React.createElement('a',{href:to,...props},children),handleLogin:()=>{},handleSubmit:()=>{},setIdentifier:()=>{},setPassword:()=>{}};
  // JSX-only rendering uses the real page markup, with dormant action closures.
  return renderToStaticMarkup(expression(jsx,deps));
}
function skipAnchor(){return readFileSync(new URL('../index.html',import.meta.url),'utf8').match(/<a href="#main-content"[^>]*>Skip to content<\/a>/)![0];}
async function documentFor(markup:string){
  const context=await browser.newContext();await context.route('**/*',(route:any)=>route.abort());const page=await context.newPage();
  await page.setContent('<!doctype html><html><body>'+skipAnchor()+markup+'</body></html>');return {page,context};
}
describe('standalone labels and skip navigation',()=>{
  it('Layout keeps its unique main target without making the container a tab stop',()=>{
    const {found}=nodes('Layout.tsx',n=>ts.isJsxOpeningElement(n)&&n.tagName.getText()==='main');
    expect(found).toHaveLength(1);expect(found[0].getText()).toContain('id="main-content"');expect(found[0].getText()).not.toContain('tabIndex');
  });
  it.each(['pages/Login.tsx','pages/ForgotPassword.tsx'])('%s associates every input with its visible label',async file=>{
    const {page,context}=await documentFor(pageMarkup(file));
    const labels=await page.locator('input').evaluateAll((inputs:HTMLInputElement[])=>inputs.map(input=>({id:input.id,labels:Array.from(input.labels||[]).map(l=>l.textContent?.trim())})));
    expect(labels.length).toBeGreaterThan(0);expect(labels.every((l:any)=>l.id&&l.labels.some((s:string)=>s.length>0))).toBe(true);await context.close();
  });
  it.each(['pages/Login.tsx','pages/ForgotPassword.tsx'])('%s has one main target and activation moves focus beyond the skip link',async file=>{
    const {page,context}=await documentFor(pageMarkup(file));expect(await page.locator('main#main-content').count()).toBe(1);
    expect(await page.locator('main#main-content[tabindex="-1"]').count()).toBe(0);
    if(existsSync(new URL('../utils/skipLink.ts',import.meta.url))){
      const script=ts.transpileModule(readFileSync(new URL('../utils/skipLink.ts',import.meta.url),'utf8').replace(/export /g,''),{compilerOptions:{target:ts.ScriptTarget.ES2022,module:ts.ModuleKind.None}}).outputText;
      await page.addScriptTag({content:script+'\ninstallSkipLinkFocus();'});
    }
    await page.keyboard.press('Tab');expect(await page.evaluate(()=>document.activeElement?.textContent)).toBe('Skip to content');
    await page.keyboard.press('Enter');expect(await page.evaluate(()=>document.querySelector('main')?.contains(document.activeElement))).toBe(true);
    await page.keyboard.press('Tab');expect(await page.evaluate(()=>document.activeElement?.tagName)).not.toBe('BODY');await context.close();
  });
});
const consumers=['components/Sidebar.tsx','pages/Dashboard.tsx','pages/Profile.tsx','pages/AdminPrivileges.tsx','pages/user-management/UserDataTable.tsx','pages/StudentDirectory.tsx','pages/StudentProfile.tsx','pages/StudentPromotions.tsx','pages/Attendance.tsx','pages/GenerateTranscript.tsx'];
function avatarNodes(file:string){return nodes(file,n=>ts.isJsxSelfClosingElement(n)&&((n.tagName.getText()==='img'&&n.getText().includes('avatarUrl'))||n.tagName.getText()==='InitialsAvatar'));}
describe('real avatar consumer JSX',()=>{
  for(const file of consumers)it.each(['empty','legacy','photo'])('%s '+file+' preserves photos and keeps initials local',async kind=>{
    let InitialsAvatar:any;
    if(existsSync(new URL('../components/ui/InitialsAvatar.tsx',import.meta.url))){const modulePath='../components/ui/InitialsAvatar';InitialsAvatar=(await import(modulePath)).default;}
    const {ast,found}=avatarNodes(file);expect(found.length).toBeGreaterThan(0);
    const person={name:'Ada Mensah',avatarUrl:kind==='empty'?'':kind==='legacy'?'https://ui-avatars.com/api/?name=Ada':'https://photos.example.invalid/ada.png'};
    for(const node of found){
      const html=renderToStaticMarkup(expression(node.getText(ast),{React,InitialsAvatar,u:person,user:person,student:person,selectedUser:person,encodeURIComponent}));
      if(kind==='photo')expect(html).toContain('https://photos.example.invalid/ada.png');
      else {expect(html).not.toContain('ui-avatars.com');expect(html).toContain('AM');expect(html).not.toContain('<img');}
    }
  });
  it('does not construct ui-avatars URLs in production source roots',()=>{
    const root=new URL('../',import.meta.url);const files:string[]=[];
    function scan(relative:string){for(const entry of readdirSync(new URL(relative+'/',root),{withFileTypes:true})){const file=relative+'/'+entry.name;if(entry.isDirectory())scan(file);else if(/\.tsx?$/.test(file))files.push(file);}}
    for(const dir of ['pages','components','services','utils','hooks'])scan(dir);files.push('App.tsx','Layout.tsx');
    expect(files.filter(file=>{
      const saved=new URL('test-results/wp7c-20261120/base/'+file+'.txt',root);
      const path=process.env.WP7C_BASE&&existsSync(saved)?saved:new URL(file,root);
      return /https?:\/\/ui-avatars\.com|\/\/ui-avatars\.com/.test(readFileSync(path,'utf8'));
    })).toEqual([]);
  });
});
describe('score input branches',()=>{
  const {ast,found}=nodes('pages/ResultsEntry.tsx',n=>ts.isJsxSelfClosingElement(n)&&n.tagName.getText()==='input'&&/handleManualEntry|handleMaxScoreInputChange/.test(n.getText()));
  it.each(found.map((node,index)=>({node,index})))('input branch $index names its component and student (or shared maximum)',({node})=>{
    const deps:any={React,comp:{id:'quiz',label:'Quiz',weight:15,maxScore:20},student:{name:'Ada Mensah',studentId:'ST1',id:'8'},result:{examScore:5},
      singleScoreLabel:'Practical Score / 100',maxScoreInputs:{quizMax:'20',midsemMax:'25'},isLocked:false,isHODOrAdmin:true,isCaOnlyEntryMode:false,caMaxScoresLocked:false,canEditComponentMax:()=>true,getScoreForComponent:()=>5,
      handleManualEntry:()=>{},handleMaxScoreInputChange:()=>{},commitMaxScoreChange:()=>{},resetMaxScoreInput:()=>{}};
    const html=renderToStaticMarkup(expression(node.getText(ast),deps));expect(html).toContain('aria-label=');
    if(node.getText(ast).includes('handleManualEntry'))expect(html).toContain('Ada Mensah');else expect(html).toContain('Quiz');
  });
});
