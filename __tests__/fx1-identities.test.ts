import {it,expect,vi} from 'vitest';
import React from 'react';
import {renderToStaticMarkup} from 'react-dom/server';
import {declarations,source,expression} from './wp7c-source';
import ts from 'typescript';
import {buildStaffIdentityIndex} from '../utils/staffIdentity';
const A={id:'7',userId:12,firebaseUid:'UID-A',name:'Ama Shared'},B={id:'12',userId:30,firebaseUid:'UID-B',name:'Bella Shared'};
for(const file of ['Attendance','TutorEvaluation'])for(const reverse of [false,true]){
 it(`${file} resolves UID/User keys with collision, reverse=${reverse}`,async()=>{
  const keys=['UID-A','12','UID-B','30','unknown'];const catalog=keys.map((_,i)=>({id:String(i),course:{code:'FX'+i,title:'Test',credits:3}}));
  const mounts=keys.map((key,i)=>({mountId:'m'+i,courseId:String(i),courseCode:'FX'+i,tutorId:key,academicYear:'2026/2027',semester:'1'}));
  const rows=vi.fn();const deps:any={buildStaffIdentityIndex,user:{id:'S1'},academicYearStart:(s:string)=>s?.slice(0,4),
   fetchStudents:async()=>[],fetchMountedCourses:async()=>({raw:mounts}),fetchAcademicConfig:async()=>({academicYear:'2026/2027',semester:'1'}),fetchStaffUsers:async()=>reverse?[B,A]:[A,B],
   fetchDebarmentThreshold:async()=>21,fetchCourses:async()=>catalog,getAttendanceToday:async()=>({date:'2026-11-22'}),loadAttendanceForCourse:vi.fn(),
   fetchAssessmentConfig:async()=>({semester:'1'}),fetchStudentRegistrations:async()=>mounts.map(m=>({mountId:m.mountId})),fetchStudentAssessments:async()=>[],
   setLoading:vi.fn(),setDebarmentThreshold:vi.fn(),setServerDate:vi.fn(),setAllStudents:vi.fn(),setCourseList:rows,setSelectedCourse:vi.fn(),
   setConfig:vi.fn(),setActiveSemester:vi.fn(),setActiveYear:vi.fn(),setSubmittedIds:vi.fn(),setCourseRows:rows};
  await declarations(`pages/${file}.tsx`,[file==='Attendance'?'initData':'loadData'],deps)[file==='Attendance'?'initData':'loadData']();
  expect(rows).toHaveBeenCalled();expect(rows.mock.calls[0][0].map((x:any)=>x.tutorName)).toEqual(['Ama Shared','Ama Shared','Bella Shared','Bella Shared','Unassigned']);
 });
}
it('StaffAnalytics table joins identical surnames by stable tutor id',()=>{
 const ast=source('pages/StaffAnalytics.tsx');let callback='';
 function visit(n:ts.Node){if(ts.isCallExpression(n)&&n.expression.getText(ast)==='staffUsers.map')callback=n.arguments[0].getText(ast);ts.forEachChild(n,visit);}visit(ast);
 const stats=[{id:'7',name:'Shared',totalResults:2,passRate:50,totalAssessments:1,avgRating:3},{id:'12',name:'Shared',totalResults:9,passRate:100,totalAssessments:4,avgRating:5}];
 const render=expression(callback,{React,tutorStats:stats});
 const html=renderToStaticMarkup(React.createElement('tbody',null,[A,B].map(render)));
 expect(html).toMatch(/Ama Shared[\s\S]*?>2<[\s\S]*Bella Shared[\s\S]*?>9</);
});
