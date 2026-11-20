import React from 'react';
import {afterEach,describe,it,expect,vi} from 'vitest';
import {declarations} from './wp7c-source';

// Run the real Modal hooks and 200ms closing lifecycle against focusable elements.
// The separate browser recheck verifies the resulting native DOM focus.
class Focusable {
  static active:Focusable;
  constructor(public name:string,public order:string[]){}
  focus(){Focusable.active=this;this.order.push(this.name);}
  hasAttribute(){return false;}getAttribute(){return null;}
  querySelectorAll(){return [field];}
}
let field:Focusable;
const same=(a:any[],b:any[])=>a?.length===b?.length&&a.every((v,i)=>Object.is(v,b[i]));
function modalHarness(props:any,order:string[]){
  const slots:any[]=[];let cursor=0,dirty=true;const pending:any[]=[];let tree:any;
  const state=(value:any)=>{const i=cursor++;if(!(i in slots))slots[i]=value;return [slots[i],(next:any)=>{const v=typeof next==='function'?next(slots[i]):next;if(!Object.is(v,slots[i])){slots[i]=v;dirty=true;}}];};
  const ref=(value:any)=>{const i=cursor++;return slots[i]??(slots[i]={current:value});};
  const callback=(fn:any,deps:any[])=>{const i=cursor++;if(!slots[i]||!same(slots[i].deps,deps))slots[i]={deps,fn};return slots[i].fn;};
  const effect=(fn:any,deps:any[])=>{const i=cursor++;if(!slots[i]||!same(slots[i].deps,deps))pending.push({i,fn,deps});};
  const listeners=new Map();
  const doc:any={get activeElement(){return Focusable.active;},body:{style:{overflow:''}},addEventListener:(key:string,fn:any)=>listeners.set(key,fn),removeEventListener:(key:string)=>listeners.delete(key)};
  const raf:any[]=[];
  const {Modal}=declarations('components/ui/Modal.tsx',['sizeClasses','Modal'],{
    React,useState:state,useRef:ref,useCallback:callback,useEffect:effect,useId:()=>{cursor++;return 'title';},
    createPortal:(node:any)=>node,document:doc,HTMLElement:Focusable,requestAnimationFrame:(fn:any)=>raf.push(fn),setTimeout,clearTimeout,
  });
  function attach(n:any){if(!n||typeof n!=='object')return;if(n.props?.role==='dialog')n.props.ref.current=new Focusable('dialog',order);for(const c of React.Children.toArray(n.props?.children))attach(c);}
  const flush=()=>{dirty=true;let iterations=0;while(dirty){if(iterations++>30)throw Error('Modal failed to settle');dirty=false;cursor=0;tree=Modal(props);attach(tree);
    const effects=pending.splice(0);for(const e of effects)slots[e.i]?.cleanup?.();for(const e of effects)slots[e.i]={deps:e.deps,cleanup:e.fn()};for(const fn of raf.splice(0))fn();}};
  flush();return {props,flush,escape:()=>{listeners.get('keydown')?.({key:'Escape'});flush();},close:()=>{props.isOpen=false;flush();},unmount:()=>slots.forEach(s=>s?.cleanup?.()),tree:()=>tree};
}
afterEach(()=>vi.useRealTimers());
describe('Modal close completion',()=>{
  it('the actual Temporary Passwords wrapper forwards close completion to Modal',()=>{
    const after=vi.fn();const Modal=()=>null;const Button=()=>null;
    const {TemporaryCredentialsModal}=declarations('pages/user-management/index.tsx',['TemporaryCredentialsModal'],{React,Modal,Button});
    const node=TemporaryCredentialsModal({credentials:[],onClose:()=>{},onAfterClose:after});
    expect(node.props.onAfterClose).toBe(after);
  });
  it('Button forwards the ref to its native button',()=>{
    const {Button}=declarations('components/ui/Button.tsx',['variantClasses','sizeClasses','Button'],{React});
    const target=React.createRef<HTMLButtonElement>();
    const element=Button.render?Button.render({children:'Add User'},target):Button({children:'Add User'},target);
    expect(element.type).toBe('button');expect(element.props.ref).toBe(target);
  });
  it.each(['Done/Cancel','Escape'])('%s restores captured focus before onAfterClose, exactly once',kind=>{
    vi.useFakeTimers();const order:string[]=[];const add=new Focusable('add',order);field=new Focusable('field',order);Focusable.active=add;
    const after=vi.fn(()=>order.push('after'));let m:any;
    const props={isOpen:true,onClose:()=>{props.isOpen=false;},onAfterClose:after,title:'Test',children:'Body'};
    m=modalHarness(props,order);expect(Focusable.active).toBe(field);
    if(kind==='Escape')m.escape();else m.close();
    expect(after).not.toHaveBeenCalled();vi.advanceTimersByTime(200);m.flush();
    expect(after).toHaveBeenCalledTimes(1);expect(order.slice(-2)).toEqual(['add','after']);m.flush();expect(after).toHaveBeenCalledTimes(1);
  });
  it('does not fire onAfterClose on re-render or unmount',()=>{
    vi.useFakeTimers();const order:string[]=[];field=new Focusable('field',order);Focusable.active=new Focusable('add',order);const after=vi.fn();
    const m=modalHarness({isOpen:true,onClose:()=>{},onAfterClose:after,title:'Test'},order);m.flush();m.unmount();expect(after).not.toHaveBeenCalled();
  });
  it('temporary-password close overrides a captured form field with the native Add User target',()=>{
    vi.useFakeTimers();const order:string[]=[];const add=new Focusable('add',order);field=new Focusable('form-field',order);Focusable.active=add;
    const addProps={isOpen:true,onClose:()=>{addProps.isOpen=false;},title:'Add User'};const first=modalHarness(addProps,order);
    const tempProps={isOpen:true,onClose:()=>{tempProps.isOpen=false;},onAfterClose:()=>add.focus(),title:'Temporary Passwords'};
    const second=modalHarness(tempProps,order);first.close();vi.advanceTimersByTime(200);first.flush();
    second.close();vi.advanceTimersByTime(200);second.flush();expect(Focusable.active).toBe(add);
  });
});
