import {beforeAll,afterAll,it,expect} from 'vitest';
import {chromium,type Browser} from 'playwright';
import {build} from 'esbuild';
import {registrationWindow} from '../utils/registrationWindow';
let browser:Browser,code:string;
beforeAll(async()=>{
 browser=await chromium.launch({headless:true});
 const result=await build({stdin:{contents:`import React from 'react';import {createRoot} from 'react-dom/client';
 import {useRegistrationWindow} from './hooks/useRegistrationWindow';import Status from './components/dashboard/RegistrationStatus';
 const root=createRoot(document.getElementById('root'));function App({props}){
 const state=useRegistrationWindow(props);window.state=state;window.renders=(window.renders||0)+1;
 return React.createElement(Status,{academicYear:'2026/2027',semester:'1',isOpenManual:props.isOpen,closeDate:props.closeAt,decision:state.decision,now:state.now,window:state});}
 window.renderHook=(props)=>root.render(React.createElement(App,{props}));window.renderHook(window.props);`,resolveDir:process.cwd(),loader:'tsx'},bundle:true,write:false,format:'iife',plugins:[{name:'clearance',setup(b){b.onResolve({filter:/services\/api\/academicService/},()=>({path:'clearance',namespace:'test'}));b.onLoad({filter:/.*/,namespace:'test'},()=>({contents:'export const fetchEffectiveRegistrationClearance=(p)=>window.fetchClearance(p);'}));}}]});
 code=result.outputFiles[0].text;
});
afterAll(async()=>{await browser?.close();});
async function mounted(options:any={}){
 const p=await browser.newPage();await p.clock.install({time:new Date('2026-11-21T10:00:00Z')});await p.clock.pauseAt(new Date('2026-11-21T10:00:01Z'));await p.setContent('<div id="root"></div>');
 await p.evaluate((opts)=>{const w=window as any;w.props={id:1,isOpen:true,closeAt:null,...opts};w.calls=0;w.active=0;w.maxActive=0;w.responses=[];
 w.fetchClearance=()=>{w.calls++;w.active++;w.maxActive=Math.max(w.active,w.maxActive);return new Promise((resolve,reject)=>w.responses.push({resolve:(v:any)=>{w.active--;resolve(v);},reject:(v:any)=>{w.active--;reject(v);}}));};},options);
 await p.addScriptTag({content:code});await p.waitForFunction(()=>(window as any).calls===1);return p;
}
async function resolve(p:any,decision='NORMAL'){await p.evaluate((d:string)=>(window as any).responses.shift().resolve({decision:d,reason:''}),decision);await p.evaluate(()=>Promise.resolve());}
it('uses the <= schedule boundary',()=>{const now=Date.parse('2026-11-21T10:00:05Z');expect(registrationWindow({isOpen:true,closeAt:new Date(now).toISOString(),now}).allowed).toBe(false);});
it('loading and failure remain unsettled with no misleading status',async()=>{
 const p=await mounted();try{expect(await p.evaluate(()=>(window as any).state.allowed)).toBe(false);expect(await p.locator('#root').innerText()).toBe('');
 await p.evaluate(()=>(window as any).responses.shift().reject({status:503}));await p.clock.runFor(1000);
 expect(await p.evaluate(()=>(window as any).state.settled)).toBe(false);expect(await p.locator('#root').innerText()).toBe('');}finally{await p.close();}
});
it.each(['PENDING','CLEARED'])('refreshes at the deadline: %s',async decision=>{
 const p=await mounted({closeAt:'2026-11-21T10:00:05Z'});try{await resolve(p);await p.clock.runFor(6000);expect(await p.evaluate(()=>(window as any).calls)).toBe(2);
 await resolve(p,decision);expect(await p.evaluate(()=>(window as any).state.allowed)).toBe(decision==='CLEARED');}finally{await p.close();}
});
it('backs off 2/4/8 seconds and never overlaps a slow fetch',async()=>{
 const p=await mounted();try{
 await p.clock.runFor(10000);expect(await p.evaluate(()=>(window as any).calls)).toBe(1);
 for(const delay of [2000,4000,8000]){await p.evaluate(()=>(window as any).responses.shift().reject({status:503}));await p.clock.runFor(delay-1);const before=await p.evaluate(()=>(window as any).calls);await p.clock.runFor(1);expect(await p.evaluate(()=>(window as any).calls)).toBe(before+1);}
 expect(await p.evaluate(()=>(window as any).maxActive)).toBe(1);expect(await p.evaluate(()=>(window as any).calls)).toBe(4);
 }finally{await p.close();}
});
it('queues a boundary refresh until a slow initial request completes',async()=>{
 const p=await mounted({closeAt:'2026-11-21T10:00:05Z'});try{await p.clock.runFor(10000);expect(await p.evaluate(()=>(window as any).calls)).toBe(1);
 await resolve(p);expect(await p.evaluate(()=>(window as any).calls)).toBe(2);expect(await p.evaluate(()=>(window as any).state.allowed)).toBe(false);
 await resolve(p,'PENDING');expect(await p.evaluate(()=>(window as any).maxActive)).toBe(1);}finally{await p.close();}
});
it('stops retrying a 4xx and drops a response for an old configuration',async()=>{
 const p=await mounted();try{await p.evaluate(()=>(window as any).responses.shift().reject({status:403}));await p.clock.runFor(60000);expect(await p.evaluate(()=>(window as any).calls)).toBe(1);
 await p.evaluate(()=>{const w=window as any;w.renderHook({...w.props,id:2});});await p.waitForFunction(()=>(window as any).calls===2);
 await p.evaluate(()=>{const w=window as any;w.renderHook({...w.props,id:3});});await p.evaluate(()=>Promise.resolve());
 await resolve(p,'CLEARED');expect(await p.evaluate(()=>(window as any).state.allowed)).toBe(false);expect(await p.evaluate(()=>(window as any).maxActive)).toBe(1);
 await p.clock.runFor(2000);await resolve(p,'PENDING');expect(await p.evaluate(()=>(window as any).state.decision)).toBe('PENDING');}finally{await p.close();}
});
it('does not rerender every second far from a deadline',async()=>{
 const p=await mounted({closeAt:'2027-01-01T10:00:00Z'});try{await resolve(p);const renders=await p.evaluate(()=>(window as any).renders);await p.clock.runFor(60000);expect(await p.evaluate(()=>(window as any).renders)).toBe(renders);}finally{await p.close();}
});
