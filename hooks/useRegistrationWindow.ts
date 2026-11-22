import {useEffect,useRef,useState} from 'react';
import {fetchEffectiveRegistrationClearance} from '../services/api/academicService';
import {registrationWindow,type ClearanceDecision} from '../utils/registrationWindow';

export function useRegistrationWindow({id,isOpen,closeAt,lateMode=false,enabled=true}: {
  id?:string|number;isOpen:boolean;closeAt?:string|null;lateMode?:boolean;enabled?:boolean;
}) {
  const key=JSON.stringify([id,isOpen,closeAt,lateMode,enabled]);
  const [now,setNow]=useState(Date.now());
  const [result,setResult]=useState({key:'',decision:'PENDING' as ClearanceDecision,reason:'',settled:false});
  const sequence=useRef(0);
  const inFlight=useRef<number|null>(null);
  useEffect(()=>{
    ++sequence.current;
    if(!enabled || !id)return;
    let active=true,backoff=2000,halted=false,queued=false;
    let retryTimer:ReturnType<typeof setTimeout>|undefined,boundaryTimer:ReturnType<typeof setTimeout>|undefined;
    const pending=()=>setResult({key,decision:'PENDING',reason:'',settled:false});
    const scheduleRetry=(delay:number)=>{
      clearTimeout(retryTimer);retryTimer=setTimeout(()=>{void refresh();},delay);
    };
    const refresh=async()=>{
      if(!active || halted)return;
      if(inFlight.current!==null){scheduleRetry(2000);return;}
      const request=++sequence.current;inFlight.current=request;
      try{
        const value=await fetchEffectiveRegistrationClearance({academicConfigId:id,registrationType:'REGULAR'});
        if(active && sequence.current===request){
          setResult({key,decision:value.decision,reason:value.reason||'',settled:true});backoff=2000;
        }
      }catch(error:any){
        if(active && sequence.current===request){
          pending();
          if(error?.status>=400 && error?.status<500)halted=true;
          else{scheduleRetry(backoff);backoff=Math.min(backoff*2,60000);}
        }
      }finally{
        if(inFlight.current===request)inFlight.current=null;
        if(active && queued){queued=false;void refresh();}
      }
    };
    const deadline=closeAt ? new Date(closeAt).getTime() : NaN;
    const scheduleBoundary=()=>{
      const remaining=deadline-Date.now();if(!(remaining>0))return;
      boundaryTimer=setTimeout(()=>{
        if(Date.now()<deadline){scheduleBoundary();return;}
        ++sequence.current;setNow(Date.now());pending();
        if(inFlight.current!==null)queued=true;else void refresh();
      },Math.min(remaining,2147483647));
    };
    setNow(Date.now());pending();void refresh();scheduleBoundary();
    return ()=>{active=false;++sequence.current;clearTimeout(retryTimer);clearTimeout(boundaryTimer);};
  },[key,id,isOpen,closeAt,lateMode,enabled]);
  const settled=!enabled || (result.key===key && result.settled);
  const decision=enabled ? (settled ? result.decision : 'PENDING') : 'NORMAL';
  const window=registrationWindow({isOpen,closeAt,now,decision,lateMode});
  return {...window,allowed:settled && window.allowed,settled,decision,reason:result.key===key?result.reason:'',now};
}
