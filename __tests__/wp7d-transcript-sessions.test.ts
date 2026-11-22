import React from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import { readFileSync } from 'node:fs';
import ts from 'typescript';
import { describe, it, expect, vi } from 'vitest';
import { orderTranscript } from '../utils/transcriptOrdering';
import type { TranscriptResponse, TranscriptYear } from '../types';

vi.mock('@react-pdf/renderer', () => {
  const el = (name: string) => (props: any) => React.createElement(name, props, props.children);
  return { Document:el('pdf-document'),Page:el('pdf-page'),View:el('pdf-view'),Text:el('pdf-text'),
    StyleSheet:{create:(s:unknown)=>s},Font:{registerHyphenationCallback:vi.fn()} };
});
import { StudentResultSlipPDF } from '../components/pdf/StudentResultSlipPDF';

function block(programmeYear: number, academicSessionLabel: string): TranscriptYear {
  return { programmeYear, academicSessionLabel, semesters:[{
    semesterLabel:'FIRST SEMESTER',semesterType:'REGULAR',sequence:1,
    semesterGpa:3,cumulativeGpa:3,semesterCreditCount:3,cumulativeCreditCount:3,
    results:[{resultId:academicSessionLabel,courseCode:'COURSE-'+academicSessionLabel,courseTitle:'Course '+academicSessionLabel,
      creditUnits:3,score:72,gradeLetter:'B',gradePoint:3,attemptNumber:1,isActiveForGpa:true,gradingType:'STANDARD'}],
  }] };
}

function fixture(years: TranscriptYear[]): TranscriptResponse {
  return {studentId:'WP7D',studentName:'Test Student',programme:'RGN',dateOfAdmission:null,
    generatedAt:'2026-11-21T10:00:00Z',finalCgpa:3,totalCreditsEarned:9,gradingScales:[],glossary:{},years};
}

function freeze<T>(value:T):T {
  if(value && typeof value==='object') {
    for(const child of Object.values(value)) freeze(child);
    Object.freeze(value);
  }
  return value;
}

describe('WP7d real transcript ordering', () => {
  it('O1 retains repeated programme years and does not mutate frozen input', () => {
    const input=freeze(fixture([block(1,'2025/2026'),block(1,'2024/2025'),block(2,'2026/2027')]));
    const original=structuredClone(input);
    const output=orderTranscript(input);
    expect(output.years.map(y=>[y.programmeYear,y.academicSessionLabel])).toEqual([[1,'2024/2025'],[1,'2025/2026'],[2,'2026/2027']]);
    expect(input).toEqual(original);
  });
  it('O2 retains a sparse programme year', () => {
    expect(orderTranscript(fixture([block(2,'2025/2026')])).years[0].programmeYear).toBe(2);
  });
  it('O3 preserves the complete ordinary cohort and frozen nested semesters', () => {
    const ordered=fixture([block(1,'2024/2025'),block(2,'2025/2026'),block(3,'2026/2027')]);
    expect(orderTranscript(freeze(fixture([ordered.years[2],ordered.years[0],ordered.years[1]])))).toEqual(ordered);
  });
});

describe('WP7d real PDF component filtering', () => {
  it.each([null,'FIRST SEMESTER'])('P1 restricts the repeated year to its selected session, semester=%s', filteredSemesterId => {
    const transcript=freeze(fixture([block(1,'2024/2025'),block(1,'2025/2026'),block(2,'2026/2027')]));
    const html=renderToStaticMarkup(React.createElement(StudentResultSlipPDF,{
      transcript,filteredYear:1,filteredSessionLabel:'2025/2026',filteredSemesterId,
    } as any));
    expect(html).toContain('COURSE-2025/2026');
    expect(html).not.toContain('COURSE-2024/2025');
    expect(html).not.toContain('COURSE-2026/2027');
    expect(html.match(/Year 1 —/g)).toHaveLength(1);
  });
});

// Execute the actual page memo/handler bodies, isolating transport and setters.
function pageFunction(pageName:string, variable:string):string {
  const page=ts.createSourceFile(pageName,readFileSync(new URL('../pages/'+pageName,import.meta.url),'utf8'),ts.ScriptTarget.Latest,true);
  let source='';
  function visit(node:ts.Node) {
    if(ts.isVariableDeclaration(node)&&node.name.getText(page)===variable) {
      const init=node.initializer!;
      source=ts.isCallExpression(init)&&init.expression.getText(page)==='useMemo' ? init.arguments[0].getText(page) : init.getText(page);
    }
    ts.forEachChild(node,visit);
  }
  visit(page);
  if(!source)throw Error('Missing real page function '+variable);
  return ts.transpileModule('const target='+source+';', {compilerOptions:{target:ts.ScriptTarget.ES2022,module:ts.ModuleKind.None}}).outputText+';return target;';
}

describe('WP7d real page download wiring', () => {
  it('V1 Save copy carries the reachable year/session selection into the service', async () => {
    const transcript=fixture([block(1,'2025/2026')]);
    const orderedTranscript=new Function('transcript','orderTranscript',pageFunction('ViewResult.tsx','orderedTranscript'))(transcript,orderTranscript)();
    const downloadResultSlip=vi.fn().mockResolvedValue(undefined);
    const deps={orderedTranscript,selectedYearKey:'1|2025/2026',selectedSemester:'ALL',ALL:'ALL',downloadResultSlip};
    await new Function(...Object.keys(deps),pageFunction('ViewResult.tsx','handleSaveCopy'))(...Object.values(deps))();
    expect(downloadResultSlip).toHaveBeenCalledWith(orderedTranscript,'Test Student',1,undefined,'2025/2026');
  });
  it('T1 GenerateTranscript passes repeated real years to the official PDF service', async () => {
    const transcript=fixture([block(1,'2024/2025'),block(1,'2025/2026'),block(2,'2026/2027')]);
    const orderedTranscript=new Function('transcript','orderTranscript',pageFunction('GenerateTranscript.tsx','orderedTranscript'))(transcript,orderTranscript)();
    const downloadOfficialTranscript=vi.fn().mockResolvedValue(undefined);
    const refetchTranscript=vi.fn().mockResolvedValue({data:transcript,error:null});
    const deps={orderedTranscript,refetchTranscript,orderTranscript,setIsDownloading:vi.fn(),downloadOfficialTranscript,showToast:vi.fn()};
    await new Function(...Object.keys(deps),pageFunction('GenerateTranscript.tsx','handleDownload'))(...Object.values(deps))();
    expect(downloadOfficialTranscript).toHaveBeenCalledOnce();
    expect(downloadOfficialTranscript.mock.calls[0][0].years.map((y:TranscriptYear)=>y.programmeYear)).toEqual([1,1,2]);
  });
});
