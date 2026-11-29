// Stage 9 frontend tests: identity verification page, admin review screens and the global blue badge.
// Run: node --test tests/*.test.cjs
const {test}=require('node:test');
const assert=require('node:assert/strict');
const fs=require('node:fs'), vm=require('node:vm'), path=require('node:path');

function scope(){
  const calls=[], fetches=[];
  const c={window:{TAJ_API_BASE:'https://api.example.test/api/v1',addEventListener(){}},localStorage:{getItem(){return null},setItem(){},removeItem(){}},
    location:{hash:'',search:'',pathname:'/'},console,URL,URLSearchParams,FormData,setTimeout:()=>0,clearTimeout(){},navigator:{},
    document:{querySelector(){return null},querySelectorAll(){return []},body:{insertAdjacentHTML(){}}},confirm:()=>true,
    fetch:async(u)=>{ fetches.push(u); return {ok:true,status:200,blob:async()=>({type:'image/png'})}; }};
  vm.createContext(c);
  for(const f of ['i18n.js','features.js','stage5.js','reports.js','identity.js','vip.js','app.js']) vm.runInContext(fs.readFileSync(path.join(__dirname,'../js',f),'utf8'),c);
  c.toasts=[]; c.toast=m=>c.toasts.push(m); c.render=async()=>{}; c.navs=[]; c.nav=p=>c.navs.push(p);
  c.api=async(p,o={})=>{ calls.push({path:p,method:o.method||'GET',body:o.body}); return c.__next?c.__next(p,o):null; };
  return {c,calls,fetches};
}
const run=(c,code)=>vm.runInContext(code,c);
const REQ={documentTypes:[{type:'PASSPORT',backSideRequired:false},{type:'NATIONAL_ID',backSideRequired:true}],documentContentTypes:['image/png','image/jpeg','image/webp','application/pdf'],selfieContentTypes:['image/png','image/jpeg','image/webp'],maxFileBytes:6291456,minAgeYears:18,resubmitCooldownHours:24,maxSubmissionsPerYear:5};
const statusResponse=(o)=>({status:'NOT_VERIFIED',verified:false,canSubmit:true,submitBlockedReason:null,nextSubmissionAt:null,currentApplication:null,requirements:REQ,...o});

test('stage9: the blue badge appears only when the backend says identityVerified === true', ()=>{
  const {c}=scope();
  assert.match(c.identityBadge(true),/class="id-badge"/);
  assert.match(c.identityBadge(true),/aria-label="Личность подтверждена"/);
  for(const v of [false,undefined,null,'true',1,{active:true}]) assert.equal(c.identityBadge(v),'',String(v));
  assert.match(c.identityBadge(true,true),/Личность подтверждена<\/span>/);
});

test('stage9: VIP or confirmed contacts never show the blue badge in the directory', ()=>{
  const {c}=scope();
  const vipOnly=c.freelancerCard({id:1,name:'Ali',vip:{active:true},contactVerified:true,skills:[]});
  assert.ok(!vipOnly.includes('id-badge'),'VIP must not imply identity verification');
  assert.match(vipOnly,/Контакты подтверждены/);
  const verified=c.freelancerCard({id:2,name:'Bobo',identityVerified:true,skills:[]});
  assert.match(verified,/class="id-badge"/);
});

test('stage9: the same badge is used in chats, reviews and user links', async()=>{
  const {c}=scope();
  run(c,"state.me={id:5,role:'CLIENT'}");
  const meta=c.chatPersonMeta({clientId:5,freelancerId:9,freelancerName:'F',clientIdentityVerified:false,freelancerIdentityVerified:true});
  assert.equal(meta.verified,true,'client sees the freelancer badge');
  const other=c.chatPersonMeta({clientId:7,freelancerId:5,clientName:'C',clientIdentityVerified:false,freelancerIdentityVerified:true});
  assert.equal(other.verified,false,'freelancer sees the client badge, not their own');
  run(c,"state.userCache[9]={id:9,name:'F',identityVerified:true}; state.userCache[10]={id:10,name:'G',identityVerified:false}");
  assert.match(c.userLink(9),/id-badge/);
  assert.ok(!c.userLink(10).includes('id-badge'));
  c.__next=p=>p.includes('/reviews/summary')?null:{content:[{id:1,authorId:9,authorName:'F',authorIdentityVerified:true,rating:5,createdAt:'2026-01-01'}],totalPages:1,page:0};
  assert.match(await c.userReviewsSection(3,{totalReviews:1}),/id-badge/);
});

test('stage9: directory filter sends identityVerified=true and survives the URL hash', async()=>{
  const {c,calls}=scope();
  const hash=c.freelancerSearchToHash({identityVerified:true,sort:'rating',skillIds:[],page:0});
  assert.equal(c.freelancerSearchFromQuery(hash.split('?')[1]).identityVerified,true);
  run(c,"state.freelancerSearch={identityVerified:true,sort:'rating',skillIds:[],page:0}");
  c.__next=()=>({content:[],totalPages:0,totalElements:0,page:0});
  await c.freelancersPage();
  assert.equal(new URL('https://x'+calls[0].path).searchParams.get('identityVerified'),'true');
});

test('stage9: the verification page shows the form only when the server allows a submission', async()=>{
  const {c}=scope();
  run(c,"state.me={id:2,role:'FREELANCER'}");
  c.__next=p=>p==='/identity-verification/me'?statusResponse({}):{content:[]};
  const open=await c.identityPage();
  assert.match(open,/id="identityForm"/);
  for(const id of ['idLegalName','idBirth','idCountry','idType','idNumber','idFront','idBack','idSelfie','idConsent']) assert.ok(open.includes(`id="${id}"`),id);
  assert.match(open,/data-back="1"[^>]*>ID-карта/);

  c.__next=p=>p==='/identity-verification/me'?statusResponse({status:'REJECTED',canSubmit:false,submitBlockedReason:'COOLDOWN',nextSubmissionAt:'2026-11-10T10:00:00Z',
    currentApplication:{id:4,status:'REJECTED',documentType:'PASSPORT',rejectionReason:'SELFIE_MISMATCH',reviewComment:'<b>Лицо</b> не видно'}}):{content:[]};
  const cooldown=await c.identityPage();
  assert.ok(!cooldown.includes('id="identityForm"'));
  assert.match(cooldown,/Новую заявку можно отправить позже/);
  assert.match(cooldown,/Селфи не совпадает с документом/);
  assert.ok(!cooldown.includes('<b>Лицо</b>'),'review comment must be escaped');

  c.__next=p=>p==='/identity-verification/me'?statusResponse({status:'PENDING',canSubmit:false,submitBlockedReason:'PENDING_REVIEW',currentApplication:{id:8,status:'PENDING',documentType:'PASSPORT',documentNumberLast4:'4567'}}):{content:[]};
  const pending=await c.identityPage();
  assert.ok(!pending.includes('id="identityForm"'));
  assert.match(pending,/withdrawIdentityApplication\(8\)/);
  assert.match(pending,/···4567/);
});

test('stage9: withdraw posts to the own application endpoint', async()=>{
  const {c,calls}=scope();
  await c.withdrawIdentityApplication(8);
  assert.deepEqual([calls[0].path,calls[0].method],['/identity-verification/applications/8/withdraw','POST']);
});

test('stage9: identity notifications open the right page', ()=>{
  const {c}=scope();
  assert.equal(c.notificationTarget({type:'IDENTITY_VERIFIED',entityType:'IDENTITY',entityId:5}),'identity');
  assert.equal(c.notificationTarget({type:'IDENTITY_REJECTED',entityType:'IDENTITY',entityId:5}),'identity');
  assert.equal(c.notificationTarget({type:'IDENTITY_VERIFICATION_REQUESTED',entityType:'IDENTITY',entityId:5}),'admin-identity-5');
  assert.equal(c.notificationTitle({type:'IDENTITY_VERIFIED'}),'Ваша личность подтверждена');
});

test('stage9: menus and routes — users get their page, only admins get the review queue', ()=>{
  const {c}=scope();
  run(c,"state.accessToken='t'; state.me={id:2,role:'FREELANCER'}");
  assert.ok(c.sidebarItems().some(x=>x[0]==='identity'));
  assert.ok(!c.sidebarItems().some(x=>x[0]==='admin-identity'));
  run(c,"state.me={id:1,role:'ADMIN'}");
  assert.ok(c.sidebarItems().some(x=>x[0]==='admin-identity'));
  for(const p of ['admin-identity','admin-identity-12','admin-identity-user-3']) assert.ok(c.isAdminPage(p),p);
  assert.ok(c.isDashboardPage('identity'));
  assert.ok(!c.isAdminPage('identity'));
});

test('stage9: admin page refuses non-admins before any identity request', async()=>{
  const {c,calls}=scope();
  run(c,"state.accessToken='t'; state.me={id:2,role:'CLIENT'}; state.page='admin-identity-4'");
  assert.match(await c.adminPage(),/Доступ только для администратора/);
  assert.equal(calls.length,0);
});

test('stage9: admin review never loads documents until asked and blocks approving a reused document', async()=>{
  const {c,calls,fetches}=scope();
  run(c,"state.accessToken='t'; state.me={id:1,role:'ADMIN'}");
  const detail={id:4,status:'PENDING',legalName:'<script>x</script>',dateOfBirth:'1990-01-01',countryCode:'TJ',documentType:'PASSPORT',documentNumberLast4:'4567',
    submittedAt:'2026-11-01T10:00:00Z',otherAccountsWithDocument:1,documentVerifiesAnotherAccount:true,
    files:[{id:31,kind:'DOCUMENT_FRONT',contentType:'image/png',sizeBytes:1000,purged:false},{id:32,kind:'SELFIE',contentType:'image/png',sizeBytes:900,purged:true}],
    applicant:{id:2,name:'Ali',role:'FREELANCER',accountStatus:'ACTIVE',emailVerified:true},accountIdentityStatus:'PENDING',previousApplications:[],audit:[]};
  c.__next=()=>detail;
  const html=await c.adminIdentityDetailPage(4);
  assert.deepEqual(calls.map(x=>x.path),['/admin/identity-verifications/4']);
  assert.equal(fetches.length,0,'document bytes are fetched only on click');
  assert.match(html,/showIdentityDocument\(4,31,this\)/);
  assert.ok(!html.includes('showIdentityDocument(4,32'),'purged files cannot be opened');
  assert.match(html,/<button class="btn primary" disabled data-on-click="decideIdentity\(4,'approve'\)"/);
  assert.ok(!html.includes('<script>x</script>'),'legal name must be escaped');
  assert.match(html,/···4567/);
});

test('stage9: reject with reason OTHER needs a comment; decisions post to the admin endpoints', async()=>{
  const {c,calls}=scope();
  const values={idRejectReason:'OTHER',idRejectComment:'  ',idApproveNote:'ok'};
  c.document.querySelector=sel=>{ const id=sel.replace('#',''); return id in values?{value:values[id]}:null; };
  await c.decideIdentity(4,'reject');
  assert.equal(calls.length,0);
  assert.match(c.toasts[0],/нужен комментарий/);
  values.idRejectComment='Фото размыто';
  await c.decideIdentity(4,'reject');
  assert.deepEqual([calls[0].path,calls[0].method,calls[0].body.reason,calls[0].body.comment],['/admin/identity-verifications/4/reject','POST','OTHER','Фото размыто']);
  await c.decideIdentity(4,'approve');
  assert.deepEqual([calls[1].path,calls[1].body.comment],['/admin/identity-verifications/4/approve','ok']);
});

test('stage9: suspend and reinstate require a reason', async()=>{
  const {c,calls}=scope();
  const values={idAccountReason:''};
  c.document.querySelector=sel=>{ const id=sel.replace('#',''); return id in values?{value:values[id]}:null; };
  await c.identityAccountAction(2,'suspend');
  assert.equal(calls.length,0);
  values.idAccountReason='Жалоба #12';
  await c.identityAccountAction(2,'suspend');
  assert.deepEqual([calls[0].path,calls[0].body.reason],['/admin/identity-verifications/users/2/suspend','Жалоба #12']);
});

test('stage9: backend identity errors are shown in Russian', ()=>{
  const {c}=scope();
  assert.equal(c.errText(new Error('This document already verifies another account')),'Этот документ уже подтверждает другой аккаунт');
  assert.equal(c.errText(new Error('Please wait before submitting a new application')),'Новую заявку можно отправить позже');
  assert.equal(c.errText(new Error('Confirm your e-mail or phone before verification')),'Сначала подтвердите email или телефон');
});

test('stage9: every new Russian string has Tajik and English translations', ()=>{
  const {c}=scope();
  for(const ru of ['Верификация личности','Личность подтверждена','Отправить на проверку','Селфи с документом в руке','Показать документ',
    'Одобрить и выдать значок','Причина отказа','Только с подтверждённой личностью','Как мы храним данные','Журнал действий']){
    assert.notEqual(c.window.TAJ_I18N.translate(ru,'tg'),ru,'tg: '+ru);
    assert.notEqual(c.window.TAJ_I18N.translate(ru,'en'),ru,'en: '+ru);
  }
});
