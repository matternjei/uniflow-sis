import {it,expect,vi} from 'vitest';
import React from 'react';
import {renderToStaticMarkup} from 'react-dom/server';
const brand=vi.hoisted(()=>({name:'Custom School',shortName:'Custom Short',displayName:'Custom College',accountEmailDomain:'custom.example'}));
vi.mock('../services/schoolBranding',()=>({SCHOOL_ASSETS:{name:'Custom Short',schoolName:'Custom College',logoUrl:'/logo.jpeg',logoFallback:'/logo.jpeg'}}));
vi.mock('../services/api/institutionService',()=>({useInstitution:()=>brand}));
vi.mock('../context/AuthContext',()=>({useAuth:()=>({user:{id:'S1',name:'Student',role:'STUDENT'},login:vi.fn(),logout:vi.fn()})}));
vi.mock('react-router-dom',()=>({useNavigate:()=>vi.fn(),useLocation:()=>({pathname:'/dashboard'}),Link:({children,to,...props}:any)=>React.createElement('a',{href:to,...props},children)}));
vi.mock('../services/dataService',()=>({loginUser:vi.fn(),formatActiveSession:()=>'',fetchActiveCoursesForEntry:vi.fn(),subscribeToUnreadResultsCount:vi.fn()}));
vi.mock('../services/webauthnService',()=>({isWebAuthnSupported:()=>false,authenticateWithPasskey:vi.fn()}));
vi.mock('../components/Toast',()=>({useToast:()=>({showToast:vi.fn()})}));
vi.mock('../hooks/useActiveSession',()=>({useActiveSession:()=>({activeConfig:null})}));
vi.mock('../components/FeatureGuard',()=>({default:({children}:any)=>children}));
vi.mock('../components/ui',()=>({Badge:({children}:any)=>React.createElement('span',null,children),HelpHint:()=>null}));
import Login from '../pages/Login';
import Forgot from '../pages/ForgotPassword';
import Sidebar from '../components/Sidebar';
it('sign-in renders the build branding in desktop and mobile copies',()=>{
 const html=renderToStaticMarkup(React.createElement(Login));expect(html).toContain('Custom Short');expect(html).toContain('Custom College');expect(html).not.toMatch(/bolga|ntcbolga/i);
});
it('password reset uses the deployment image path without fetching institution details',()=>{
 const html=renderToStaticMarkup(React.createElement(Forgot));expect(html).toContain('/logo.jpeg');expect(html).not.toMatch(/bolga|ntcbolga/i);
});
it('signed-in sidebar uses the resolved institution short name',()=>{
 const html=renderToStaticMarkup(React.createElement(Sidebar,{isOpen:true,isDesktopCollapsed:false,onClose:vi.fn(),onDesktopCollapse:vi.fn()}));
 expect(html).toContain('Custom Short');expect(html).not.toMatch(/bolga|ntcbolga/i);
});
