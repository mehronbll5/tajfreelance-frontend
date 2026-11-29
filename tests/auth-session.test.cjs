// Auth/session contract tests for the API client (stage 1). Run: node --test tests/
const {test}=require('node:test');
const assert=require('node:assert/strict');
const fs=require('node:fs'), vm=require('node:vm'), path=require('node:path');

function b64(o){return Buffer.from(JSON.stringify(o)).toString('base64url');}
const jwt=sub=>`h.${b64({sub:String(sub)})}.s`;
function scope(store={}){
  const listeners={};
  const ls={getItem:k=>k in store?store[k]:null,setItem:(k,v)=>{store[k]=String(v);},removeItem:k=>{delete store[k];}};
  const c={window:{TAJ_API_BASE:'https://api.example.test/api/v1',addEventListener:(n,f)=>{listeners[n]=f;}},localStorage:ls,
    location:{hash:'',search:'',pathname:'/'},console,URL,URLSearchParams,FormData,atob,setTimeout:()=>0,clearTimeout(){},
    confirm:()=>true,navigator:{},document:{querySelector(){return null},body:{insertAdjacentHTML(){}}}};
  vm.createContext(c);
  for(const f of ['features.js','stage5.js','reports.js','identity.js','vip.js','app.js']) vm.runInContext(fs.readFileSync(path.join(__dirname,'../js',f),'utf8'),c);
  c.render=()=>{}; c.nav=p=>{c.__nav=p;}; c.toast=()=>{};
  vm.runInContext('render=globalThis.render;nav=globalThis.nav;toast=globalThis.toast;',c);
  return {c,store,listeners,run:x=>vm.runInContext(x,c)};
}
const res=(status,body)=>({ok:status>=200&&status<300,status,headers:{get:()=>null},json:async()=>body,text:async()=>body==null?'':JSON.stringify(body)});

test('parallel 401s trigger exactly one refresh and every request is retried with the new token',async()=>{
  const {c,run}=scope();run("state.accessToken='old';state.refreshToken='r1'");
  let refreshes=0;const seen=[];
  c.fetch=async(url,o)=>{
    if(url.endsWith('/auth/refresh')){refreshes++;await new Promise(r=>setImmediate(r));return res(200,{accessToken:'new',refreshToken:'r2'});}
    const auth=o.headers.Authorization;seen.push(auth);
    return auth==='Bearer new'?res(200,{ok:url}):res(401,{});
  };
  const out=await Promise.all([c.api('/a'),c.api('/b'),c.api('/c')]);
  assert.equal(refreshes,1);
  assert.equal(out.length,3);
  assert.equal(run('state.refreshToken'),'r2');
});

test('invalid refresh token clears the session and never loops',async()=>{
  const {c,store,run}=scope({tj_access_token:'old',tj_refresh_token:'r1'});run("state.accessToken='old';state.refreshToken='r1'");
  let calls=0;c.fetch=async url=>{calls++;return url.endsWith('/auth/refresh')?res(401,{}):res(401,{});};
  await assert.rejects(c.api('/users/me'));
  assert.equal(calls,2);
  assert.equal(run('state.accessToken'),'');
  assert.equal(store.tj_refresh_token,undefined);
});

test('a response that arrives after logout is discarded',async()=>{
  const {c,run}=scope();run("state.accessToken='a';state.refreshToken='r'");
  let release;c.fetch=async url=>url.endsWith('/auth/logout')?res(204):new Promise(r=>{release=()=>r(res(200,{id:1,name:'Prev user'}));});
  const pending=c.api('/users/me');
  await c.logout(); release();
  await assert.rejects(pending,e=>e.stale===true);
  assert.equal(run('state.me'),null);
});

test('refresh adopts a rotation already done by another tab instead of reusing the old token',async()=>{
  const {c,store,run}=scope();run("state.accessToken='a1';state.refreshToken='r1'");
  store.tj_refresh_token='r2';store.tj_access_token='a2';
  let refreshCalls=0;c.fetch=async()=>{refreshCalls++;return res(200,{});};
  assert.equal(await c.refreshAccessToken(),true);
  assert.equal(refreshCalls,0);
  assert.equal(run('state.accessToken'),'a2');
});

test('logout in another tab ends this tab session',()=>{
  const {c,store,listeners,run}=scope();run("state.accessToken='a';state.refreshToken='r';state.page='dashboard'");
  listeners.storage({key:'tj_refresh_token'});
  assert.equal(run('state.accessToken'),'');
});

test('another account signed in from another tab resets cached data of the previous user',()=>{
  const {c,store,listeners,run}=scope();
  run("state.accessToken='x';state.refreshToken='r';state.me={id:1,role:'CLIENT'};state.contracts=[{id:9}]");
  c.loadPrivateData=async()=>{};run('loadPrivateData=globalThis.loadPrivateData');
  store.tj_access_token=jwt(2);store.tj_refresh_token='r-other';
  listeners.storage({key:'tj_access_token'});
  assert.equal(run('state.contracts.length'),0);
  assert.equal(run('state.me'),null);
  assert.equal(run('state.refreshToken'),'r-other');
});

test('admin UI is not unlocked by a cached localStorage role before the server confirms it',()=>{
  const {run}=scope({tj_role:'admin'});run("state.accessToken='a';state.role='admin';state.me=null");
  assert.equal(run('isAdmin()'),false);
  run("state.me={role:'ADMIN'}");assert.equal(run('isAdmin()'),true);
  run("state.me={role:'CLIENT'};state.role='admin'");assert.equal(run('isAdmin()'),false);
});
