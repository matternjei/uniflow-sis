import {readFileSync} from 'node:fs';
import ts from 'typescript';
import {describe,it,expect,vi} from 'vitest';
import {UserRole} from '../types';
// Execute the actual page closures without adding a DOM dependency.
const source=ts.createSourceFile('page.tsx',readFileSync(process.env.WP7_PAGE_SOURCE || new URL('../pages/user-management/index.tsx',import.meta.url),'utf8'),ts.ScriptTarget.Latest,true);
function handler(name:string,deps:Record<string,any>){
 let text='';
 function visit(n:ts.Node){if(ts.isVariableDeclaration(n)&&n.name.getText(source)===name)text=n.initializer!.getText(source);ts.forEachChild(n,visit);}
 visit(source);if(!text)throw new Error('Missing handler '+name);
 const js=ts.transpileModule('const handler = '+text,{compilerOptions:{target:ts.ScriptTarget.ES2022,module:ts.ModuleKind.None}}).outputText;
 return new Function(...Object.keys(deps),js+';return handler;')(...Object.values(deps));
}
const row={id:'new',email:'new@example.invalid',name:'New',role:UserRole.STUDENT};
function deps(result:any){
 const d:any={UserRole,validate:()=>({success:true}),userFormSchema:{},formData:{...row,program:'RGN',sex:'FEMALE',dateOfBirth:'2000-01-01'},
 selectedDepartments:[],departments:[],isEditing:false,editingUserId:null,editingOriginalUser:null,users:[],importPreview:[row],
 bulkCreateUsers:vi.fn().mockResolvedValue(result),setUsers:vi.fn(),setIsProcessing:vi.fn(),setCreatedCredentials:vi.fn(),
 setImportStep:vi.fn(),setImportPreview:vi.fn(),setImportErrors:vi.fn(),fileInputRef:{current:null},setShowModal:vi.fn(),resetForm:vi.fn(),showToast:vi.fn(),
 reloadUsers:vi.fn().mockResolvedValue(undefined),extractErrorMessage:(_e:any,f:string)=>f};
 // The common presentation closure is part of the page when present.
 try {d.reportCreationResult=handler('reportCreationResult',d);}catch{}
 return d;
}
describe('live user-management handlers',()=>{
 it('explains that an unknown sign-in account was not deleted',async()=>{
  const d=deps({});
  Object.assign(d,{confirmAction:{type:'delete',target:row,targetId:'new'},setConfirmAction:vi.fn(),
   SystemIntegrity:{deleteUserFullProfile:vi.fn().mockResolvedValue({deleted:true,authAccountRemoved:false,reason:'no_login_found'})}});
  await handler('executeConfirmAction',d)();
  expect(d.showToast).toHaveBeenCalledWith('Profile deleted. No sign-in account was linked to it; if this person had a login, remove it in the Firebase console.','warning');
 });
 it('announces retained staff assignments after login removal',async()=>{
  const d=deps({});
  Object.assign(d,{confirmAction:{type:'delete',target:{...row,role:UserRole.TUTOR},targetId:'new'},setConfirmAction:vi.fn(),
   SystemIntegrity:{deleteUserFullProfile:vi.fn().mockResolvedValue({deleted:true,authAccountRemoved:true,accountDeactivated:true})}});
  await handler('executeConfirmAction',d)();
  expect(d.showToast).toHaveBeenCalledWith('Staff member removed and login deleted. Their past records and course assignments are kept; reassign their courses.','success');
 });
 it('does not confuse an institutional ID with another loaded staff profile PK',async()=>{
  const d=deps({created:1,credentials:[],skipped:[],results:[]});
  d.formData={...d.formData,id:'71',role:UserRole.TUTOR};
  d.users=[{id:'71',role:UserRole.TUTOR,name:'Unrelated profile'}];
  await handler('handleSubmitUser',d)({preventDefault:vi.fn()});
  expect(d.bulkCreateUsers).toHaveBeenCalled();
  expect(d.reloadUsers).toHaveBeenCalled();
 });
 it.each(['handleSubmitUser','handleCommitImport'])('%s rejects a duplicate without inserting a row or displaying credentials',async(name)=>{
  const d=deps({created:0,credentials:[],skipped:[{id:'new',row:1,reason:'email already in use'}],orphanLogins:[],unknownLogins:[],results:[]});
  await handler(name,d)({preventDefault:vi.fn()});
  expect(d.setUsers).not.toHaveBeenCalled();expect(d.setCreatedCredentials).not.toHaveBeenCalled();
  expect(d.showToast.mock.calls.some(([message,tone]:any[])=>tone==='error'&&message.includes('email already in use'))).toBe(true);
 });
 it.each(['handleSubmitUser','handleCommitImport'])('%s reloads authoritative rows and preserves confirmed credentials if reload fails',async(name)=>{
  const d=deps({created:1,credentials:[{id:'new',email:row.email,tempPassword:'private-temp'}],skipped:[],orphanLogins:[],unknownLogins:[],results:[]});
  d.reloadUsers.mockRejectedValue(new Error('offline'));
  await handler(name,d)({preventDefault:vi.fn()});
  expect(d.reloadUsers).toHaveBeenCalled();expect(d.setUsers).not.toHaveBeenCalled();
  expect(d.setCreatedCredentials).toHaveBeenCalled();
  expect(d.showToast.mock.calls.flat().join(' ')).not.toContain('private-temp');
 });
 it('staff deletion failures leave the row present',async()=>{
  const d=deps({});
  Object.assign(d,{confirmAction:{type:'delete',target:{...row,role:UserRole.TUTOR},targetId:'new'},setConfirmAction:vi.fn(),
   SystemIntegrity:{deleteUserFullProfile:vi.fn().mockRejectedValue(new Error('offline'))}});
  await handler('executeConfirmAction',d)();
  expect(d.SystemIntegrity.deleteUserFullProfile).toHaveBeenCalledWith(d.confirmAction.target);
  expect(d.setUsers).not.toHaveBeenCalled();
 });
});
