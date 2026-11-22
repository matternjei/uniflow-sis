import {it,expect,vi,beforeEach,afterEach} from 'vitest';
vi.unmock('../services/auditService');
import {uploadServiceRequestDocument} from '../services/api/systemService';
import {publishResultsWithGPAUpdate} from '../services/api/resultService';
import {getExamRegister} from '../services/api/academicService';
import {logAudit} from '../services/auditService';
import {AuditAction} from '../types';
import {readFileSync} from 'node:fs';
import {__firestoreStore} from './setup';
const storage=vi.hoisted(()=>({auth:{currentUser:{uid:'UID-A'} as any},authReady:Promise.resolve(),ref:vi.fn(),uploadBytes:vi.fn(),getDownloadURL:vi.fn(),getStorage:vi.fn()}));
vi.mock('../firebaseConfig',()=>({auth:storage.auth,get authReady(){return storage.authReady;},db:{}}));
vi.mock('firebase/storage',()=>storage);
beforeEach(()=>{vi.clearAllMocks();storage.auth.currentUser={uid:'UID-A'};storage.authReady=Promise.resolve();storage.getDownloadURL.mockResolvedValue('https://files.example/document');vi.stubGlobal('sessionStorage',{getItem:()=> 'local:fx-test',setItem:vi.fn(),removeItem:vi.fn()});});
afterEach(()=>{vi.unstubAllGlobals();vi.unstubAllEnvs();});
it.each(['req_123','req_123_NMC/21/001'])('uploads under the authenticated UID with one request-id segment: %s',async requestId=>{
 const file={name:'proof.pdf',type:'application/pdf',size:100} as File;
 expect(await uploadServiceRequestDocument(requestId,file)).toBe('https://files.example/document');
 expect(storage.ref.mock.calls[0][1]).toBe(`service_requests/UID-A/${requestId.replaceAll('/','_')}/document.pdf`);
 const pattern=readFileSync(new URL('../storage.rules',import.meta.url),'utf8').match(/match \/(service_requests\/.+?) \{/)![1].split('/');
 expect(pattern).toEqual(['service_requests','{uploaderUid}','{requestId}','{fileName}']);expect(storage.ref.mock.calls[0][1].split('/')).toHaveLength(pattern.length);
 expect(storage.uploadBytes).toHaveBeenCalledTimes(1);
});
it('refuses missing school sign-in before storage operations',async()=>{
 storage.auth.currentUser=null;
 await expect(uploadServiceRequestDocument('req',{name:'proof.pdf',type:'application/pdf',size:100} as File)).rejects.toThrow('Document upload needs your school sign-in. Sign out and sign in again.');
 for(const method of [storage.getStorage,storage.ref,storage.uploadBytes,storage.getDownloadURL])expect(method).not.toHaveBeenCalled();
});
it('waits for school auth initialization before inspecting the signed-in user',async()=>{
 storage.auth.currentUser=null;let release!:()=>void;storage.authReady=new Promise<void>(resolve=>{release=resolve;});
 let status='pending';const pending=uploadServiceRequestDocument('late-request',{name:'proof.pdf',type:'application/pdf',size:100} as File)
  .then(value=>{status='fulfilled';return value;},error=>{status='rejected';return error;});
 await new Promise(resolve=>setTimeout(resolve,20));const beforeReady=status;
 storage.auth.currentUser={uid:'LATE-UID'};release();const result=await pending;
 expect(beforeReady).toBe('pending');expect(result).toBe('https://files.example/document');
 expect(storage.ref.mock.calls[0][1]).toBe('service_requests/LATE-UID/late-request/document.pdf');
});
it('Django audit writes do not request a browser-writable audit endpoint',async()=>{
 const fetch=vi.fn().mockResolvedValue(new Response('{}',{status:405}));vi.stubGlobal('fetch',fetch);
 vi.stubEnv('VITE_USE_DJANGO_BACKEND','true');vi.resetModules();const {logAudit}=await import('../services/auditService');
 await logAudit('admin',AuditAction.RESULT_UPLOAD,'results','1');expect(fetch).not.toHaveBeenCalled();
});
it('retains the Firebase audit branch',async()=>{
 vi.stubEnv('VITE_USE_DJANGO_BACKEND','false');vi.resetModules();const {logAudit}=await import('../services/auditService');
 await logAudit('fx-firebase-user',AuditAction.RESULT_UPLOAD,'results','1');
 expect(Object.values(__firestoreStore.audit_logs||{}).some((row:any)=>row.userId==='fx-firebase-user')).toBe(true);
});
it('publishes through the real transport without any per-student GPA read/write',async()=>{
 const fetch=vi.fn(async(url:any)=>String(url).includes('/publish/')?new Response(JSON.stringify({published:1,failed:[]})):
 String(url).includes('/save-snapshot/')?new Response('{}',{status:404}):new Response(JSON.stringify({count:1,next:null,results:[{id:1,student_id_number:'S1',grade:'B',status:'PUBLISHED'}]})));
 vi.stubGlobal('fetch',fetch);
 await publishResultsWithGPAUpdate([{id:'1',studentId:'S1'} as any],'admin');
 expect(fetch).toHaveBeenCalledTimes(1);expect(String(fetch.mock.calls[0][0])).toContain('/results/publish/');
 expect(JSON.parse((fetch.mock.calls[0] as any)[1].body)).toEqual({ids:['1']});
});
it('exam-register response crosses the real snake-case transport boundary',async()=>{
 vi.stubGlobal('fetch',vi.fn(async()=>new Response(JSON.stringify({academic_year:'2026/2027',semester:'1',students:[],courses:[],held_off:[{student_id:'S1',student_name:'Test',hold_type:'ACADEMIC'}],summary:{students:0,courses:0,held_off:1}}))));
 const result:any=await getExamRegister({academicYear:'2026/2027',semester:'1'});
 expect(result.summary.heldOff).toBe(1);expect(result.heldOff[0].studentId).toBe('S1');
});
