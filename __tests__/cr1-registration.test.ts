import {it,expect,vi} from 'vitest';
import React from 'react';
import {renderToStaticMarkup} from 'react-dom/server';
import {readFileSync,existsSync} from 'node:fs';
import {declarations} from './wp7c-source';
import RegistrationStatus from '../components/dashboard/RegistrationStatus';
import {registrationWindow} from '../utils/registrationWindow';
const read=(file:string)=>readFileSync(new URL('../'+file,import.meta.url),'utf8');
it('real banner permits cleared late entry when the manual switch is closed',()=>{
 const html=renderToStaticMarkup(React.createElement(RegistrationStatus,{academicYear:'2026/2027',semester:'1',closeDate:'2000-01-01',isOpenManual:false,window:{...registrationWindow({isOpen:false,closeAt:'2000-01-01',decision:'CLEARED'}),settled:true}}));
 expect(html).not.toMatch(/Registration Not Yet Open|Registration Window Closed/);expect(html).toContain('Registration Open');
});
it('real banner never advertises open for pending clearance before its scheduled deadline',()=>{
 const html=renderToStaticMarkup(React.createElement(RegistrationStatus,{academicYear:'2098/2099',semester:'1',closeDate:'2099-01-01',isOpenManual:true,window:{...registrationWindow({isOpen:true,closeAt:'2099-01-01',decision:'PENDING'}),settled:true}}));
 expect(html).not.toContain('Registration Open');
});
it('the student route has no hidden configuration controls or save path',()=>{
 const source=read('pages/CourseRegistration.tsx');expect(source).not.toContain('Setup Courses');expect(source).not.toMatch(/configMode|saveAcademicConfig|saveSessionConfig/);
});
it('banner consumes the shared late-mode result before a future deadline',()=>{
 const window={...registrationWindow({isOpen:true,closeAt:'2099-01-01',decision:'NORMAL',lateMode:true}),settled:true};
 const html=renderToStaticMarkup(React.createElement(RegistrationStatus,{academicYear:'2098/2099',semester:'1',closeDate:'2099-01-01',isOpenManual:true,window}));
 expect(html).not.toContain('Registration Open');expect(html).toContain('Registration Window Closed');
});
it.each(['PENDING','CLEARED'] as const)('real page gate, selector and dashboard badge agree after the boundary: %s',decision=>{
 const window={...registrationWindow({isOpen:false,closeAt:'2000-01-01',decision}),decision};
 const state=declarations('pages/CourseRegistration.tsx',['canSubmitRegularRegistration'],{isRegisteredInSession:false,registrationWindow:window});
 expect(state.canSubmitRegularRegistration).toBe(decision==='CLEARED');
 const selected=vi.fn();
 const selector=declarations('pages/CourseRegistration.tsx',['toggleStudentSelection'],{isRegisteredInSession:false,registrationWindow:window,
  mountedInstances:[{courseId:'1',academicYear:'2026/2027',semester:'1',type:'ELECTIVE'}],masterConfig:{academicYear:'2026/2027',semester:'1'},courseCatalog:[],referredCourses:[],setSelectedCourses:selected});
 selector.toggleStudentSelection('1');expect(selected).toHaveBeenCalledTimes(decision==='CLEARED'?1:0);
 const badge=declarations('pages/Dashboard.tsx',['sessionOpen'],{isStudent:true,registrationWindow:window,sessionConfig:{isOpen:false},academicConfig:{isOpen:false}});
 expect(badge.sessionOpen).toBe(decision==='CLEARED');
});
it('individual staging sends exactly one atomic mount request',async()=>{
 const bulk=vi.fn(async(_items:any[])=>[{mountMeta:{isUpdate:false}},{mountMeta:{isUpdate:false}}]);const single=vi.fn();
 const deps:any={isReadOnly:false,setupUnlocked:true,allTutorsAssigned:true,canMountForProgramme:true,setSaving:vi.fn(),
  stagedCourses:[{courseId:'1',type:'CORE',tutorId:'2'},{courseId:'3',type:'CORE',tutorId:'2'}],academicYear:'2026/2027',semester:'1',programmeId:'P1',level:'100',
  bulkMountOfferings:bulk,mountCourseInstance:single,showToast:vi.fn(),setStagedCourses:vi.fn(),setSelectedIds:vi.fn(),setStage:vi.fn(),loadData:vi.fn(),onMountingChanged:vi.fn()};
 await declarations('components/AdminCourseMounting.tsx',['handleSaveSession'],deps).handleSaveSession();
 expect(bulk).toHaveBeenCalledTimes(1);expect(single).not.toHaveBeenCalled();expect(bulk.mock.calls[0][0]).toHaveLength(2);
});
it('bulk open uses one atomic request and keeps its client deadline check',async()=>{
 const bulk=vi.fn(),single=vi.fn();const deps:any={isReadOnly:false,setupUnlocked:true,currentMounted:[{id:'1'},{id:'2'}],bulkDeadline:'2099-01-01T12:00',
  setProcessing:vi.fn(),bulkUpdateRegistration:bulk,updateCourseOffering:single,setMounted:vi.fn(),showToast:vi.fn(),onMountingChanged:vi.fn()};
 await declarations('components/AdminCourseMounting.tsx',['handleBulkRegistrationUpdate'],deps).handleBulkRegistrationUpdate(true);
 expect(bulk).toHaveBeenCalledTimes(1);expect(single).not.toHaveBeenCalled();
});
it('only verified dead paths are removed',()=>{
 for(const f of ['pages/course-registration/AdminConfigPanel.tsx','pages/course-registration/types.ts','components/admin/CourseMounting.tsx',
 'hooks/useCourses.ts','hooks/queries/useRegistrations.ts','components/RegistrationProgressWidget.tsx','components/DeadlineAlert.tsx'])expect(existsSync(new URL('../'+f,import.meta.url))).toBe(false);
 expect(read('components/admin/BulkMountPanel.tsx')).not.toMatch(/function (CloneResitCard|TrailGenerationCard|BulkMountPanel)\(/);
 expect(read('hooks/queries/keys.ts')).not.toContain('REGISTRATION_KEYS');
});
