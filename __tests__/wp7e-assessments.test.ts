import {readFileSync} from 'node:fs';
import ts from 'typescript';
import {describe,it,expect,vi} from 'vitest';
import {buildStaffIdentityIndex,staffIdentityValues} from '../utils/staffIdentity';

// Execute the real shared fetchList with its transport isolated.
const ast=ts.createSourceFile('shared.ts',readFileSync(new URL('../services/api/_shared.ts',import.meta.url),'utf8'),ts.ScriptTarget.Latest,true);
const declaration=ast.statements.find(n=>ts.isFunctionDeclaration(n)&&n.name?.text==='fetchList')!;
const js=ts.transpileModule(declaration.getText(ast).replace(/^export /,''),{compilerOptions:{target:ts.ScriptTarget.ES2022,module:ts.ModuleKind.None}}).outputText;
describe('WP7e shared collection transport regressions',()=>{
  it('takes the complete anonymous array in exactly one request',async()=>{
    const records=Array.from({length:63},(_,index)=>({courseId:String(index),tutorId:'tutor',semester:'1',year:2026,responses:{rating:3},questionComments:{},comments:'Useful sessions.',timestamp:'2026-11-21'}));
    const transport=vi.fn().mockResolvedValue(records);
    const fetchList=new Function('apiFetch',js+';return fetchList;')(transport);
    expect(await fetchList('/tutor-assessments/')).toEqual(records);expect(transport).toHaveBeenCalledTimes(1);
  });
  it('retains identified Admin/Student page traversal',async()=>{
    const transport=vi.fn().mockResolvedValueOnce({results:[{id:1,student:8}],next:'http://localhost:8001/api/v1/tutor-assessments/?page=2'}).mockResolvedValueOnce({results:[{id:2,student:9}],next:null});
    const fetchList=new Function('apiFetch',js+';return fetchList;')(transport);
    expect(await fetchList('/tutor-assessments/')).toEqual([{id:1,student:8},{id:2,student:9}]);expect(transport).toHaveBeenNthCalledWith(2,'/tutor-assessments/?page=2');
  });
});

describe('unchanged TutorAnalytics aggregation with anonymous rows',()=>{
  it.each([false,true])('keeps ratings and comments for Tutor/HOD mode=%s',(isHOD)=>{
    const page=ts.createSourceFile('page.tsx',readFileSync(new URL('../pages/TutorAnalytics.tsx',import.meta.url),'utf8'),ts.ScriptTarget.Latest,true);
    let effect='';
    function visit(node:ts.Node){
      if(ts.isCallExpression(node)&&node.expression.getText(page)==='useEffect'&&node.arguments[0]?.getText(page).includes('assessments.forEach'))effect=node.arguments[0].getText(page);
      ts.forEachChild(node,visit);
    }visit(page);
    const compiled=ts.transpileModule('const aggregate='+effect+';',{compilerOptions:{target:ts.ScriptTarget.ES2022,module:ts.ModuleKind.None}}).outputText;
    const tutor={id:'tutor',name:'Tutor One'},setStats=vi.fn();
    const deps={buildStaffIdentityIndex,staffIdentityValues,assessments:[
      {tutorId:'tutor',courseId:'10',semester:'1',year:2026,responses:{rating:3,text:'Clear examples.'},questionComments:{rating:'Helpful diagrams.'},comments:'Good course.',timestamp:'2026-11-21'},
      {tutorId:'tutor',courseId:'11',semester:'1',year:2026,responses:{rating:5},questionComments:{},comments:'Useful sessions.',timestamp:'2026-11-21'},
    ],questions:[{id:'rating',type:'RATING_5_STAR',category:'Teaching'},{id:'text',type:'FREE_TEXT',category:'Teaching'}],isHOD,user:tutor,currentSemester:'1',staffUsers:[tutor],selectedTutorId:null,setStats,setSelectedTutorId:vi.fn()};
    new Function(...Object.keys(deps),compiled+';aggregate();')(...Object.values(deps));
    const row=setStats.mock.calls[0][0][0];expect(row.overallAverage).toBe(4);expect(row.totalResponses).toBe(2);expect(row.rawComments).toEqual(['Clear examples.','Helpful diagrams.','Good course.','Useful sessions.']);
  });
});
