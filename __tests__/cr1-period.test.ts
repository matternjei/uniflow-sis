import {it,expect,vi,beforeEach} from 'vitest';
import * as academic from '../services/api/academicService';
import ts from 'typescript';
import {nodes,expression} from './wp7c-source';
import {UserRole} from '../types';
import {fetchSessionConfig} from '../services/api/systemService';
const transport=vi.hoisted(()=>({apiFetch:vi.fn(),fetchList:vi.fn()}));
vi.mock('../services/api/_shared',async original=>({...await original<any>(),...transport}));
const closed={id:1,academic_year:'2025/2026',semester:'2',is_open:false,late_registration_mode:true,registration_close_at:'2000-01-01T00:00:00Z'};
const future={id:2,academic_year:'2098/2099',semester:'1',is_open:false,late_registration_mode:false,registration_close_at:null};
beforeEach(()=>{vi.clearAllMocks();transport.apiFetch.mockImplementation(async(url:string)=>{if(url.includes('/current/'))throw {status:404};return future;});transport.fetchList.mockResolvedValue([future,closed]);});
it('keeps nonstudent active-config semantics',async()=>{expect(await academic.getAcademicConfig()).toBeNull();expect(transport.fetchList).not.toHaveBeenCalled();});
it('student period prefers closed late mode over a future period and matches offering semester',async()=>{
 const cfg=await (academic as any).getStudentRegistrationConfig();expect(cfg).toMatchObject({id:1,academicYear:'2025/2026',semester:'2',isOpen:false,lateRegistrationMode:true});
 expect(`${cfg.academicYear.replace('/','_')}_${cfg.semester}`).toBe('2025_2026_2');
});
it('without a late period falls back to latest, retaining its not-yet-open state',async()=>{
 transport.fetchList.mockResolvedValue([future]);const cfg=await (academic as any).getStudentRegistrationConfig();expect(cfg).toMatchObject({id:2,isOpen:false,lateRegistrationMode:false,registrationCloseAt:null});
});
it('retains an active period even when another period is late',async()=>{
 transport.apiFetch.mockResolvedValue(closed);await (academic as any).getStudentRegistrationConfig();expect(transport.fetchList).not.toHaveBeenCalled();
});

it.each(['PENDING','CLEARED'])('real student page loaders retain the server period with no open config: %s',async decision=>{
 const [{ast,found}]=[nodes('pages/CourseRegistration.tsx',n=>ts.isVariableDeclaration(n)&&n.name.getText()==='loadGlobalData')];
 const original=(found[0] as ts.VariableDeclaration).initializer!.getText(ast);
 const setters=Object.fromEntries([...original.matchAll(/\b(set[A-Z]\w+)\(/g)].map(m=>[m[1],vi.fn()]));
 const deps:any={...setters,user:{id:'S1',role:UserRole.STUDENT,level:100},UserRole,ApiError:Error,
  getCurrentAcademicYear:()=> '2098/2099',getStudentRegistrationConfig:academic.getStudentRegistrationConfig,fetchAcademicConfig:academic.getAcademicConfig,fetchSessionConfig,
  fetchMountedMetadata:async()=>({instances:[]}),fetchCourses:async()=>[],fetchStudentRegisteredCourseIds:async()=>[],
  fetchStudentReferredCourses:async()=>[],fetchStudentResitRegistrations:async()=>[],getResults:async()=>[],showToast:vi.fn()};
 // Resit transport is outside this regular-registration test; retain the real loader body.
 const loader=expression(original.replaceAll("import('../services/api')","Promise.resolve({getActiveResitMounts:async()=>[]})"),deps);
 expect(await loader()).toEqual({academicYear:'2025/2026',semester:'2'});
 expect(setters.setActiveConfigId).toHaveBeenCalledWith(1);
 expect(setters.setCurrentSessionConfig).toHaveBeenCalledWith(expect.objectContaining({isOpen:false,lateRegistrationMode:true,registrationCloseAt:closed.registration_close_at}));
 const config=(await academic.getStudentRegistrationConfig())!;
 transport.apiFetch.mockResolvedValueOnce({decision,reason:''});
 const clearance=await academic.fetchEffectiveRegistrationClearance({academicConfigId:(config as typeof config & {id:number}).id,registrationType:'REGULAR'});
 expect(transport.apiFetch).toHaveBeenLastCalledWith(expect.stringContaining('academic_config_id=1'));
 const {registrationWindow}=await import('../utils/registrationWindow');
 const window={...registrationWindow({isOpen:config.isOpen,closeAt:config.registrationCloseAt,lateMode:config.lateRegistrationMode,decision:clearance.decision}),settled:true};
 const {declarations}=await import('./wp7c-source');
 expect(declarations('pages/CourseRegistration.tsx',['canSubmitRegularRegistration'],{isRegisteredInSession:false,registrationWindow:window}).canSubmitRegularRegistration).toBe(decision==='CLEARED');
 const dashboard=nodes('pages/Dashboard.tsx',n=>ts.isVariableDeclaration(n)&&n.name.getText()==='loadConfigs');
 const setAcademicConfig=vi.fn(),setSessionConfig=vi.fn();
 await expression((dashboard.found[0] as ts.VariableDeclaration).initializer!.getText(dashboard.ast),{isStudent:true,isAdmin:false,isHOD:false,isPrincipal:false,
  fetchAcademicConfig:academic.getAcademicConfig,getStudentRegistrationConfig:academic.getStudentRegistrationConfig,fetchSessionConfig,setAcademicConfig,setSessionConfig})();
 expect(setAcademicConfig).toHaveBeenCalledWith(expect.objectContaining({id:1,academicYear:'2025/2026',semester:'2'}));
 expect(setSessionConfig).toHaveBeenCalledWith(expect.objectContaining({isOpen:false,registrationCloseAt:closed.registration_close_at}));
});
