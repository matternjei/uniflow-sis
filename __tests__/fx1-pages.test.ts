import {it,expect,vi,afterEach} from 'vitest';
import React from 'react';
import {renderToStaticMarkup} from 'react-dom/server';
import ts from 'typescript';
import {source,expression,declarations,Box} from './wp7c-source';
import {fetchSessionConfig} from '../services/api/systemService';
const state=vi.hoisted(()=>({role:'STUDENT',paystackLoaded:vi.fn()}));
vi.mock('../context/AuthContext',()=>({useAuth:()=>({user:{id:'S1',role:state.role}})}));
vi.mock('../services/api/institutionService',()=>({useInstitution:()=>({})}));
vi.mock('../services/pdfService',()=>({renderInstitutionPDF:vi.fn()}));
vi.mock('../services/dataService',()=>({recordPayment:vi.fn(),fetchStudentPayments:vi.fn(),fetchAcademicConfig:vi.fn(),getStudentBill:vi.fn(),getStudentBillItems:vi.fn(),checkHoldsForAction:vi.fn(),getActiveHolds:vi.fn(),fetchSessionConfig:vi.fn(),updateBillPayment:vi.fn()}));
vi.mock('@paystack/inline-js',()=>{state.paystackLoaded();return {default:vi.fn()};});
vi.mock('../components/ui',()=>({PageHeader:({actions}:any)=>React.createElement('header',null,actions),Card:({children}:any)=>React.createElement('div',null,children),Button:({children}:any)=>React.createElement('button',null,children),Badge:({children}:any)=>React.createElement('span',null,children),DataTable:()=>null,Modal:()=>null,EmptyState:()=>null}));
afterEach(()=>{vi.unstubAllEnvs();vi.unstubAllGlobals();});
it.each(['STUDENT','ADMIN'])('Payments remains offline with a configured Paystack key: %s',async role=>{
 vi.stubEnv('VITE_PAYSTACK_PUBLIC_KEY','pk_test_123456789');vi.resetModules();state.role=role;state.paystackLoaded.mockClear();
 const Payments=(await import('../pages/Payments')).default;const html=renderToStaticMarkup(React.createElement(Payments));
 expect(html).not.toContain('Make Payment');expect(html).not.toContain('VITE_PAYSTACK_PUBLIC_KEY');
 expect(html.includes('Payment processing is temporarily unavailable.')).toBe(role!=='ADMIN');expect(state.paystackLoaded).not.toHaveBeenCalled();
});
it.each([false,true])('Payments deadline uses the real session transport, fee precedence=%s',async hasFee=>{
 vi.stubGlobal('sessionStorage',{getItem:()=> 'local:fx-test'});
 vi.stubGlobal('fetch',vi.fn(async()=>new Response(JSON.stringify({count:1,next:null,results:[{academic_year:'2026/2027',semester:'1',registration_close_at:'2026-11-30T12:00:00Z',fee_deadline:hasFee?'2026-11-25':null}]}))));
 const setFeeDeadline=vi.fn();await declarations('pages/Payments.tsx',['loadConfig'],{fetchAcademicConfig:async()=>({academicYear:'2026/2027',semester:'1'}),fetchSessionConfig,
  deriveSemesterId:(y:string,s:string)=>y.replace('/','_')+'_'+s,setAcademicYear:vi.fn(),setSemesterId:vi.fn(),setFeeDeadline}).loadConfig();
 expect(setFeeDeadline).toHaveBeenCalledWith(hasFee?'25 November 2026':'30 November 2026');
});
function returnMarkup(file:string,name:string,deps:any){
 const ast=source(file);let jsx='';function visit(n:ts.Node){if(ts.isVariableDeclaration(n)&&n.name.getText(ast)===name&&n.initializer&&ts.isArrowFunction(n.initializer)&&ts.isBlock(n.initializer.body)){
 const ret=n.initializer.body.statements.find(ts.isReturnStatement);jsx=ret?.expression?.getText(ast)||'';}ts.forEachChild(n,visit);}visit(ast);return expression(jsx,{React,...deps});
}
it.each([0,2])('live and downloaded exam register show only a nonzero held-off count: %s',count=>{
 const data:any={academicYear:'2026/2027',semester:'1',students:[],courses:[],summary:{students:0,courses:0,heldOff:count},heldOff:[]};
 const deps:any={data,user:{role:'ADMIN'},UserRole:{ADMIN:'ADMIN',HOD:'HOD'},academicYear:'2026/2027',semester:'1',department:'',programme:'',level:'',loading:false,error:null,
  isAdmin:true,departments:[],programmes:[],filteredProgrammes:[],LEVELS:['100'],students:[],courses:[],summary:data.summary,
  PageHeader:Box,Card:Box,Button:Box,Badge:Box,EmptyState:Box,load:vi.fn(),download:vi.fn(),setAcademicYear:vi.fn(),setSemester:vi.fn(),setDepartment:vi.fn(),setProgramme:vi.fn(),setLevel:vi.fn()};
 const live=renderToStaticMarkup(returnMarkup('pages/ExamRegister.tsx','ExamRegister',deps));
 const html=declarations('pages/ExamRegister.tsx',['escapeHtml','studentCourses','academicYearOf','buildRegisterHtml'],{}).buildRegisterHtml(data);
 const text=`${count} student(s) are not on this register because of an exam hold.`;
 if(count){expect(live).toContain(text);expect(html).toContain(text);expect(live).toContain('role="status"');}else{expect(live).not.toContain('because of an exam hold');expect(html).not.toContain('because of an exam hold');}
});
it('result-slip filenames distinguish year and session without changing ALL',async()=>{
 const ast=source('services/pdfService.ts');let body='';function visit(n:ts.Node){if(ts.isFunctionDeclaration(n)&&n.name?.text==='downloadResultSlip')body=n.getText(ast);ts.forEachChild(n,visit);}visit(ast);
 body=body.replace('export async function','async function').replace("await import('../components/pdf/StudentResultSlipPDF')","({StudentResultSlipPDF:()=>null})").replace("await import('../firebaseConfig')","({auth:{currentUser:null}})");
 // Recompile with a captured download function to inspect the actual filename argument.
 const downloadPDF=vi.fn();const fn=await expression(`(async()=>{${body};return downloadResultSlip;})()`,{React,downloadPDF,logAudit:vi.fn(),AuditAction:{TRANSCRIPT_DOWNLOADED:'DOWNLOAD'}});
 const transcript:any={studentId:'S1',years:[{semesters:[{semesterLabel:'Semester 1'}]}]};
 for(const [year,session] of [[1,'2024/2025'],[1,'2025/2026'],[2,'2025/2026']] as const)await fn(transcript,'Student',year,'Semester 1',session);
 await fn(transcript,'Student');
 const names=downloadPDF.mock.calls.map(c=>c[1]);expect(new Set(names.slice(0,3)).size).toBe(3);expect(names[3]).toBe('RESULT_SLIP_S1_ALL.pdf');
});
it.each(['pages/AlumniPortal.tsx','pages/TranscriptRequests.tsx','pages/RequestManagement.tsx'])('existing upload error is announced: %s',file=>{
 const ast=source(file);let paragraph='';function visit(node:ts.Node){if(ts.isJsxElement(node)&&node.openingElement.tagName.getText(ast)==='p'&&node.getText(ast).includes('{uploadError}'))paragraph=node.getText(ast);ts.forEachChild(node,visit);}visit(ast);
 expect(paragraph).not.toBe('');const html=renderToStaticMarkup(expression(paragraph,{React,uploadError:'School sign-in error'}));
 expect(html).toContain('role="alert"');expect(html).toContain('School sign-in error');
});
