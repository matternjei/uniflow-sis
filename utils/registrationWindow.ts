export type ClearanceDecision = 'NORMAL' | 'PENDING' | 'DENIED' | 'LOCKED' | 'CLEARED';

/** Window permission only; billing, holds, prerequisites and offerings remain separate. */
export function registrationWindow({isOpen,closeAt,now=Date.now(),decision='NORMAL',lateMode=false}: {
  isOpen:boolean;closeAt?:string|null;now?:number;decision?:ClearanceDecision;lateMode?:boolean;
}) {
  const expired=!!closeAt && new Date(closeAt).getTime()<=now;
  const enforced=lateMode || expired || ['PENDING','LOCKED','CLEARED'].includes(decision);
  const denied=['PENDING','DENIED','LOCKED'].includes(decision);
  return {allowed:!denied && (enforced ? decision==='CLEARED' : isOpen),expired,enforced};
}
