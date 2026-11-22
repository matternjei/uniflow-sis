import { readFileSync } from 'node:fs';
import ts from 'typescript';
import React from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import { describe, it, expect, vi } from 'vitest';
import { RegistrationType, ResultStatus, UserRole, AuditAction } from '../types';

// Execute the page's real memo/handlers/JSX without adding a DOM dependency.
function load(file: string, names: string[], deps: Record<string, any>) {
  const root = process.env.WP7B_BASE ? '../test-results/wp7b-20261120/base/' : '../';
  const source = ts.createSourceFile(file, readFileSync(new URL(root+file+(process.env.WP7B_BASE ? '.txt' : ''), import.meta.url), 'utf8'), ts.ScriptTarget.Latest, true);
  const pieces: string[] = [];
  function visit(n: ts.Node) {
    if (ts.isFunctionDeclaration(n) && n.name && names.includes(n.name.text)) pieces.push(n.getText(source));
    if (ts.isVariableDeclaration(n) && names.includes(n.name.getText(source))) pieces.push('const '+n.getText(source)+';');
    ts.forEachChild(n, visit);
  }
  visit(source);
  const js = ts.transpileModule(pieces.join('\n'), { compilerOptions: { target: ts.ScriptTarget.ES2022, jsx: ts.JsxEmit.React, module: ts.ModuleKind.None } }).outputText;
  return new Function(...Object.keys(deps), js+';return {'+names.join(',')+'};')(...Object.values(deps));
}
const course = {code:'NUR101',title:'Nursing',credits:3,department:'Nursing'};
const reg = (mountId: string | undefined, registrationType=RegistrationType.TRAIL) => ({id:'catalog-1',course,mountId,academicYear:'2026/2027',semester:'1',registrationType});
const result = (mountId: string | undefined, registrationType=RegistrationType.RESIT, extra={}) => ({id:'result-1',courseCode:'NUR101',mountId,registrationType,semesterId:registrationType===RegistrationType.REGULAR?'2026_2027_1':'2026_2027_1_RESIT',status:ResultStatus.PUBLISHED,score:50,...extra});
function grouped(regs:any[], results:any[]) {
  return load('pages/StudentResults.tsx', ['isResitRegistration','semesterIdFor','sessionKeyFromResult','groupedSessions'], {
    RegistrationType,ResultStatus,useMemo:(fn:any)=>fn(),allRegistrations:regs,allResults:results,activeConfig:null,courseCatalog:[],
  }).groupedSessions as Record<string, any[]>;
}
const rows = (sessions:Record<string,any[]>) => Object.values(sessions).flat();
describe('#10 actual Results session grouping',()=>{
  it('M1 numeric registration and migrated Firestore regular result stay released',()=>{
    const actual=rows(grouped([reg('100',RegistrationType.REGULAR)],[result('2026_2027_1_NUR101',RegistrationType.REGULAR)]));
    expect(actual).toHaveLength(1);expect(actual[0].isReleased).toBe(true);
  });
  it('S2 same numeric mount prefers the registration family before another family',()=>{
    const actual=rows(grouped([reg('100',RegistrationType.REGULAR)],[result('100'),result('100',RegistrationType.REGULAR,{id:'regular-result'})]));
    expect(actual[0].result.id).toBe('regular-result');
  });
  it('TRAIL registration plus published RESIT on its mount is one released row',()=>{
    const actual=rows(grouped([reg('101')],[result('101')]));
    expect(actual).toHaveLength(1);expect(actual[0].isReleased).toBe(true);expect(actual[0].result.id).toBe('result-1');
  });
  it('different present mount IDs cannot fall back to course and family',()=>{
    const actual=rows(grouped([reg('101',RegistrationType.RESIT)],[result('102')]));
    expect(actual).toHaveLength(2);expect(actual[0].result).toBeUndefined();expect(actual[1].isReleased).toBe(true);
  });
  it.each([[undefined,'101'],['101',undefined],[undefined,undefined]])('missing mount fallback equates TRAIL/RESIT (%s/%s)',(a,b)=>{
    const actual=rows(grouped([reg(a)],[result(b)]));expect(actual).toHaveLength(1);expect(actual[0].isReleased).toBe(true);
  });
  it('REGULAR/REGULAR remains released',()=>{
    const actual=rows(grouped([reg('100',RegistrationType.REGULAR)],[result('100',RegistrationType.REGULAR)]));
    expect(actual).toHaveLength(1);expect(actual[0].isReleased).toBe(true);
  });
  it('two resit mounts of the same course retain their own published result',()=>{
    const actual=rows(grouped([reg('101',RegistrationType.RESIT),reg('102',RegistrationType.RESIT)],
      [result('101'),result('102',RegistrationType.RESIT,{id:'result-2',score:40})]));
    expect(actual).toHaveLength(2);expect(actual.map(row=>row.result.id)).toEqual(['result-1','result-2']);
  });
  it.each([{courseCode:'OTHER'},{semesterId:'2025_2026_1_RESIT'}])('fallback preserves course and period %j',(different)=>{
    const actual=rows(grouped([reg(undefined)],[result(undefined,RegistrationType.RESIT,different)]));
    expect(actual).toHaveLength(2);expect(actual[0].result).toBeUndefined();
  });
  it('regular verified row and pending TRAIL row stay separate for same course/period',()=>{
    const sessions=grouped([reg('100',RegistrationType.REGULAR),reg('101')],[result('100',RegistrationType.REGULAR)]);
    expect(sessions['2026/2027 Session (Semester 1)'][0].isReleased).toBe(true);
    expect(sessions['2026/2027 Session (Semester 1 Resit)'][0].result).toBeUndefined();
  });
  it('missing mount fallback never attaches a REGULAR result to TRAIL',()=>{
    const actual=rows(grouped([reg(undefined)],[result(undefined,RegistrationType.REGULAR)]));
    expect(actual).toHaveLength(1);expect(actual[0].result).toBeUndefined();
  });
});

function harness(initial:any[]) {
  const states=[...initial];let index=0;
  return {states,reset:()=>{index=0;},useState:(value:any)=>{const i=index++;if(!(i in states))states[i]=value;return [states[i],(next:any)=>{states[i]=next;}];}};
}
const Box=({children}:any)=>React.createElement('div',null,children);
const Button=({children,...props}:any)=>React.createElement('button',{onClick:props.onClick},children);
function find(node:any, text:string):any {
  if(!node||typeof node!=='object')return undefined;
  if(node.props?.children===text)return node;
  for(const child of React.Children.toArray([node.props?.children,node.props?.footer])){const found=find(child,text);if(found)return found;}
}
const sem={id:'1',label:'First',semesterType:'REGULAR',semesterNumber:1};
function resitResponse(count:number,dryRun:boolean) {
  return {dryRun,regularSemester:sem,resitSemester:{...sem,id:'2',semesterType:'RESIT'},unverifiedServiceSources:count,
    offeringsToClone:[{courseCode:'NUR101',courseTitle:'Nursing',level:100,programmeId:'Nursing'}],offeringsAlreadyExist:[],offeringsToCloneCount:1,offeringsAlreadyExistCount:0,
    studentsWithFailures:count+1,failedCourseCount:count+1,registrationsToCreate:count+1,registrationsAlreadyExist:0,
    students:['verified-A',...Array.from({length:count},(_,i)=>'unverified-B'+i)].map(studentId=>({studentId,studentName:studentId,failedCourses:[{courseCode:'NUR101',score:40,grade:'F',registrationExisting:false}]})),
    offeringsCloned:['source-1'],mountsCreated:['101'],registrationsCreated:['verified-A:NUR101',...Array.from({length:count},(_,i)=>'unverified-B'+i+':NUR101')]};
}
describe('#4 actual resit preview and completion',()=>{
  it.each([0,1,2].flatMap(count=>['preview','completion'].map(phase=>({count,phase}))))('reports unverified rows %j',async ({count,phase})=>{
    const h=harness(['1',null,null,null]);const mutateAsync=vi.fn().mockResolvedValueOnce(resitResponse(count,true)).mockResolvedValueOnce(resitResponse(count,false));
    const {ResitSetupCard}=load('components/admin/BulkMountPanel.tsx',['ResitSetupCard','PreviewMetric'],{
      React,useState:h.useState,useEffect:()=>{},useSetupResitWorkflow:()=>({isPending:false,mutateAsync}),useActiveSession:()=>({activeSemester:sem}),
      Card:Box,Button,Badge:Box,SemesterSelect:()=>null,HelpHint:()=>null,EmptyState:Box,Modal:({isOpen,children,footer}:any)=>isOpen?React.createElement('div',null,children,footer):null,
    });
    const render=()=>{h.reset();return ResitSetupCard({regularSemesters:[sem],resitSemesters:[{...sem,id:'2',parentSemester:'1'}]});};
    await find(render(),'Preview Resit Setup').props.onClick();
    const preview=renderToStaticMarkup(render());
    const warning=`${count} failed result(s) had no verified service-course source.`;
    if(phase==='preview'){if(count)expect(preview).toContain(warning);else expect(preview).not.toContain('had no verified');}
    expect(preview).toContain('verified-A');if(count)expect(preview).toContain('unverified-B');
    await find(render(),'Confirm Setup').props.onClick();
    const complete=renderToStaticMarkup(render());
    if(phase==='completion'){if(count)expect(complete).toContain(warning);else expect(complete).not.toContain('had no verified');}
    expect(complete).not.toContain('not copied for those students');
    expect(mutateAsync.mock.calls.map(([body])=>body)).toEqual([{regularSemesterId:1,dryRun:true},{regularSemesterId:1,dryRun:false}]);
  });
});

describe('#14 actual import completion',()=>{
  it.each([0,2])('shows Kept inactive=%s from the import response',async count=>{
    const file={name:'history.csv',size:100};const validation={errors:[],validRows:2,rejectedRows:0,totalRows:2,affectedStudents:1,duplicatesFound:0,affectedAcademicYears:['2026/2027']};
    const h=harness(['ALUMNI_WITH_SCORES',file,validation,null,'',false,false]);
    const bulkImportPastResults=vi.fn().mockResolvedValue({created:2,skipped:0,inactiveAttempts:count,studentsCreated:0,offeringsCreated:0,registrationsCreated:0,errors:[]});
    const {PastRecordsImport}=load('pages/PastRecordsImport.tsx',['MAX_FILE_SIZE','MODE_COPY','Stat','PastRecordsImport'],{
      React,useState:h.useState,useRef:()=>({current:null}),useAuth:()=>({user:{id:'admin',role:UserRole.ADMIN}}),useToast:()=>({showToast:vi.fn()}),
      UserRole,AuditAction,bulkImportPastResults,logAudit:vi.fn(),extractErrorMessage:()=>'',PageHeader:()=>null,Card:Box,Badge:Box,Button,Navigate:()=>null,
    });
    const render=()=>{h.reset();return PastRecordsImport();};
    await find(render(),'Import').props.onClick();
    const html=renderToStaticMarkup(render());
    expect(html).toMatch(new RegExp('>'+count+'</div><div[^>]*>Kept inactive'));
    if(count)expect(html).toContain('Another attempt for the same course counts for GPA instead.');else expect(html).not.toContain('Another attempt for the same course counts for GPA instead.');
    expect(bulkImportPastResults).toHaveBeenCalledWith(file,'ALUMNI_WITH_SCORES');
  });
});
