import { beforeEach, describe, expect, it, vi } from 'vitest';
import { UserRole } from '../types';
const mocks=vi.hoisted(()=>({api:vi.fn(),create:vi.fn(),students:vi.fn()}));
vi.mock('../services/api/_shared',()=>({
 apiFetch:mocks.api, fetchList:vi.fn(),mapStaffUser:vi.fn(),qs:vi.fn(),GRADE_POINTS:{},checkDjangoBackendHealth:vi.fn()
}));
vi.mock('../services/api/studentService',()=>({getStudents:mocks.students}));
vi.mock('../firebaseConfig',()=>({secondaryAuth:{}}));
vi.mock('firebase/auth',()=>({createUserWithEmailAndPassword:mocks.create}));
import {bulkCreateUsers,SystemIntegrity} from '../services/api/systemService';
const u=(id:string,role=UserRole.STUDENT)=>({id,name:id,email:id+'@example.invalid',role});
const result=(id:string,status='created',row=1)=>({row,inputId:id,status,reason:status==='created'?'':'email already in use',profilePk:71,firebaseUid:'uid-'+id});
beforeEach(()=>{vi.resetAllMocks();mocks.create.mockImplementation(async(_a,email)=>({user:{uid:'uid-'+email.split('@')[0]}}));
 mocks.api.mockImplementation(async(_url,options)=>{const body=JSON.parse(options.body);return {created:body.dry_run?0:body.users.length,results:body.users.map((r:any,i:number)=>result(r.id,body.dry_run?'accepted':'created',r.client_row||i+1))};});});
describe('WP7 real account API orchestration',()=>{
 it.each([['invalid student sex','sex must be MALE or FEMALE',UserRole.STUDENT],['occupied HOD department','Occupied already has an HOD',UserRole.HOD]])('does not provision %s refused by the real-row preflight',async(_case,reason,role)=>{
  mocks.api.mockResolvedValue({created:0,results:[{...result('one','skipped'),reason}]});
  const r=await bulkCreateUsers([{...u('one',role),sex:'M',department:'Occupied'} as any]);
  expect(r.skipped[0].reason).toBe(reason);
  expect(mocks.create).not.toHaveBeenCalled();
  expect(mocks.api).toHaveBeenCalledTimes(1);
 });
 it('validates before provisioning and filters credentials by confirmed rows',async()=>{
  const r=await bulkCreateUsers([u('one')]);
  expect(JSON.parse(mocks.api.mock.calls[0][1].body).dry_run).toBe(true);
  expect(r.created).toBe(1);expect(r.credentials).toHaveLength(1);
  expect(r.results[0].profilePk).toBe(71);
 });
 it.each(['auth/email-already-in-use','auth/network-request-failed'])('rejects Firebase failure %s without backend create',async(code)=>{
  mocks.create.mockRejectedValue({code});
  const r=await bulkCreateUsers([u('one')]);
  expect(r.created).toBe(0);expect(r.skipped).toHaveLength(1);expect(r.credentials).toEqual([]);
  expect(mocks.api.mock.calls.every(([,o])=>JSON.parse(o.body).dry_run)).toBe(true);
 });
 it('does not provision a backend preflight refusal',async()=>{
  mocks.api.mockResolvedValue({created:0,results:[result('one','skipped')]});
  const r=await bulkCreateUsers([u('one')]);expect(r.created).toBe(0);expect(mocks.create).not.toHaveBeenCalled();
 });
 it('reports a confirmed refusal as an orphan without credentials',async()=>{
  mocks.api.mockResolvedValueOnce({results:[result('one','accepted')]}).mockResolvedValueOnce({created:0,results:[result('one','skipped')]});
  const r=await bulkCreateUsers([u('one')]);
  expect(r.orphanLogins).toEqual(['one@example.invalid']);expect(r.credentials).toEqual([]);expect(r.created).toBe(0);
 });
 it('preserves confirmed results when the later staff request has an unknown outcome',async()=>{
  mocks.api.mockImplementation(async(url,o)=>{
   const b=JSON.parse(o.body);
   if(!b.dry_run&&url.startsWith('/staff'))throw new Error('network');
   return {created:b.dry_run?0:b.users.length,results:b.users.map((r:any)=>result(r.id,b.dry_run?'accepted':'created',r.client_row))};
  });
  const r=await bulkCreateUsers([u('one'),u('two',UserRole.TUTOR)]);
  expect(r.created).toBe(1);expect(r.credentials.map(c=>c.id)).toEqual(['one']);
  expect(r.results.map(r=>[r.row,r.status])).toEqual([[1,'created'],[2,'unknown']]);
  expect(r.orphanLogins).toEqual([]);expect(r.unknownLogins).toEqual(['two@example.invalid']);
 });
 it('uses the staff PK and returns the deletion warning body',async()=>{
  mocks.api.mockResolvedValue({deleted:true,authAccountRemoved:false,reason:'auth_delete_failed',firebaseUid:'uid'});
  const r=await SystemIntegrity.deleteUserFullProfile(u('71',UserRole.TUTOR));
  expect(mocks.api.mock.calls[0][0]).toBe('/staff-profiles/71/');expect(r.authAccountRemoved).toBe(false);
 });
 it('resolves a student institutional id to its authoritative PK',async()=>{
  mocks.students.mockResolvedValue([{id:'student',studentId:'student',djangoPk:72}]);mocks.api.mockResolvedValue({deleted:true,authAccountRemoved:true});
  await SystemIntegrity.deleteUserFullProfile(u('student'));
  expect(mocks.api.mock.calls[0][0]).toBe('/students/72/');
 });
 it('maps the /me wire parent role while preserving other fields',async()=>{
  const {mapStaffUser}=await vi.importActual<typeof import('../services/api/_shared')>('../services/api/_shared');
  expect(mapStaffUser({id:3,role:'PARENT',name:'Parent'})).toMatchObject({id:'3',role:UserRole.GUARDIAN,name:'Parent'});
 });
});
