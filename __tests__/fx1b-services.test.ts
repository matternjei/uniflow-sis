import {it, expect, vi, beforeEach, afterEach} from 'vitest';
import {getSchedules, getSchedulesForCourses, saveSchedule, fetchActiveCoursesForEntry} from '../services/api/systemService';
import {getMe} from '../services/api/authService';
import {fetchMountedCourses} from '../services/dataService';

export const schedule = {id: 73, course: 11, course_code: 'FXB101', course_title: 'Nursing', day_of_week: 'Monday',
  start_time: '08:00:00', end_time: '09:30:00', venue: 'Room A', tutor: 31, tutor_name: 'Ama Shared'};
const file = {courseId:'11',courseCode:'FXB101',courseTitle:'Nursing',dayOfWeek:'Monday',startTime:'08:00',endTime:'09:30',venue:'Room A',tutorId:'31'};
beforeEach(()=>vi.stubGlobal('sessionStorage',{getItem:()=> 'local:fxb-test',setItem:vi.fn(),removeItem:vi.fn()}));
afterEach(()=>vi.unstubAllGlobals());
const json=(data:any)=>new Response(JSON.stringify(data),{status:200});

it('maps every paginated serializer row into the timetable contract',async()=>{
  const fetch=vi.fn(async(url:any)=>json(String(url).includes('page=2')?{count:2,next:null,results:[{...schedule,id:74,tutor:null,tutor_name:''}]}:
    {count:2,next:'http://localhost:8000/api/v1/class-schedules/?page=2',results:[schedule]}));
  vi.stubGlobal('fetch',fetch);const rows=await getSchedules();
  expect(rows[0]).toMatchObject({id:'73',courseId:'11',tutorId:'31',tutorName:'Ama Shared',startTime:'08:00',endTime:'09:30'});
  expect(rows[1]).toMatchObject({id:'74',tutorId:'',tutorName:''});expect(fetch).toHaveBeenCalledTimes(2);
});
it('maps the filtered read through the same transport',async()=>{
  const fetch=vi.fn(async()=>json({count:1,next:null,results:[schedule]}));vi.stubGlobal('fetch',fetch);
  expect((await getSchedulesForCourses(['11']))[0].courseId).toBe('11');
  expect(String((fetch.mock.calls[0] as unknown[])[0])).toContain('course_ids=11');
});
it.each([undefined,'sch_123'])('creates with explicit serializer FK payload and maps server id, input id=%s',async id=>{
  const fetch=vi.fn(async()=>json(schedule));vi.stubGlobal('fetch',fetch);
  const result=await saveSchedule({...file,...(id?{id}:{})});
  const [url,options]=fetch.mock.calls[0] as any;expect(String(url)).toMatch(/\/class-schedules\/$/);expect(options.method).toBe('POST');
  expect(JSON.parse(options.body)).toEqual({course:11,course_code:'FXB101',course_title:'Nursing',day_of_week:'Monday',start_time:'08:00',end_time:'09:30',venue:'Room A',tutor:31});
  expect(result.id).toBe('73');
});
it('edits the numeric server id with mapped fields',async()=>{
  const fetch=vi.fn(async()=>json(schedule));vi.stubGlobal('fetch',fetch);await saveSchedule({...file,id:'73'});
  expect(String((fetch.mock.calls[0] as unknown[])[0])).toMatch(/\/73\/$/);expect((fetch.mock.calls[0] as any)[1].method).toBe('PATCH');
  expect(JSON.parse((fetch.mock.calls[0] as any)[1].body).course).toBe(11);
});
it.each([{courseId:'CODE'},{courseId:'0'},{courseId:'1.5'},{tutorId:'UID-X'},{tutorId:'-1'}])('refuses invalid FK before a write: %j',async patch=>{
  const fetch=vi.fn(async()=>json(schedule));vi.stubGlobal('fetch',fetch);
  await expect(saveSchedule({...file,...patch})).rejects.toThrow();expect(fetch).not.toHaveBeenCalled();
});
it('writes explicit null for an intentionally unassigned tutor',async()=>{
  const fetch=vi.fn(async()=>json({...schedule,tutor:null}));vi.stubGlobal('fetch',fetch);await saveSchedule({...file,tutorId:''});
  expect(JSON.parse((fetch.mock.calls[0] as any)[1].body).tutor).toBeNull();
});
it('guard: baseline no-id POST and numeric-id PATCH methods remain',async()=>{
  const fetch=vi.fn(async()=>json(schedule));vi.stubGlobal('fetch',fetch);await saveSchedule(file);await saveSchedule({...file,id:'73'});
  expect(fetch.mock.calls.map(c=>(c as any)[1].method)).toEqual(['POST','PATCH']);
});
it('guard: offering instances preserve raw tutor FK and compatibility keys',async()=>{
  vi.stubGlobal('fetch',vi.fn(async()=>json({count:1,next:null,results:[{id:11,course:22,course_code:'FXB22',course_title:'Mount',tutor:31,tutor_firebase_uid:'UID-31',year:2026,semester:'1',type:'CORE'}]})));
  const mounted=await fetchMountedCourses();expect(mounted.instances[0]).toMatchObject({id:'11',coursePk:22,tutor:31,tutorId:'UID-31'});
  expect(mounted.raw[0]).toMatchObject({mountId:'11',courseId:'FXB22',tutorId:'UID-31'});expect(mounted.ids).toEqual(['FXB22']);
});
it('guard: fallback /me canonical user id is retained by getMe and entry-course lookup',async()=>{
  vi.stubGlobal('fetch',vi.fn(async(url:any)=>{
    if(String(url).includes('/me/'))return json({id:'document-999',user_id:31,role:'TUTOR',name:'Ama Shared',permissions:[]});
    if(String(url).includes('/academic-config/'))return json({academic_year:'2026/2027',semester:'1'});
    return json({count:1,next:null,results:[{id:44,course:22,course_code:'FXB22',course_title:'Mount',tutor:31,year:2026,semester:'1'}]});
  }));
  const user:any=await getMe();expect(user.userId).toBe(31);expect(user.id).toBe('document-999');
  expect((await fetchActiveCoursesForEntry('TUTOR',user.id)).map(c=>c.id)).toEqual(['44']);
});
