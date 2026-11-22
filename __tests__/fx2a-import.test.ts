import {it,expect,vi,beforeEach,afterEach} from 'vitest';
import React from 'react';
import {renderToStaticMarkup} from 'react-dom/server';
import ts from 'typescript';
import {declarations,source,expression} from './wp7c-source';
import {validatePastResultsImport,bulkImportPastResults} from '../services/api/resultService';
import {extractErrorMessage} from '../utils/errorMessages';

beforeEach(()=>vi.stubGlobal('sessionStorage',{getItem:()=> 'local:fx2-test',setItem:vi.fn(),removeItem:vi.fn()}));
afterEach(()=>vi.unstubAllGlobals());

it('Current Student actual download has optional Course Level with aligned sample values',()=>{
 const {MODE_COPY}=declarations('pages/PastRecordsImport.tsx',['MODE_COPY'],{});
 const downloadText=vi.fn();declarations('pages/PastRecordsImport.tsx',['handleDownloadTemplate'],{mode:'CURRENT_STUDENT',MODE_COPY,downloadText}).handleDownloadTemplate();
 const text=downloadText.mock.calls[0][1] as string;const [header,...rows]=text.trim().split('\n').map(line=>line.trim().split(','));
 const courseLevel=header.indexOf('Course Level');expect(courseLevel).toBeGreaterThan(-1);
 for(const cells of rows){expect(cells).toHaveLength(header.length);expect(cells[courseLevel]).toBe('');expect(cells[header.indexOf('Level')]).toBe('200');
  expect(cells[header.indexOf('Current Programme Year')]).toBe('2');expect(cells[header.indexOf('Academic Year')]).toBe('2024/2025');
  expect(cells[header.indexOf('Registration Type (REGULAR/RESIT/TRAIL)')]).toBe('REGULAR');expect(Number(cells[header.indexOf('Total Score')])).toBeGreaterThan(0);}
});
it('course-level instruction is visible only in Current Student mode',()=>{
 const ast=source('pages/PastRecordsImport.tsx');let text='';
 function visit(n:ts.Node){if(ts.isJsxExpression(n)&&n.expression?.getText(ast).includes("Level is the student's current level"))text=n.expression.getText(ast);ts.forEachChild(n,visit);}visit(ast);
 expect(text).not.toBe('');
 for(const mode of ['CURRENT_STUDENT','ALUMNI_WITH_SCORES','ALUMNI_SERVICE_ONLY']){
  const html=renderToStaticMarkup(React.createElement(React.Fragment,null,expression(text,{React,mode})));
  expect(html.includes('Course Level')).toBe(mode==='CURRENT_STUDENT');
 }
});
it.each(['ALUMNI_WITH_SCORES','ALUMNI_SERVICE_ONLY'])('guard: other template remains without Course Level: %s',mode=>{
 const {MODE_COPY}=declarations('pages/PastRecordsImport.tsx',['MODE_COPY'],{});
 expect(MODE_COPY[mode].template).not.toContain('Course Level');
 if(mode==='ALUMNI_SERVICE_ONLY')expect(MODE_COPY[mode].template.split('\n')[0]).toBe('Student ID,Student Name,Email,Programme Code');
 else expect(MODE_COPY[mode].template).toContain('OLD 302,"Nursing, Midwifery and Ethics",3,68,REGULAR,1');
});
it.each(['handleValidate','handleImport'])('guard: actual transport and page handler display informative server detail: %s',async name=>{
 const detail='CSV parsing failed: Columns "Student ID" and "Index Number" both mean student_id; keep one.';
 vi.stubGlobal('fetch',vi.fn(async()=>new Response(JSON.stringify({detail,errors:[detail.slice(20)]}),{status:400})));
 const showToast=vi.fn(),setLocalError=vi.fn();const selectedFile=new File(['x'],'history.csv',{type:'text/csv'});
 const deps:any={selectedFile,mode:'CURRENT_STUDENT',validation:{validRows:1},validatePastResultsImport,bulkImportPastResults,extractErrorMessage,
  setValidating:vi.fn(),setImporting:vi.fn(),setImportResult:vi.fn(),setLocalError,setValidation:vi.fn(),showToast};
 await declarations('pages/PastRecordsImport.tsx',[name],deps)[name]();
 expect(setLocalError).toHaveBeenLastCalledWith(detail);expect(showToast).toHaveBeenLastCalledWith(detail,'error');
});
