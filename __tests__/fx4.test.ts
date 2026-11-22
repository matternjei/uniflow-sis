import {afterAll, afterEach, beforeEach, describe, expect, it, vi} from 'vitest';
import React from 'react';
import {renderToStaticMarkup} from 'react-dom/server';
import {chromium, type Browser} from 'playwright';
import ts from 'typescript';
import {readFileSync} from 'node:fs';
import * as types from '../types';
import * as resultApi from '../services/api/resultService';
import * as guards from '../utils/workflowGuards';

type Node = React.ReactElement<any>;
const read = (file: string) => readFileSync(new URL('../' + file, import.meta.url), 'utf8');
const json = (body: unknown, status = 200) => new Response(JSON.stringify(body), {status});
const box = ({children}: any) => React.createElement('div', null, children);
const ui = Object.fromEntries(['Badge','Button','Card','Input','ConfirmDialog','HelpHint','PageHeader','Tabs','Modal','EmptyState','StatusPipeline'].map(k => [k, box]));
function* walk(value: any): Generator<Node> {
  if (Array.isArray(value)) { for (const child of value) yield* walk(child); return; }
  if (!React.isValidElement(value)) return;
  const node = value as Node; yield node;
  for (const key of ['children','footer','header','actions']) yield* walk(node.props[key]);
}
function text(value: any): string {
  if (Array.isArray(value)) return value.map(text).join('');
  if (React.isValidElement(value)) return text((value as Node).props.children);
  return typeof value === 'string' || typeof value === 'number' ? String(value) : '';
}

/** Execute the actual TSX and callbacks. Only hooks/IO are controlled; labels expose state bindings. */
function component(file: string, seed: Record<string, any>, modules: Record<string, any>) {
  const values = new Map(Object.entries(seed)), callbacks: Record<string, any> = {};
  const hooks = {...React,
    useState(initial: any, label: string) {
      if (!label) throw new Error('Unlabelled state in test harness');
      if (!values.has(label)) values.set(label, typeof initial === 'function' ? initial() : initial);
      return [values.get(label), (next: any) => values.set(label, typeof next === 'function' ? next(values.get(label)) : next)];
    },
    useEffect: () => {},
    useMemo: (fn: () => any) => fn(),
    useCallback: (fn: any, _deps: any, label: string) => { if (label) callbacks[label] = fn; return fn; },
  };
  const labelHooks: ts.TransformerFactory<ts.SourceFile> = context => source => {
    const visit: ts.Visitor = node => {
      if (ts.isVariableDeclaration(node) && node.initializer && ts.isCallExpression(node.initializer)) {
        const call = node.initializer, hook = call.expression.getText(source);
        const first = ts.isArrayBindingPattern(node.name) ? node.name.elements[0] : undefined;
        const name = first && ts.isBindingElement(first) ? first.name.getText(source) : ts.isIdentifier(node.name) ? node.name.text : undefined;
        if ((hook === 'useState' || hook === 'useCallback') && name) {
          node = ts.factory.updateVariableDeclaration(node, node.name, node.exclamationToken, node.type,
            ts.factory.updateCallExpression(call, call.expression, call.typeArguments, [...call.arguments, ts.factory.createStringLiteral(name)]));
        }
      }
      return ts.visitEachChild(node, visit, context);
    };
    return ts.visitNode(source, visit) as ts.SourceFile;
  };
  const code = ts.transpileModule(read(file), {fileName:file, compilerOptions:{module:ts.ModuleKind.CommonJS,target:ts.ScriptTarget.ES2022,jsx:ts.JsxEmit.React,esModuleInterop:true},transformers:{before:[labelHooks]}}).outputText;
  const exports: any = {}, module = {exports};
  const require = (id: string) => {
    if (id === 'react') return {...hooks, default:hooks, __esModule:true};
    if (!(id in modules)) throw new Error('Unexpected component dependency: ' + id);
    return modules[id];
  };
  new Function('require','module','exports',code)(require,module,exports);
  const render = (props: any = {}) => module.exports.default(props) as Node;
  return {values,callbacks,render};
}

const ada = {id:'20',userId:44,name:'Ada',role:'TUTOR',firebaseUid:'UID-A',email:'ada@example.invalid'};
const bob = {id:'44',userId:67,name:'Bob',role:'TUTOR',firebaseUid:'UID-B',email:'bob@example.invalid'};
const course = {id:'69',code:'C1',title:'One',credits:3,department:'Nursing'};
const stage = (id='69') => ({courseId:id,code:id==='69'?'C1':'C2',title:'One',credits:3,type:'CORE',tutorId:''});
const instance = (patch: any) => ({id:'m1',academicYear:'2028/2029',semester:'2',courseId:'69',courseCode:'C1',credits:3,type:'CORE',level:100,programmeId:'6',isRegistrationOpen:true,...patch});
function mounting(staff: any[] = [ada,bob], rows: any[] = [], phase='ASSIGN', staged=[stage()]) {
  const save = vi.fn(async (_items: any[]) => [{mountMeta:{isUpdate:false}}]);
  const reassign = vi.fn(async () => {}), toast = vi.fn();
  const h = component('components/AdminCourseMounting.tsx', {
    stage:phase,loading:false,hasLoadedData:true,staff,programmes:[{id:'6',name:'Nursing'}],catalog:[course],
    academicYear:'2028/2029',semester:'2',level:'100',programmeId:'6',stagedCourses:staged,
  }, {
    '../services/api/academicService':{bulkMountOfferings:save,bulkUpdateRegistration:vi.fn()},
    '../types':types,
    '../services/dataService':{fetchCourses:async()=>[course],fetchStaffUsers:async()=>staff,fetchAcademicConfig:async()=>({academicYear:'2028/2029',semester:'2'}),fetchProgrammes:async()=>[{id:'6',name:'Nursing'}]},
    '../services/courseService':{fetchMountedInstances:async()=>rows,assignTutorToMountedCourse:reassign,unmountCourseInstance:vi.fn()},
    './ui':ui,'./admin/SessionSelect':{default:box,__esModule:true},'./admin/SemesterSelect':{default:box,__esModule:true},
    '../hooks/useActiveSession':{useActiveSession:()=>({sessions:[{id:'15',label:'2028/2029'}],activeSession:{id:'15'},activeSemester:{id:'30'},semesters:[{id:'30',academicSession:'15',academicSessionLabel:'2028/2029',semesterNumber:2,semesterType:'REGULAR'}],activeConfig:{isOpen:true,feeGateOpen:true},loading:false})},
    './Toast':{useToast:()=>({showToast:toast})},'../hooks/useDebouncedValue':{useDebouncedValue:(x: any)=>x},
  });
  const render = () => h.render({selectedSessionId:'15',selectedSemesterId:'30'});
  const tutorSelects = () => [...walk(render())].filter(n=>n.type==='select' && [...walk(n.props.children)].some(o=>o.type==='option' && text(o).includes('Ada')));
  const selectAda = (select: Node) => {
    const option = [...walk(select.props.children)].find(n=>n.type==='option' && /^Ada(?: \(TUTOR\))?$/.test(text(n)))!;
    return select.props.onChange({target:{value:option.props.value}});
  };
  const saveSession = () => [...walk(render())].find(n=>typeof n.props.onClick==='function' && /^Save Session/.test(text(n)))!.props.onClick();
  const load = async () => { render(); await h.callbacks.loadData(); };
  const rowSelect = () => [...walk(render())].find(n=>n.type==='tr'&&text(n).includes('C1'))!;
  const mountedSelect = () => [...walk(rowSelect())].find(n=>n.type==='select')!;
  const selectedName = () => { const s=mountedSelect(); return text([...walk(s.props.children)].find(n=>n.type==='option'&&String(n.props.value)===String(s.props.value))); };
  return {...h,render,tutorSelects,selectAda,saveSession,save,reassign,toast,load,mountedSelect,selectedName};
}

beforeEach(()=>vi.stubGlobal('sessionStorage',{getItem:()=> 'local:fx4-test',setItem:vi.fn(),removeItem:vi.fn()}));
afterEach(()=>{vi.useRealTimers();vi.unstubAllGlobals();});

describe('FX4 staging and typed mounted identities',()=>{
  it('T1 per-row real picker and save handler send the picked User FK',async()=>{
    const h=mounting(); await h.selectAda(h.tutorSelects()[0]); await h.saveSession();
    expect(h.save).toHaveBeenCalledTimes(1);expect(h.save.mock.calls[0][0][0].tutor).toBe('44');
  });
  it('T1 assign-all real picker updates two staged rows with User FKs',async()=>{
    const h=mounting([ada,bob],[],'ASSIGN',[stage(),stage('70')]);await h.selectAda(h.tutorSelects()[0]);await h.saveSession();
    expect(h.save.mock.calls[0][0].map((r:any)=>r.tutor)).toEqual(['44','44']);
  });
  for(const order of ['forward','reverse'])for(const direction of ['profile-equals-other-user','user-equals-other-profile']){
    it(`T2 ${direction}, ${order}: canonical name/value survive load and re-edit`,async()=>{
      const other=direction==='profile-equals-other-user'?{...bob,id:'30',userId:20}:bob;
      const staff=order==='forward'?[ada,other]:[other,ada];const h=mounting(staff,[instance({tutor:44,tutorId:'44'})],'VIEW');await h.load();
      expect(h.values.get('mounted')[0].tutorName).toBe('Ada');expect(h.mountedSelect().props.value).toBe('44');expect(h.selectedName()).toBe('Ada');
      await h.selectAda(h.mountedSelect());expect(h.reassign).toHaveBeenCalledWith('m1','44');
      expect(h.values.get('mounted')[0].tutorName).toBe('Ada');expect(h.mountedSelect().props.value).toBe('44');await h.load();expect(h.selectedName()).toBe('Ada');
    });
  }
  it('T3 drift: raw FK44 wins UID owned by67, including re-edit and reload',async()=>{
    const h=mounting([bob,ada],[instance({tutor:44,tutorId:'UID-B',tutorFirebaseUid:'UID-B'})],'VIEW');await h.load();
    expect(h.selectedName()).toBe('Ada');expect(h.mountedSelect().props.value).toBe('44');await h.selectAda(h.mountedSelect());expect(h.reassign).toHaveBeenCalledWith('m1','44');await h.load();expect(h.selectedName()).toBe('Ada');
  });
  it('T3 present null is unassigned despite stale UID',async()=>{
    const h=mounting([ada,bob],[instance({tutor:null,tutorId:'UID-A',tutorFirebaseUid:'UID-A'})],'VIEW');await h.load();
    expect(h.mountedSelect().props.value).toBe('');expect(h.selectedName()).toBe('Unassigned');expect(h.values.get('mounted')[0].tutorName).toBe('');expect(h.reassign).not.toHaveBeenCalled();
  });
  it('T3 unmatched canonical FK cannot select the UID owner',async()=>{
    const h=mounting([{...ada,userId:67,firebaseUid:'44'}],[instance({tutor:44,tutorId:'44',tutorFirebaseUid:'44'})],'VIEW');await h.load();
    expect(h.selectedName()).toMatch(/Unresolved/i);expect(h.mountedSelect().props.value).not.toBe('67');expect(h.reassign).not.toHaveBeenCalled();
  });
  for(const order of ['forward','reverse'])for(const kind of ['numeric-uid','uid-profile-alias','email-profile-alias']){
    it(`T3 legacy ${kind}, ${order}: exact owner wins aliases`,async()=>{
      const key=kind==='numeric-uid'?'67':kind==='uid-profile-alias'?'30':'ada@example.invalid';
      const a=kind==='email-profile-alias'?ada:{...ada,firebaseUid:key};
      const b={...bob,id:kind==='numeric-uid'?'31':key};const staff=order==='forward'?[a,b]:[b,a];
      const h=mounting(staff,[instance({tutorId:key,tutorFirebaseUid:key})],'VIEW');await h.load();
      expect(h.selectedName()).toBe('Ada');expect(h.mountedSelect().props.value).toBe('44');await h.selectAda(h.mountedSelect());expect(h.reassign).toHaveBeenCalledWith('m1','44');
    });
  }
  it('T3 ambiguous legacy owner is unresolved, not another canonical selection',async()=>{
    const h=mounting([{...ada,email:'shared@example.invalid'},{...bob,email:'shared@example.invalid'}],[instance({tutorId:'shared@example.invalid'})],'VIEW');await h.load();
    expect(h.selectedName()).toMatch(/Unresolved/i);expect(['44','67']).not.toContain(h.mountedSelect().props.value);expect(h.reassign).not.toHaveBeenCalled();
  });
});

const results = ['1','2','3'].map(id=>({id,studentId:'S'+id,studentName:'Student '+id,courseCode:'C1',courseDepartment:'Nursing',status:'SUBMITTED',quizScore:12,midsemScore:20,examScore:80}));
function returns(options:{count?:number;after?:any[];mode?:string;refreshFail?:boolean;single?:boolean;gate?:Promise<void>;body?:unknown}={}){
  const after=options.after??[],toast=vi.fn();
  const fetch=vi.fn(async(url:any,request:any={})=>{
    if(request.method==='POST'){
      if(options.mode==='network')throw new TypeError('Connection lost after commit');
      if(options.mode==='timeout')return new Promise<Response>((_resolve,reject)=>request.signal.addEventListener('abort',()=>reject(new DOMException('Timed out after commit','AbortError'))));
      if(options.mode&&/^\d+$/.test(options.mode))return json({detail:'Server response'},Number(options.mode));
      return json(Object.prototype.hasOwnProperty.call(options,'body') ? options.body : {returned:options.count??3});
    }
    if(!String(url).includes('/results/'))throw new Error('Unexpected URL '+url);
    if(options.refreshFail)throw new TypeError('Refresh unavailable');
    if(options.gate)await options.gate;
    return json({count:after.length,next:null,results:after.map(r=>({id:r.id,student_id_number:r.studentId,student_name:r.studentName,course_code:r.courseCode,status:r.status}))});
  });vi.stubGlobal('fetch',fetch);
  const h=component('pages/Approvals.tsx',{activeTab:'dept',deptResults:results,returnTargetIds:options.single?['1']:['1','2','3'],returnReason:'  Check the marking  ',showReturnModal:true,selectedCourse:'C1'}, {
    '../types':types,'../services/dataService':{...resultApi,fetchDeptPendingResults:resultApi.getDeptPendingResults,fetchPrincipalPendingResults:resultApi.getPrincipalPendingResults,subscribeToAllRequests:()=>()=>{},updateRequestStatus:vi.fn(),getAuditLogsForDocument:vi.fn()},
    '../context/AuthContext':{useAuth:()=>({user:{id:'HOD-1',role:'HOD',department:'Nursing'}})},'../components/Toast':{useToast:()=>({showToast:toast})},'../components/ui':ui,'../utils/workflowGuards':guards,
  });
  const trigger=()=>[...walk(h.render())].find(n=>typeof n.props.onClick==='function'&&text(n)==='Confirm Return')!.props.onClick();
  const posts=()=>fetch.mock.calls.filter((c:any)=>c[1]?.method==='POST');
  const gets=()=>fetch.mock.calls.filter((c:any)=>c[1]?.method!=='POST');
  return {...h,trigger,fetch,posts,gets,toast};
}

describe('FX4 return handler through real resultService and apiFetch',()=>{
  it('T4 batch uses exactly one real POST with all ids/reason and reconciles GET',async()=>{
    const h=returns();await h.trigger();expect(h.posts()).toHaveLength(1);expect(JSON.parse((h.posts()[0] as any)[1].body)).toEqual({ids:['1','2','3'],reason:'Check the marking'});expect(h.gets()).toHaveLength(1);expect(h.values.get('deptResults')).toEqual([]);expect(h.toast).toHaveBeenCalledWith('3 result(s) returned to tutor.','success');
  });
  it('T4 single-row UI path is an array of one and still refreshes',async()=>{
    const h=returns({single:true,count:1,after:results.slice(1)});await h.trigger();expect(h.posts()).toHaveLength(1);expect(JSON.parse((h.posts()[0] as any)[1].body).ids).toEqual(['1']);expect(h.gets()).toHaveLength(1);expect(h.values.get('deptResults').map((r:any)=>r.id)).toEqual(['2','3']);
  });
  for(const count of [0,1])it(`T5 returned=${count} uses count and actual GET membership`,async()=>{
    const h=returns({count,after:count===0?results:[results[1]]});await h.trigger();expect(h.posts()).toHaveLength(1);expect(h.values.get('deptResults').map((r:any)=>r.id)).toEqual(count===0?['1','2','3']:['2']);expect(h.toast).toHaveBeenCalledWith(`${count} returned; ${3-count} were not returned.`,'warning');
  });
  it('T5 known commit / rejected GET retains old list and a persistent refresh message',async()=>{
    const h=returns({count:1,refreshFail:true});await h.trigger();expect(h.values.get('deptResults')).toEqual(results);expect(h.toast).toHaveBeenCalledWith('1 returned. Refresh to update the list.','warning');expect(h.values.get('loadError')).toBe('1 returned. Refresh to update the list.');
  });
  for(const mode of ['network','timeout','500','502','504'])for(const refreshFail of [false,true]){
    it(`T6 committed then ${mode}, refresh ${refreshFail?'fails':'succeeds'}: truthful unconfirmed state`,async()=>{
      if(mode==='timeout')vi.useFakeTimers();const h=returns({mode,refreshFail});const action=h.trigger();if(mode==='timeout')await vi.advanceTimersByTimeAsync(30001);await action;
      expect(h.posts()).toHaveLength(1);expect(h.gets()).toHaveLength(1);expect(h.values.get('deptResults')).toEqual(refreshFail?results:[]);
      const message=refreshFail?'Return not confirmed. Refresh the list.':'Return not confirmed. List refreshed.';expect(h.toast).toHaveBeenCalledWith(message,'warning');expect(h.values.get('loadError')).toBe(refreshFail?message:null);
    });
  }
  it('T6 guard: received403 leaves rows and the existing rejection message',async()=>{
    const h=returns({mode:'403',single:true});await h.trigger();expect(h.posts()).toHaveLength(1);expect(h.gets()).toHaveLength(0);expect(h.values.get('deptResults')).toEqual(results);expect(h.toast).toHaveBeenCalledWith('Failed to return result(s). Please try again.','error');
  });
  it('T5 queue is loading while the successful POST is reconciled',async()=>{
    let release!:()=>void;const gate=new Promise<void>(resolve=>release=resolve);const h=returns({gate});const pending=h.trigger();
    try{await new Promise(resolve=>setImmediate(resolve));expect(h.gets()).toHaveLength(1);expect(h.values.get('loading')).toBe(true);expect([...walk(h.render())].some(n=>n.type==='tr')).toBe(false);}finally{release();await pending;}
    expect(h.values.get('loading')).toBe(false);
  });
  it('T7 guard: existing single wrapper retains its one-element wire shape',async()=>{
    const fetch=vi.fn(async()=>json({returned:1}));vi.stubGlobal('fetch',fetch);await resultApi.deptReturnResult('9','Reason');expect(fetch).toHaveBeenCalledTimes(1);expect(JSON.parse((fetch.mock.calls[0] as any)[1].body)).toEqual({ids:['9'],reason:'Reason'});
  });
  it('T7 batch wrapper exposes the returned count contract',async()=>{
    const fetch=vi.fn(async()=>json({returned:2}));vi.stubGlobal('fetch',fetch);expect(await (resultApi as any).deptReturnResults(['8','9'],'Reason')).toEqual({returned:2});expect(fetch).toHaveBeenCalledTimes(1);
  });
});

let nativeBrowser: Browser | undefined;
afterAll(async()=>{await nativeBrowser?.close();});
async function nativeSelected(select: Node) {
  nativeBrowser ??= await chromium.launch({headless:true});
  const page = await nativeBrowser.newPage();
  try {
    await page.setContent(renderToStaticMarkup(select));
    return await page.locator('select').evaluate((node: HTMLSelectElement) => ({
      value:node.value, name:node.selectedOptions[0]?.textContent,
      disabled:node.selectedOptions[0]?.disabled,
    }));
  } finally { await page.close(); }
}

describe('FX4 final council select and response guards',()=>{
  it('F1 native Chromium displays a resolved PRINCIPAL as selected and disabled, then reassigns to Tutor',async()=>{
    const principal={...bob,id:'22',userId:90,name:'Principal Name',role:'PRINCIPAL'};
    const h=mounting([ada,principal],[instance({tutor:90,tutorName:'Principal Name',tutorId:'90'})],'VIEW');await h.load();
    expect(await nativeSelected(h.mountedSelect())).toEqual({value:'90',name:'Principal Name',disabled:true});
    await h.selectAda(h.mountedSelect());expect(h.reassign).toHaveBeenCalledWith('m1','44');
    expect(await nativeSelected(h.mountedSelect())).toEqual({value:'44',name:'Ada',disabled:false});
  });
  it('F2 missing canonical owner uses server name in a disabled option and refuses resubmission',async()=>{
    const h=mounting([ada,bob],[instance({tutor:90,tutorName:'Jane Doe',tutorId:'UID-A'})],'VIEW');await h.load();
    expect(await nativeSelected(h.mountedSelect())).toEqual({value:'90',name:'Jane Doe (not in staff list)',disabled:true});
    await h.mountedSelect().props.onChange({target:{value:'90'}});expect(h.reassign).not.toHaveBeenCalled();
  });
  it('F3 guard: missing canonical owner without server name stays explicitly unresolved and disabled',async()=>{
    const h=mounting([ada,bob],[instance({tutor:90,tutorName:'',tutorId:'UID-A'})],'VIEW');await h.load();
    expect(await nativeSelected(h.mountedSelect())).toEqual({value:'90',name:'Unresolved tutor (90)',disabled:true});
    await h.mountedSelect().props.onChange({target:{value:'90'}});expect(h.reassign).not.toHaveBeenCalled();
  });
  it('F4 guard: raw null remains Unassigned despite a server name',async()=>{
    const h=mounting([ada,bob],[instance({tutor:null,tutorName:'Jane Doe',tutorId:'UID-A'})],'VIEW');await h.load();
    expect(await nativeSelected(h.mountedSelect())).toEqual({value:'',name:'Unassigned',disabled:false});
  });
  for(const refreshFail of [false,true])it(`F5 guard: malformed200 body, refresh ${refreshFail?'fails':'succeeds'}, is unconfirmed`,async()=>{
    const h=returns({body:{returned:'2'},refreshFail});await h.trigger();
    expect(h.posts()).toHaveLength(1);expect(h.gets()).toHaveLength(1);
    const message=refreshFail?'Return not confirmed. Refresh the list.':'Return not confirmed. List refreshed.';
    expect(h.toast).toHaveBeenCalledWith(message,'warning');expect(h.values.get('deptResults')).toEqual(refreshFail?results:[]);
    expect(h.values.get('loadError')).toBe(refreshFail?message:null);
  });
});