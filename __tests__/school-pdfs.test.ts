import { describe, it, expect, vi } from 'vitest';
import React from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
vi.mock('@react-pdf/renderer', () => {
  const el = (tag: string) => (p: any) => React.createElement(tag,p,p.children);
  return { Document:el('pdf-document'), Page:el('pdf-page'), View:el('pdf-view'), Text:el('pdf-text'), Image:el('pdf-image'),
    StyleSheet:{create:(s:any)=>s}, Font:{registerHyphenationCallback:vi.fn()} };
});
import Transcript from '../components/pdf/TranscriptPDF';
import Board from '../components/pdf/BoardReportPDF';
import Finance from '../components/pdf/FinanceReportPDF';
import Graduation from '../components/pdf/GraduationListPDF';
import Registration from '../components/pdf/CourseRegistrationPDF';
import Official from '../components/pdf/OfficialTranscriptPDF';
import Receipt from '../components/pdf/PaymentReceiptPDF';
const fake = {name:'Test School',shortName:'Test School',displayName:'Test School',signoffName:'Test School',footerName:'Test School',
  subtitle:'Test Faculty',address:'Test Town',contact:'123',website:'test.example',email:'office@test.example',headOfInstitution:'Test Head',accountEmailDomain:'test.example'};
const transcript = {studentId:'S1',studentName:'Student',programme:'Nursing',dateOfAdmission:null,generatedAt:'2026-11-21',years:[],
  finalCgpa:0,totalCreditsEarned:0,gradingScales:[],glossary:{}};
const cases: [string,any,any,string[]][] = [
 ['transcript',Transcript,{studentName:'Student',studentId:'S1',cumulativeGPA:'0.00',sessions:[],gpaHistory:[]},['Bolga NTC','School of Nursing and Midwifery']],
 ['board',Board,{report:{generatedAt:'2026-11-21',totalStudents:0,rows:[]}},['Bolga NTC — School of Nursing and Midwifery','Bolga NTC — Academic Board Report']],
 ['finance',Finance,{semesterId:'',summary:null,balances:[]},['Bolga NTC — Finance Office','Bolga NTC — Finance Report · CONFIDENTIAL']],
 ['graduation',Graduation,{records:[]},['Bolga NTC','School of Nursing and Midwifery','Bolga NTC — Graduation List']],
 ['registration',Registration,{studentName:'Student',studentId:'S1',programme:'Nursing',level:'100',academicYear:'2026',semester:'1',courses:[],date:'2026-11-21'},['Nursing Training College, Bolgatanga','NTC Bolgatanga — Student Information System']],
 ['official',Official,{transcript},['NURSING TRAINING COLLEGE','Nursing Training College, Bolgatanga.','info@ntcbolga.com']],
 ['receipt',Receipt,{schoolName:'Nursing Training College, Bolgatanga',studentName:'Student',studentId:'S1',transactionRef:'R1',date:'2026-11-21',amount:1,description:'Fee'},['Nursing Training College, Bolgatanga — Payment Receipt']],
];
describe.each(cases)('%s branding', (_name,Component,props,literals) => {
 it('keeps complete literal NTC text and metadata',()=>{
   const html=renderToStaticMarkup(React.createElement(Component,props));
   for(const text of literals) expect(html).toContain(text);
   if(['transcript','board','finance','graduation'].includes(_name)) expect(html).toContain('author="Bolga NTC"');
   if(_name==='official') expect(html).toContain('title="Transcript - Student"');
 });
 it('uses supplied second-school values with no NTC leakage',()=>{
   const html=renderToStaticMarkup(React.createElement(Component,{...props,institution:fake,
     ...(_name==='receipt'?{schoolName:fake.displayName}:{}),...(_name==='official'?{transcript:{...transcript,institution:fake}}:{})}));
   expect(html).toContain('Test School');
   expect(html).not.toMatch(/bolga|ntc|winifred|233382097440|school of nursing and midwifery/i);
 });
});
it('official transcript retains its server row while using resolved deployment extras',()=>{
 const server={...fake,name:'Server Row Name',headOfInstitution:'Server Head',email:'server@row.example'};
 const html=renderToStaticMarkup(React.createElement(Official,{transcript:{...transcript,institution:server},institution:{...fake,name:'Stale Name',headOfInstitution:'Stale Head'}} as any));
 expect(html).toContain('SERVER ROW NAME');expect(html).toContain('Server Head');expect(html).toContain('server@row.example');
 expect(html).not.toContain('STALE NAME');expect(html).not.toContain('Stale Head');expect(html).toContain('Test School.');
});
