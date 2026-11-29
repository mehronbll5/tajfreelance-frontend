const {test}=require('node:test');
const assert=require('node:assert/strict');
const fs=require('node:fs');
const vm=require('node:vm');
const path=require('node:path');
function scope(){
 const c={window:{TAJ_API_BASE:'https://api.example.test/api/v1',addEventListener(){},TAJ_I18N:{translateDom(){}}},localStorage:{getItem(){return null},setItem(){},removeItem(){}},location:{hash:'',search:'',pathname:'/'},console,URL,URLSearchParams,FormData,setTimeout(){},clearTimeout(){},document:{querySelector(){return null},querySelectorAll(){return []},getElementById(){return null}},Math,Date};
 vm.createContext(c);
 for(const f of ['features.js','stage5.js','reports.js','identity.js','vip.js','app.js']) vm.runInContext(fs.readFileSync(path.join(__dirname,'../js',f),'utf8'),c);
 return c;
}
test('chat: duplicate messages (WS echo + REST + resync) are stored once, in order',()=>{
 const c=scope(); vm.runInContext("state.activeConversationId=5; state.messages=[{id:2,conversationId:5,createdAt:'2026-01-01T10:02:00Z'}]",c);
 assert.equal(c.mergeMessages([{id:2,conversationId:5}]),false);
 assert.equal(c.mergeMessages([{id:1,conversationId:5,createdAt:'2026-01-01T10:01:00Z'},{id:3,conversationId:5,createdAt:'2026-01-01T10:03:00Z'},{id:3,conversationId:5}]),true);
 assert.equal(vm.runInContext('state.messages.map(m=>m.id).join()',c),'1,2,3');
});
test('chat: messages of another conversation are not mixed into the open one',()=>{
 const c=scope(); vm.runInContext("state.activeConversationId=5; state.messages=[]",c);
 assert.equal(c.mergeMessages([{id:9,conversationId:6}]),false);
});
test('ws reconnect back-off grows and is capped at ~30s',()=>{
 const c=scope();
 assert.ok(c.wsReconnectDelay(0)>=800 && c.wsReconnectDelay(0)<=1200);
 assert.ok(c.wsReconnectDelay(3)>=6400 && c.wsReconnectDelay(3)<=9600);
 assert.ok(c.wsReconnectDelay(20)<=36000);
});
test('realtime notification: inserted once and unread counter incremented once',()=>{
 const c=scope(); c.toast=()=>{}; c.render=()=>{};
 vm.runInContext("state.page='profile'; state.notifications=[]; state.unreadCount=2",c);
 const n={id:11,type:'NEW_CONTRACT',read:false,readAt:null,entityType:'CONTRACT',entityId:4,payload:'{"contractId":4}'};
 c.onRealtimeNotification(n); c.onRealtimeNotification({...n});
 assert.equal(vm.runInContext('state.notifications.length',c),1);
 assert.equal(vm.runInContext('state.unreadCount',c),3);
});
test('notification targets open the related entity',()=>{
 const c=scope();
 assert.equal(c.notificationTarget({entityType:'CONTRACT',entityId:4,payload:'{}'}),'contract-4');
 assert.equal(c.notificationTarget({entityType:'PROPOSAL',entityId:9,payload:'{"projectId":3}'}),'project-3');
 assert.equal(c.notificationTarget({entityType:'SUBMISSION',entityId:9,payload:'{"contractId":7}'}),'contract-7');
});
test('milestone buttons follow backend permissions',()=>{
 const c=scope(); const active={status:'IN_PROGRESS'};
 assert.deepEqual([...c.milestoneActions(active,{status:'PENDING'},false,true)],['start']);
 assert.deepEqual([...c.milestoneActions(active,{status:'PENDING'},true,false)],['delete']);
 assert.deepEqual([...c.milestoneActions(active,{status:'IN_PROGRESS'},true,false)],['complete']);
 assert.deepEqual([...c.milestoneActions(active,{status:'IN_PROGRESS'},false,true)],[]);
 assert.deepEqual([...c.milestoneActions({status:'COMPLETED'},{status:'PENDING'},true,false)],[]);
});
test('milestone input validation',()=>{
 const c=scope();
 assert.throws(()=>c.validateMilestoneInput('',10));
 assert.throws(()=>c.validateMilestoneInput('Design',0));
 assert.throws(()=>c.validateMilestoneInput('Design',5,'2000-01-01'));
 assert.equal(c.validateMilestoneInput(' Design ','12.345').amount,12.35);
});
