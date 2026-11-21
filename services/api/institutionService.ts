import { useEffect, useState } from 'react';
import type { InstitutionSettings } from '../../types';
import { fetchList } from './_shared';
import { defaultInstitution } from '../schoolBranding';

let cached: InstitutionSettings | undefined;
let pending: Promise<InstitutionSettings> | undefined;
let generation = 0;
const listeners = new Set<() => void>();

export function invalidateInstitution() {
  generation++;
  cached = undefined;
  pending = undefined;
  listeners.forEach(listener => listener());
}

/** GET already creates the singleton server-side; readers never need POST. */
export function getInstitution(): Promise<InstitutionSettings> {
  if(cached) return Promise.resolve(cached);
  if(pending) return pending;
  const started = generation;
  pending = fetchList<InstitutionSettings>('/institution-settings/').then(rows => {
    if(!rows[0]) throw new Error('Institution details unavailable');
    if(started !== generation) return getInstitution();
    cached = {...defaultInstitution,...rows[0]};
    listeners.forEach(listener=>listener());
    return cached;
  }).catch(()=>started === generation ? defaultInstitution : getInstitution()).finally(()=>{if(started===generation) pending=undefined;});
  return pending;
}

export function useInstitution() {
  const [institution,setInstitution] = useState(cached ?? defaultInstitution);
  useEffect(()=>{
    let active=true;
    const update=()=>{
      setInstitution(cached ?? defaultInstitution);
      if(!cached) void getInstitution().then(value=>{if(active)setInstitution(value);});
    };
    listeners.add(update);
    update();
    return ()=>{active=false;listeners.delete(update);};
  },[]);
  return institution;
}
