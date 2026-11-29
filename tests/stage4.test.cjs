const {test}=require('node:test');
const assert=require('node:assert/strict');
const fs=require('node:fs');
const vm=require('node:vm');
const path=require('node:path');
/* Loads the real frontend scripts (i18n, features, reports, app) in a sandbox and records every API call. */
function scope(){
 const calls=[];
 const c={window:{TAJ_API_BASE:'https://api.example.test/api/v1',addEventListener(){}},localStorage:{getItem(){return null},setItem(){},removeItem(){}},location:{hash:'',search:'',pathname:'/'},console,URL,URLSearchParams,FormData:class{constructor(){this.e=[]}append(k,v){this.e.push([k,v])}},setTimeout(){},clearTimeout(){},document:{querySelector(){return null},querySelectorAll(){return []},getElementById(){return null},body:{insertAdjacentHTML(){}}},Math,Date,JSON,Promise,Object,Array,Number,String};
 vm.createContext(c);
 for(const f of ['i18n.js','features.js','stage5.js','reports.js','identity.js','vip.js','app.js']) vm.runInContext(fs.readFileSync(path.join(__dirname,'../js',f),'utf8'),c);
 c.toast=()=>{}; c.render=()=>{}; c.closeModal=()=>{};
 c.api=async(p,o={})=>{ calls.push({path:p,method:o.method||'GET',body:o.body}); return c.__next?c.__next(p,o):null; };
 return {c,calls};
}
test('stage4: report pages are routed as dashboard pages; admin report pages require the admin area',()=>{
 const {c}=scope();
 assert.equal(c.isDashboardPage('reports'),true);
 assert.equal(c.isDashboardPage('report-12'),true);
 assert.equal(c.isAdminPage('admin-report-5'),true);
 assert.equal(c.isAdminPage('admin-sanctions'),true);
 assert.equal(c.isAdminPage('report-5'),false);
});
test('stage4: admin area renders nothing sensitive for non-admins (UI hint; backend enforces 403)',async()=>{
 const {c,calls}=scope();
 vm.runInContext("state.accessToken='x'; state.me={id:3,role:'CLIENT'}; state.page='admin-report-1'",c);
 const html=await c.adminPage();
 assert.match(html,/Доступ только для администратора/);
 assert.equal(calls.length,0);
});
test('stage4: report notifications open the reporter page, assignment opens the admin page',()=>{
 const {c}=scope();
 assert.equal(c.notificationTarget({type:'REPORT_ADMIN_RESPONSE',entityType:'REPORT',entityId:7,payload:'{}'}),'report-7');
 assert.equal(c.notificationTarget({type:'REPORT_ASSIGNED',entityType:'REPORT',entityId:7,payload:'{}'}),'admin-report-7');
 assert.equal(c.notificationTitle({type:'REPORT_ADMIN_RESPONSE'}),'Новый ответ администратора по жалобе');
});
test('stage4: evidence validation rejects wrong types and files over 20 MB',()=>{
 const {c}=scope();
 assert.equal(c.validateEvidenceFile({name:'a.png',type:'image/png',size:100}),null);
 assert.match(c.validateEvidenceFile({name:'a.exe',type:'application/x-msdownload',size:100}),/Недопустимый тип/);
 assert.match(c.validateEvidenceFile({name:'a.png',type:'image/png',size:21*1024*1024}),/слишком большой/);
});
test('stage4: permanent ban is never sent without explicit confirmation',async()=>{
 const {c,calls}=scope();
 const el={'#sanType':{value:'PERMANENT_BAN'},'#sanReason':{value:'Repeated fraud'},'#sanConfirm':{checked:false},'#sanBtn':{dataset:{}}};
 c.document.querySelector=s=>el[s]||null;
 await c.adminSanction(9);
 assert.equal(calls.length,0);
 el['#sanConfirm'].checked=true;
 await c.adminSanction(9);
 assert.equal(calls.length,1);
 assert.equal(calls[0].path,'/admin/reports/9/sanctions');
 assert.equal(calls[0].body.confirmPermanent,true);
});
test('stage4: temporary ban sends duration in hours (days x 24)',async()=>{
 const {c,calls}=scope();
 const el={'#sanType':{value:'TEMPORARY_BAN'},'#sanReason':{value:'Cool down'},'#sanDuration':{value:'3'},'#sanUnit':{value:'24'},'#sanBtn':{dataset:{}}};
 c.document.querySelector=s=>el[s]||null;
 await c.adminSanction(4);
 assert.equal(calls[0].body.durationHours,72);
});
test('stage4: reporter cannot send status or reporter fields when creating a report',async()=>{
 const {c,calls}=scope();
 const el={'#reportFormError':{textContent:''},'#reportTargetType':{value:'PROFILE'},'#reportTargetId':{value:'5'},'#reportCategory':{value:'FRAUD'},'#reportReason':{value:'Asked to pay outside'},'#reportDetails':{value:''},'#reportFiles':{files:[]},'#reportSubmitBtn':{dataset:{}}};
 c.document.querySelector=s=>el[s]||null; c.__next=()=>({id:1});
 await c.submitReport();
 assert.equal(calls[0].path,'/reports');
 assert.deepEqual(Object.keys(calls[0].body).sort(),['category','details','reason','targetId','targetType']);
});
test('stage4: admin list sends search, filters and sort to the backend',async()=>{
 const {c,calls}=scope();
 vm.runInContext("state.admin.rf={q:'spam',status:'IN_REVIEW',priority:'HIGH',category:'SPAM',targetType:'PROFILE',from:'',to:'',unassigned:'true',sort:'priority',direction:'desc'}; state.admin.reportsPage=2",c);
 c.__next=()=>({content:[],totalPages:0,page:2});
 await c.adminReportsPage();
 const u=new URL('https://x'+calls[0].path);
 assert.equal(u.pathname,'/admin/reports');
 for(const [k,v] of Object.entries({q:'spam',status:'IN_REVIEW',priority:'HIGH',category:'SPAM',targetType:'PROFILE',unassigned:'true',sort:'priority',direction:'desc',page:'2'})) assert.equal(u.searchParams.get(k),v);
});
test('stage4: user content in reports is HTML-escaped (XSS)',async()=>{
 const {c}=scope();
 vm.runInContext("state.accessToken='x'; state.me={id:1,role:'CLIENT'}",c);
 c.__next=p=>p.endsWith('/history')?[]:({report:{id:1,status:'NEW',targetType:'PROFILE',targetId:2,category:'SPAM',reason:'<img src=x onerror=alert(1)>',details:null},publicComments:[{id:1,authorId:9,visibility:'PUBLIC',body:'<script>x</script>'}],evidence:[]});
 const html=await c.reportDetailsPage(1);
 assert.doesNotMatch(html,/<img src=x/);
 assert.doesNotMatch(html,/<script>x/);
 assert.match(html,/&lt;img/);
});
test('stage4: every new UI phrase has Tajik and English translations',()=>{
 const {c}=scope();
 for(const s of ['Мои жалобы','Отправить жалобу','Журнал санкций','Применить санкцию','Последние действия модерации','Ожидает ответа','Постоянная блокировка']){
   assert.notEqual(c.window.TAJ_I18N.translate(s,'en'),s,s);
   assert.notEqual(c.window.TAJ_I18N.translate(s,'tg'),s,s);
 }
});
