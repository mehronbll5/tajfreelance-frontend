// Stage 9 phase 2 tests: VIP badge, VIP dashboard card, admin VIP actions, messenger navigation and profile panel.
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

  const {c}=scope();

test('vip: golden badge only for an active VIP confirmed by the backend', ()=>{
  const {c}=scope();
  assert.match(c.vipBadge({active:true,type:'FREELANCER'}),/class="vip-badge"/);
  assert.match(c.vipBadge(true),/VIP/);
  for(const v of [false,undefined,null,{active:false},{active:'true'},'true',1,{}]) assert.equal(c.vipBadge(v),'',JSON.stringify(v));
});
test('vip: VIP and identity verification never imply each other', ()=>{
  const {c}=scope();
  assert.equal(c.identityBadge({active:true}),'');
  assert.equal(c.vipBadge(true).includes('id-badge'),false);
  assert.equal(c.identityBadge(true).includes('vip-badge'),false);
});
test('vip: freelancer card highlights only active VIP', ()=>{
  const {c}=scope();
  assert.match(c.freelancerCard({id:1,name:'A',vip:{active:true}}),/vip-card-highlight/);
  const plain=c.freelancerCard({id:2,name:'B',vip:{active:false}});
  assert.equal(plain.includes('vip-card-highlight'),false); assert.equal(plain.includes('vip-badge'),false);
});
test('vip: project card highlights a VIP client and not an expired one', ()=>{
  const {c}=scope();
  assert.match(c.projectCard({id:1,title:'x',clientVip:{active:true}}),/vip-project/);
  assert.equal(c.projectCard({id:2,title:'y',clientVip:{active:false}}).includes('vip-project'),false);
});
test('vip: dashboard card shows active membership with remaining days, or the admin-granted note', async()=>{
  const {c}=scope();
  const until=new Date(Date.now()+10*86400000+3600000).toISOString();
  run(c,`state.me={id:5,role:'FREELANCER',vip:{active:true,type:'FREELANCER',grantedAt:'2026-01-01T00:00:00Z',expiresAt:'${until}'}}`);
  const active=await c.vipMembershipCard();
  assert.match(active,/vip-card-active/); assert.match(active,/>11 <span>дн\.<\/span>/);
  run(c,`state.me={id:5,role:'CLIENT',vip:{active:true,type:'CLIENT',grantedAt:'2026-01-01T00:00:00Z',expiresAt:null}}`);
  assert.match(await c.vipMembershipCard(),/Бессрочно/);
  run(c,`state.me={id:5,role:'CLIENT',vip:{active:false}}`);
  assert.match(await c.vipMembershipCard(),/выдаётся администраторами/);
  run(c,`state.me={id:5,role:'ADMIN',vip:{active:false}}`);
  assert.equal(await c.vipMembershipCard(),'');
});
test('vip admin: non-admin never calls admin VIP endpoints', async()=>{
  const {c,calls}=scope();
  run(c,`state.accessToken='t'; state.me={id:5,role:'CLIENT'}`);
  assert.match(await c.adminVipPage(),/только для администратора/);
  assert.equal(calls.length,0);
});
test('vip admin: list request carries filters, sort and expiry window', async()=>{
  const {c,calls}=scope();
  run(c,`state.accessToken='t'; state.me={id:1,role:'ADMIN'}; state.vipAdmin={q:'ali',type:'FREELANCER',status:'ACTIVE',expiring:'7',sort:'expiresAt',direction:'asc',page:2}`);
  c.__next=async p=>p.startsWith('/admin/vip/statistics')?{activeTotal:3,expiredTotal:1,revokedTotal:1}:{content:[{userId:9,userName:'Ali',type:'FREELANCER',effectiveStatus:'ACTIVE',grantedAt:'2026-01-01T00:00:00Z',expiresAt:null,grantedByName:'Admin'}],totalPages:3,page:2,totalElements:41};
  const html=await c.adminVipPage();
  const list=calls.find(x=>x.path.startsWith('/admin/vip/users')).path;
  for(const part of ['q=ali','type=FREELANCER','status=ACTIVE','expiringWithinDays=7','sort=expiresAt','direction=asc','page=2']) assert.ok(list.includes(part),part);
  assert.match(html,/>5<\/strong>/); // total = active + expired + revoked
  assert.match(html,/Отозвать/); assert.equal(html.includes('>Продлить<'),false); // permanent VIP cannot be renewed
});
test('vip admin: revoke requires a reason and posts to the revoke endpoint', async()=>{
  const {c,calls}=scope();
  const els={'#vipRevokeReason':{value:'  spam '}};
  c.document.querySelector=s=>els[s]||null; c.closeModal=()=>{};
  await c.submitVipRevoke({preventDefault(){},target:{querySelector(){return null}}},7);
  assert.equal(JSON.stringify(calls[0]),JSON.stringify({path:'/admin/vip/7/revoke',method:'POST',body:{reason:'spam'}}));
  els['#vipRevokeReason'].value='   ';
  await c.submitVipRevoke({preventDefault(){},target:{querySelector(){return null}}},7);
  assert.equal(calls.length,1);
});
test('chat: messenger renders inside the dashboard layout so global navigation stays', ()=>{
  const {c}=scope();
  assert.equal(c.isDashboardPage('chat'),true);
});
test('chat: participant is always the other side of the conversation', ()=>{
  const {c}=scope();
  const conv={id:3,clientId:10,clientName:'Client',freelancerId:20,freelancerName:'Free',clientVip:true,freelancerVip:false,clientIdentityVerified:false,freelancerIdentityVerified:true};
  run(c,`state.me={id:10,role:'CLIENT'}`); let m=c.chatPersonMeta(conv);
  assert.equal(m.id,20); assert.equal(m.role,'FREELANCER'); assert.equal(m.vip,false); assert.equal(m.verified,true);
  run(c,`state.me={id:20,role:'FREELANCER'}`); m=c.chatPersonMeta(conv);
  assert.equal(m.id,10); assert.equal(m.vip,true); assert.equal(m.verified,false);
});
test('chat: profile panel never opens the current user, even if asked to', async()=>{
  const {c,calls}=scope();
  run(c,`state.me={id:10,role:'CLIENT'}; state.conversations=[{id:3,clientId:10,freelancerId:20}]`);
  const panel={hidden:true,innerHTML:''}; c.window.TAJ_I18N.translateDom=()=>{};
  c.document.querySelector=s=>s==='#chatProfilePanel'?panel:s==='#chatPanelBackdrop'?{hidden:true}:null;
  c.getPublicUser=async id=>{calls.push({path:`/users/${id}`});return {id,role:'CLIENT',name:'X'};};
  await c.openChatProfile(10,3);
  assert.equal(calls[0].path,'/users/20');
  assert.match(panel.innerHTML,/Открыть полный профиль/);
});
test('chat: full profile link keeps a way back to the conversation', ()=>{
  const {c}=scope();
  run(c,`state.activeConversationId=3`);
  c.openFullProfileFromChat(20);
  assert.deepEqual([...c.navs],['user-20?from=chat&c=3']);
  c.location.hash='#user-20?from=chat&c=3'; run(c,`state.accessToken='t'`);
  assert.match(c.returnToChatButton(),/chat\?c=3/);
  c.location.hash='#user-20';
  assert.equal(c.returnToChatButton(),'');
});
test('chat: messages get date separators and consecutive messages are grouped', ()=>{
  const {c}=scope();
  run(c,`state.me={id:1}; state.chatLoadError=''; state.chatHasMore=false; state.messages=[
    {id:1,conversationId:3,senderId:2,body:'a',createdAt:'2026-01-01T10:00:00Z'},
    {id:2,conversationId:3,senderId:2,body:'b',createdAt:'2026-01-01T10:01:00Z'},
    {id:3,conversationId:3,senderId:1,body:'c',createdAt:'2026-01-02T10:00:00Z'}]`);
  const html=c.chatMessagesHtml();
  assert.equal((html.match(/msgr-day/g)||[]).length,2);
  assert.equal((html.match(/msgr-row theirs grouped/g)||[]).length,1);
  assert.match(html,/msgr-row mine/);
  assert.equal(html.includes('✓✓'),false); // no fake read receipts
});
test('chat: unread is computed from messages of the other side newer than the last seen one', ()=>{
  const {c}=scope();
  run(c,`state.me={id:1}; state.chatUnread={5:2}`);
  assert.equal(c.conversationUnread({id:5}),2);
  assert.equal(c.conversationUnread({id:6,lastMessageId:9,lastMessageSenderId:2}),-1);
  assert.equal(c.conversationUnread({id:7,lastMessageId:9,lastMessageSenderId:1}),0);
});
test('chat: Enter sends, Shift+Enter keeps a new line', ()=>{
  const {c}=scope(); let submitted=0, prevented=0;
  c.document.querySelector=s=>s==='#chatForm'?{requestSubmit(){submitted++;}}:null;
  c.chatComposerKey({key:'Enter',shiftKey:false,preventDefault(){prevented++;}});
  c.chatComposerKey({key:'Enter',shiftKey:true,preventDefault(){prevented++;}});
  assert.equal(submitted,1); assert.equal(prevented,1);
});
