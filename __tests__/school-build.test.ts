import {it,expect,afterEach,vi} from 'vitest';
import {mkdtempSync,writeFileSync,rmSync,readFileSync} from 'node:fs';
import {tmpdir} from 'node:os';
import {join,resolve} from 'node:path';
import {resolveConfig,createServer} from 'vite';
import {SCHOOL_DEFAULTS,resolveSchoolEnvironment} from '../services/schoolBranding';
const root=resolve(import.meta.dirname,'..');
const original={...process.env};
const dirs:string[]=[];
const literalDefaults={NAME:'NURSING TRAINING COLLEGE',SHORT_NAME:'Bolga NTC',DISPLAY_NAME:'Nursing Training College, Bolgatanga',
 SIGNOFF_NAME:'NTC Bolga',FOOTER_NAME:'NTC Bolgatanga',SUBTITLE:'School of Nursing and Midwifery',ADDRESS:'Bolgatanga',
 CONTACT:'+233382097440',WEBSITE:'ntcbolga.com',EMAIL:'info@ntcbolga.com',HEAD:'MRS. WINIFRED PORSAA WONDONG',ACCOUNT_EMAIL_DOMAIN:'ntcbolga.edu'};
it('locks all literal NTC defaults',()=>{expect(SCHOOL_DEFAULTS).toEqual(literalDefaults);});
it('locks all literal resolved defaults',()=>{expect(resolveSchoolEnvironment({})).toEqual(Object.fromEntries(Object.entries(literalDefaults).map(([k,v])=>['VITE_SCHOOL_'+k,v])));});
it.each(['<','>','&','"'])('rejects markup delimiter %s in the short name',character=>{
 expect(()=>resolveSchoolEnvironment({VITE_SCHOOL_SHORT_NAME:'School'+character})).toThrow('VITE_SCHOOL_SHORT_NAME');
});
afterEach(()=>{for(const k of Object.keys(process.env))if(k.startsWith('VITE_SCHOOL_'))delete process.env[k];Object.assign(process.env,original);for(const d of dirs.splice(0))rmSync(d,{recursive:true,force:true});});
function isolated(file=''){
 for(const k of Object.keys(process.env))if(k.startsWith('VITE_SCHOOL_'))delete process.env[k];
 const dir=mkdtempSync(join(tmpdir(),'uniflow-school-'));dirs.push(dir);writeFileSync(join(dir,'.env.production'),file);return dir;
}
async function config(dir:string){return resolveConfig({configFile:join(root,'vite.config.ts'),configLoader:'native',envDir:dir,mode:'production',logLevel:'silent'},'build');}
it.each(['','Test School'])('transforms the complete HTML title with %s branding',async name=>{
 const envDir=isolated(name?'VITE_SCHOOL_SHORT_NAME='+name+'\n':'');
 const server=await createServer({configFile:join(root,'vite.config.ts'),configLoader:'native',envDir,cacheDir:join(envDir,'.vite'),mode:'production',
  logLevel:'silent',server:{middlewareMode:true,hmr:false,watch:{ignored:['**/*']}},optimizeDeps:{noDiscovery:true}});
 try {
  const html=await server.transformIndexHtml('/index.html',readFileSync(join(root,'index.html'),'utf8'));
  expect(html).toContain('<title>'+(name||'Bolga NTC')+' - Student Information System</title>');expect(html).not.toContain('%VITE_');
 }finally{await server.close();}
});
it('mode-file branding reaches the real Vite config defaults and title placeholder',async()=>{
 const c=await config(isolated('VITE_SCHOOL_SHORT_NAME=Test School\n'));
 expect(c.define?.['import.meta.env.VITE_SCHOOL_SHORT_NAME']).toBe(JSON.stringify('Test School'));
 expect(readFileSync(join(root,'index.html'),'utf8')).toContain('%VITE_SCHOOL_SHORT_NAME% - Student Information System');
});
it('existing process values override mode files',async()=>{
 const dir=isolated('VITE_SCHOOL_SHORT_NAME=File School\n');process.env.VITE_SCHOOL_SHORT_NAME='Process School';
 const c=await config(dir);expect(c.define?.['import.meta.env.VITE_SCHOOL_SHORT_NAME']).toBe(JSON.stringify('Process School'));
});
it('empty Docker values use literal NTC defaults',async()=>{
 const dir=isolated();process.env.VITE_SCHOOL_SHORT_NAME='';const c=await config(dir);
 expect(c.define?.['import.meta.env.VITE_SCHOOL_SHORT_NAME']).toBe('"Bolga NTC"');
});
it('strict build names missing school keys',async()=>{
 const dir=isolated('VITE_SCHOOL_STRICT=1\n');await expect(config(dir)).rejects.toThrow('VITE_SCHOOL_NAME');
});
it('strict complete accepts intentional same-text values and empty is rejected',async()=>{
 const keys=Object.keys(SCHOOL_DEFAULTS);
 const file='VITE_SCHOOL_STRICT=1\n'+keys.map(k=>'VITE_SCHOOL_'+k+'=Custom School').join('\n');
 const dir=isolated(file);expect((await config(dir)).define?.['import.meta.env.VITE_SCHOOL_SHORT_NAME']).toBe('"Custom School"');
 process.env.VITE_SCHOOL_HEAD='';await expect(config(dir)).rejects.toThrow('VITE_SCHOOL_HEAD');
});
it('dev middleware and build emission share a stable resolved manifest',async()=>{
 const c=await config(isolated('VITE_SCHOOL_SHORT_NAME=Test School\nVITE_SCHOOL_DISPLAY_NAME=Test College\n'));
 const plugin=c.plugins.find(p=>p.name==='school-metadata')!;
 let handler:any;let payload='';let contentType='';
 await (plugin.configureServer as any)({middlewares:{use:(fn:any)=>{handler=fn;}}});
 handler({url:'/manifest.json'},{setHeader:(_key:string,value:string)=>{contentType=value;},end:(data:string)=>{payload=data;}},()=>{});
 expect(contentType).toBe('application/manifest+json');
 const manifest=JSON.parse(payload);expect(manifest).toMatchObject({id:'/',name:'Test School - Student Information System',short_name:'Test School',description:'Student Information System for Test College',start_url:'/'});
 const emit=vi.fn();await (plugin.generateBundle as any).call({emitFile:emit});expect(JSON.parse(emit.mock.calls[0][0].source)).toEqual(manifest);
});
it('Docker and compose forward every public school key and strict marker',()=>{
 const docker=readFileSync(join(root,'Dockerfile'),'utf8'),compose=readFileSync(join(root,'docker-compose.yml'),'utf8');
 for(const key of [...Object.keys(SCHOOL_DEFAULTS),'STRICT']){
  expect(docker).toContain('ARG VITE_SCHOOL_'+key);expect(docker).toContain('ENV VITE_SCHOOL_'+key+'=');expect(compose).toContain('VITE_SCHOOL_'+key+':');
 }
});
