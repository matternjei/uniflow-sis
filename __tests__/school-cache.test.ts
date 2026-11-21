import {it,expect,vi,beforeEach} from 'vitest';
const mock=vi.hoisted(()=>({fetch:vi.fn(),api:vi.fn()}));
vi.mock('../services/api/_shared',()=>({fetchList:mock.fetch,apiFetch:mock.api}));
import {getInstitution,invalidateInstitution} from '../services/api/institutionService';
beforeEach(()=>{invalidateInstitution();vi.clearAllMocks();});
it('deduplicates concurrent reads and retains successful results',async()=>{
 mock.fetch.mockResolvedValue([{name:'Cached School'}]);
 const [a,b]=await Promise.all([getInstitution(),getInstitution()]);
 expect(a.name).toBe('Cached School');expect(b).toBe(a);
 expect((await getInstitution()).name).toBe('Cached School');expect(mock.fetch).toHaveBeenCalledTimes(1);
});
it('a failed fetch is a one-render fallback and the next document retries',async()=>{
 mock.fetch.mockRejectedValueOnce(new Error('offline')).mockResolvedValueOnce([{name:'Recovered School'}]);
 expect((await getInstitution()).name).toBe('NURSING TRAINING COLLEGE');
 expect((await getInstitution()).name).toBe('Recovered School');expect(mock.fetch).toHaveBeenCalledTimes(2);
});
it('an in-flight read cannot populate a cache after invalidation',async()=>{
 let resolve!:(value:any)=>void;
 mock.fetch.mockReturnValueOnce(new Promise(r=>{resolve=r;})).mockResolvedValueOnce([{name:'New School'}]);
 const old=getInstitution();invalidateInstitution();const fresh=getInstitution();
 resolve([{name:'Old School'}]);expect((await old).name).toBe('New School');await fresh;
 expect((await getInstitution()).name).toBe('New School');expect(mock.fetch).toHaveBeenCalledTimes(2);
});
