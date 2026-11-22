import {it,expect,vi,beforeEach,afterEach} from 'vitest';
import React from 'react';
import {renderToStaticMarkup} from 'react-dom/server';
import ts from 'typescript';
import {source,expression,declarations} from './wp7c-source';
import * as identity from '../utils/staffIdentity';
import {getSchedules,getSchedulesForCourses,saveSchedule} from '../services/api/systemService';
import {getStudentRegisteredCourseIds,getAcademicConfig,getStudentRegistrationConfig} from '../services/api/academicService';
import {fetchMountedCourses,fetchCourses,fetchStaffUsers} from '../services/dataService';
import {UserRole} from '../types';

const raw={id:73,course:22,course_code:'RIGHT',course_title:'Right Course',day_of_week:'Monday',start_time:'08:00:00',end_time:'09:30:00',venue:'Room A',tutor:31,tutor_name:'Ama Shared'};
const form={courseId:'22',courseCode:'RIGHT',courseTitle:'Right Course',dayOfWeek:'Monday',startTime:'08:00',endTime:'09:30',venue:'Room A',tutorId:'31'};
const json=(data:any)=>new Response(JSON.stringify(data),{status:200});
beforeEach(()=>vi.stubGlobal('sessionStorage',{getItem:()=> 'local:fxb-test',setItem:vi.fn(),removeItem:vi.fn()}));
afterEach(()=>{vi.unstubAllGlobals();vi.useRealTimers();});

function harness(overrides:any={}){
  const env:any={React,UserRole,...identity,user:{id:'document-999',userId:31,role:UserRole.ADMIN},isStudent:false,isTutor:false,canWrite:true,
    form:{...form},editing:null,selectedOfferingId:'',mountedCourses:[],catalogData:[],staffData:[],schedules:[],
    fetchFullSchedule:getSchedules,fetchSchedulesForCourses:getSchedulesForCourses,fetchStudentRegisteredCourseIds:getStudentRegisteredCourseIds,
    fetchAcademicConfig:getAcademicConfig,getStudentRegistrationConfig,fetchMountedCourses,fetchCourses,fetchStaffUsers,saveSchedule,
    EMPTY_FORM:{courseId:'',courseCode:'',courseTitle:'',dayOfWeek:'Monday',startTime:'08:00',endTime:'10:00',venue:'',tutorId:''},
    detectConflicts:()=>null,showToast:vi.fn(),setLoading:vi.fn(),setShowModal:vi.fn(),setConflictWarning:vi.fn(),setSaving:vi.fn(),setDeleteId:vi.fn(),setDeleting:vi.fn(),deleteSchedule:vi.fn(),loadData:vi.fn(),
    ...overrides};
  for(const [setter,key] of [['setSchedules','schedules'],['setMountedCourses','mountedCourses'],['setCatalogData','catalogData'],['setStaffData','staffData'],['setForm','form'],['setEditing','editing'],['setSelectedOfferingId','selectedOfferingId']])
    env[setter]=vi.fn((value:any)=>{env[key]=typeof value==='function'?value(env[key]):value;});
  return {env,call:async(name:string,...args:any[])=>{const deps={...env};delete deps[name];return declarations('pages/Timetable.tsx',[name],deps)[name](...args);}};
}
function transport(tutor:any=31){
  const fetch=vi.fn(async(url:any,options:any={})=>{
    if(options.method)return json(raw);
    if(String(url).includes('/staff-profiles/'))return json({count:0,next:null,results:[]});
    if(String(url).includes('/course-offerings/'))return json({count:1,next:null,results:[{id:11,course:22,course_code:'RIGHT',course_title:'Right Course',tutor,tutor_firebase_uid:'UID-31',year:2026,semester:'1'}]});
    if(String(url).includes('/courses/'))return json({count:2,next:null,results:[{id:11,code:'WRONG',title:'Wrong Course'},{id:22,code:'RIGHT',title:'Right Course'}]});
    return json({count:1,next:null,results:[raw]});
  });vi.stubGlobal('fetch',fetch);return fetch;
}

it('Admin picker uses actual mounted instances and selection defeats offering/course collision',async()=>{
  transport();const h=harness();await h.call('loadData');expect(h.env.mountedCourses.map((c:any)=>c.id)).toEqual(['11']);
  await h.call('handleFormChange',{courseId:'11'});
  expect(h.env.form).toMatchObject({courseId:'22',courseCode:'RIGHT',courseTitle:'Right Course',tutorId:'31'});
  expect(h.env.selectedOfferingId).toBe('11');
});
it('real Add handler POSTs a course/user FK payload and closes after save',async()=>{
  const fetch=transport();const h=harness();await h.call('handleSave');
  const write=fetch.mock.calls.find(c=>(c as any)[1]?.method) as any;
  expect(write[1].method).toBe('POST');expect(JSON.parse(write[1].body)).toMatchObject({course:22,tutor:31,start_time:'08:00'});
  expect(h.env.setShowModal).toHaveBeenCalledWith(false);
});
it('Edit preserves existing tutor even when mounted tutor changed, then PATCHes canonical FKs',async()=>{
  const fetch=transport(32);const h=harness();await h.call('loadData');
  const slot={...form,id:'73',tutorId:'99'};await h.call('openEditModal',slot);await h.call('handleFormChange',{venue:'New room'});await h.call('handleSave');
  const write=fetch.mock.calls.find(c=>(c as any)[1]?.method) as any;
  expect(write[0]).toMatch(/\/73\/$/);expect(write[1].method).toBe('PATCH');expect(JSON.parse(write[1].body)).toMatchObject({course:22,tutor:99,venue:'New room'});
});
it('changing the course in Edit uses the offering User FK, not UID alias',async()=>{
  transport(32);const h=harness();await h.call('loadData');await h.call('openEditModal',{...form,id:'73',tutorId:'99'});
  await h.call('handleFormChange',{courseId:'11'});expect(h.env.form.tutorId).toBe('32');
});
it('Edit of an orphaned mount keeps a selected course option and its tutor',async()=>{
  transport();const h=harness();await h.call('openEditModal',{...form,id:'73',tutorId:'99'});
  const ast=source('pages/Timetable.tsx');let select='';function visit(n:ts.Node){if(ts.isJsxElement(n)&&n.openingElement.tagName.getText(ast)==='select'&&n.getText(ast).includes('Select a course'))select=n.getText(ast);ts.forEachChild(n,visit);}visit(ast);
  const html=renderToStaticMarkup(expression(select,{...h.env,handleFormChange:vi.fn()}));
  expect(html).toContain('RIGHT');expect(html).toMatch(/<option[^>]*selected=""[^>]*>RIGHT/);expect(h.env.form.tutorId).toBe('99');
});
it.each(['UID-31',0])('invalid offering tutor refuses actual selection/save and retains data: %s',async tutor=>{
  const fetch=transport(tutor);const h=harness();await h.call('loadData');await h.call('handleFormChange',{courseId:'11'});await h.call('handleSave');
  expect(fetch.mock.calls.filter(c=>(c as any)[1]?.method)).toHaveLength(0);
  expect(h.env.showToast).toHaveBeenCalledWith("This course's tutor has no linked account; assign the tutor again in Course Manager.",'error');
  expect(h.env.form.venue).toBe('Room A');expect(h.env.setShowModal).not.toHaveBeenCalledWith(false);
});
it('unassigned offering tutor can save as null',async()=>{
  const fetch=transport(null);const h=harness();await h.call('loadData');await h.call('handleFormChange',{courseId:'11'});await h.call('handleSave');
  const write=fetch.mock.calls.find(c=>(c as any)[1]?.method) as any;expect(JSON.parse(write[1].body).tutor).toBeNull();
});
it.each(['08:00:00','08:30:00','16:30:00'])('serializer row shows in its starting-hour grid cell: %s',async time=>{
  vi.stubGlobal('fetch',vi.fn(async()=>json({count:1,next:null,results:[{...raw,start_time:time}]})));
  const schedules=await getSchedules();const ast=source('pages/Timetable.tsx');const text=ast.text.slice(ast.text.indexOf('  const grid:'),ast.text.indexOf('  const getTutorName'));
  const grid=expression(`(()=>{${text};return grid;})()`,{schedules,DAYS:['Monday'],TIME_SLOTS:['08:00','16:00']});
  expect(grid.Monday[time.slice(0,2)+':00'].map((s:any)=>s.id)).toEqual(['73']);
});
it('grid tutor display uses schedule name when role-scoped staff list is empty',async()=>{
  transport();const h=harness({canWrite:false});await h.call('loadData');
  const ast=source('pages/Timetable.tsx');let line='';function visit(n:ts.Node){if(ts.isJsxElement(n)&&n.openingElement.tagName.getText(ast)==='p'&&n.getText(ast).includes("split(' ').slice(-1)"))line=n.getText(ast);ts.forEachChild(n,visit);}visit(ast);
  const helpers=declarations('pages/Timetable.tsx',['getTutorName'],h.env);
  expect(renderToStaticMarkup(expression(line,{...h.env,...helpers,entry:h.env.schedules[0]}))).toContain('Shared');
});
it.each(['Timetable','Dashboard'])('%s uses canonical /me User PK for own classes, never a colliding document id',async page=>{
  transport();const schedules=await getSchedules();const user={id:'31',userId:32,role:UserRole.TUTOR};
  const ast=source(`pages/${page}.tsx`);let callback='';function visit(n:ts.Node){if(ts.isCallExpression(n)&&ts.isPropertyAccessExpression(n.expression)&&n.expression.name.text==='filter'&&n.arguments[0]?.getText(ast).includes('s.tutorId'))callback=n.arguments[0].getText(ast);ts.forEachChild(n,visit);}visit(ast);
  expect(callback).not.toBe('');const predicate=expression(callback,{user,...identity});
  expect(schedules.filter(predicate)).toEqual([]);expect([{...schedules[0],tutorId:'32'}].filter(predicate)).toHaveLength(1);
  const missing=expression(callback,{user:{id:undefined},...identity});expect([{id:'x',tutorId:undefined}].filter(missing)).toEqual([]);
  for(const userId of [undefined,'',0,'0','UID',-1,1.5]){
    const invalid=expression(callback,{user:{id:'31',userId},...identity});expect([{tutorId:'31'}].filter(invalid)).toEqual([]);
  }
});
it('Dashboard real tutor loader feeds its own mapped slot into the existing next-class queue',async()=>{
  vi.useFakeTimers();vi.setSystemTime(new Date('2026-11-23T07:00:00Z'));transport();
  const setUpcomingClasses=vi.fn(),setNextClassLabel=vi.fn();
  const helpers=declarations('pages/Dashboard.tsx',['getDayNumber','getDayName'],{});
  const queue=declarations('pages/Dashboard.tsx',['processScheduleQueue'],{...helpers,setUpcomingClasses,setNextClassLabel}).processScheduleQueue;
  await declarations('pages/Dashboard.tsx',['initScheduleMonitoring'],{...identity,isStudent:false,isTutor:true,user:{id:'document-999',userId:31},fetchFullSchedule:getSchedules,processScheduleQueue:queue}).initScheduleMonitoring();
  expect(setUpcomingClasses).toHaveBeenCalledWith([expect.objectContaining({id:'73',tutorId:'31',startTime:'08:00'})]);expect(setNextClassLabel).toHaveBeenCalledWith('Today');
});
it('Calendar consumes mapped transport time while retaining recurring expansion',async()=>{
  transport();const rows=await getSchedules();const fn=declarations('pages/AcademicCalendar.tsx',['expandClassesToMonth'],{DAY_MAP:{Monday:1},toYmd:(y:number,m:number,d:number)=>`${y}-${m+1}-${d}`}).expandClassesToMonth;
  const events=fn(rows,2026,10);expect(events.length).toBeGreaterThan(0);expect(events[0].title).toBe('RIGHT (08:00)');
});
it.each([false,true])('student loader keeps latest closed period or empty state, no config=%s',async noConfig=>{
  const fetch=vi.fn(async(url:any)=>{
    const path=String(url);if(path.includes('/academic-config/current/'))return new Response('{}',{status:404});
    if(path.includes('/academic-config/latest/'))return noConfig?new Response('{}',{status:404}):json({academic_year:'2026/2027',semester:'1',is_open:false});
    if(path.includes('/academic-config/'))return json({count:0,next:null,results:[]});
    if(path.includes('/registrations/'))return json({count:2,next:null,results:[2025,2026].map((year,i)=>({id:i+1,registration_type:'REGULAR',offering_detail:{id:i+1,course:11+i,course_code:'C'+i,year,semester:'1'}}))});
    if(path.includes('/class-schedules/'))return json({count:1,next:null,results:[raw]});
    return json({count:0,next:null,results:[]});
  });vi.stubGlobal('fetch',fetch);const h=harness({isStudent:true,canWrite:false,user:{id:'S1',role:UserRole.STUDENT}});await h.call('loadData');
  const calls=fetch.mock.calls.map(c=>String(c[0])).filter(url=>url.includes('/class-schedules/'));
  if(noConfig){expect(calls).toEqual([]);expect(h.env.schedules).toEqual([]);}else{expect(calls).toHaveLength(1);expect(calls[0]).toContain('course_ids=12');expect(calls[0]).not.toContain('11');}
});
it('refused delete announces the existing error and retains confirmation',async()=>{
  const h=harness({deleteId:'73',deleteSchedule:vi.fn().mockRejectedValue(new Error('This course belongs to another department.'))});await h.call('handleDelete');
  expect(h.env.showToast).toHaveBeenCalledWith('This course belongs to another department.','error');expect(h.env.setDeleteId).not.toHaveBeenCalled();
});
it('clash warning compares minutes for non-padded times',()=>{
  const fn=declarations('pages/Timetable.tsx',['detectConflicts'],{schedules:[{...form,id:'73',startTime:'09:00',endTime:'10:00'}]}).detectConflicts;
  expect(fn({...form,startTime:'9:30',endTime:'11:00'})).toContain('Tutor already has RIGHT');
});
it('changed native controls have matching label associations',()=>{
  const ast=source('pages/Timetable.tsx');const labels: string[]=[];const ids:string[]=[];
  function visit(n:ts.Node){if(ts.isJsxOpeningElement(n)||ts.isJsxSelfClosingElement(n)){const tag=n.tagName.getText(ast);for(const a of n.attributes.properties)if(ts.isJsxAttribute(a)&&a.initializer&&ts.isStringLiteral(a.initializer)){
    if(tag==='label'&&a.name.getText(ast)==='htmlFor')labels.push(a.initializer.text);if(['input','select'].includes(tag)&&a.name.getText(ast)==='id')ids.push(a.initializer.text);
  }}ts.forEachChild(n,visit);}visit(ast);expect(labels).toHaveLength(5);expect(new Set(labels).size).toBe(5);for(const label of labels)expect(ids).toContain(label);
});
