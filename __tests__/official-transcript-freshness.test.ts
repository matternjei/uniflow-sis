import {it,expect,vi} from 'vitest';
import {QueryClient} from '@tanstack/react-query';
import {declarations} from './wp7c-source';
import {orderTranscript} from '../utils/transcriptOrdering';
const old={studentId:'S1',studentName:'Student',years:[],institution:{name:'Old School'}};
function pageDownload(deps:Record<string,unknown>){
 return declarations('pages/GenerateTranscript.tsx',['handleDownload'],deps).handleDownload;
}
it('the next official download refetches a cached transcript after the GET school name changes',async()=>{
 const client=new QueryClient();const key=['official-transcript','S1'];
 client.setQueryData(key,old);
 const get=vi.fn(async()=>({...old,institution:{name:'New School'}}));
 const download=vi.fn();
 const refetch=vi.fn(async()=>({data:await client.fetchQuery({queryKey:key,queryFn:get,staleTime:0}),error:null}));
 await pageDownload({orderedTranscript:client.getQueryData(key),refetchTranscript:refetch,orderTranscript,
  downloadOfficialTranscript:download,setIsDownloading:vi.fn(),showToast:vi.fn()})();
 expect(get).toHaveBeenCalledTimes(1);
 expect(download.mock.calls[0][0].institution.name).toBe('New School');
 client.clear();
});
it('a failed refetch never renders cached data and keeps the current error toast',async()=>{
 const download=vi.fn(),toast=vi.fn(),loading=vi.fn();
 await pageDownload({orderedTranscript:old,refetchTranscript:vi.fn(async()=>({data:old,error:new Error('offline')})),
  orderTranscript,downloadOfficialTranscript:download,setIsDownloading:loading,showToast:toast})();
 expect(download).not.toHaveBeenCalled();
 expect(toast).toHaveBeenCalledWith('Failed to generate PDF. Please try again.','error');
 expect(loading).toHaveBeenLastCalledWith(false);
});
