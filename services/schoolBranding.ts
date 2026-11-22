import type { InstitutionSettings } from '../types';

// SCHOOL DEFAULTS START
export const SCHOOL_DEFAULTS = {
  NAME:'NURSING TRAINING COLLEGE', SHORT_NAME:'Bolga NTC', DISPLAY_NAME:'Nursing Training College, Bolgatanga',
  SIGNOFF_NAME:'NTC Bolga', FOOTER_NAME:'NTC Bolgatanga', SUBTITLE:'School of Nursing and Midwifery',
  ADDRESS:'Bolgatanga', CONTACT:'+233382097440', WEBSITE:'ntcbolga.com', EMAIL:'info@ntcbolga.com',
  HEAD:'MRS. WINIFRED PORSAA WONDONG', ACCOUNT_EMAIL_DOMAIN:'ntcbolga.edu',
};
// SCHOOL DEFAULTS END

export function resolveSchoolEnvironment(env: Record<string, string | undefined>) {
  if (/[<>&"]/.test(env.VITE_SCHOOL_SHORT_NAME ?? '')) {
    throw new Error('VITE_SCHOOL_SHORT_NAME must not contain <, >, &, or "');
  }
  const keys=Object.keys(SCHOOL_DEFAULTS) as (keyof typeof SCHOOL_DEFAULTS)[];
  const missing=keys.filter(key=>!env['VITE_SCHOOL_'+key]?.trim()).map(key=>'VITE_SCHOOL_'+key);
  if(env.VITE_SCHOOL_STRICT==='1' && missing.length) throw new Error('Missing school settings: '+missing.join(', '));
  return Object.fromEntries(keys.map(key=>['VITE_SCHOOL_'+key,env['VITE_SCHOOL_'+key] || SCHOOL_DEFAULTS[key]])) as Record<string,string>;
}

const env = resolveSchoolEnvironment(import.meta.env ?? {});
export const defaultInstitution: InstitutionSettings = {
  name:env.VITE_SCHOOL_NAME,shortName:env.VITE_SCHOOL_SHORT_NAME,displayName:env.VITE_SCHOOL_DISPLAY_NAME,
  signoffName:env.VITE_SCHOOL_SIGNOFF_NAME,footerName:env.VITE_SCHOOL_FOOTER_NAME,subtitle:env.VITE_SCHOOL_SUBTITLE,
  address:env.VITE_SCHOOL_ADDRESS,contact:env.VITE_SCHOOL_CONTACT,website:env.VITE_SCHOOL_WEBSITE,email:env.VITE_SCHOOL_EMAIL,
  headOfInstitution:env.VITE_SCHOOL_HEAD,accountEmailDomain:env.VITE_SCHOOL_ACCOUNT_EMAIL_DOMAIN,
};
export const SCHOOL_ASSETS = {logoUrl:'/logo.jpeg',logoFallback:'/logo.jpeg',name:defaultInstitution.shortName!,schoolName:defaultInstitution.displayName!};
