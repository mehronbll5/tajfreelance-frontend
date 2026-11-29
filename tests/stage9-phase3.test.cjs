// Stage 9.3 tests: config/API base, server-side project search, CSP-safe event delegation.
// Run: node --test tests/*.test.cjs
const {test}=require('node:test');
const assert=require('node:assert/strict');
const fs=require('node:fs'), vm=require('node:vm'), path=require('node:path');

function scope({apiBase='https://api.example.test/api/v1',host='app.example.test',protocol='https:'}={}){
  const calls=[];
  const c={window:{TAJ_API_BASE:apiBase,addEventListener(){}},localStorage:{getItem(){return null},setItem(){},removeItem(){}},
    location:{hash:'',search:'',pathname:'/',hostname:host,protocol},console,URL,URLSearchParams,FormData,setTimeout:()=>0,clearTimeout(){},navigator:{},
    document:{querySelector(){return null},querySelectorAll(){return []},body:{insertAdjacentHTML(){}}},history:{replaceState(){}},confirm:()=>true,fetch:async()=>({ok:true,status:200})};
  c.window.window=c.window; vm.createContext(c);
  for(const f of ['events.js','i18n.js','features.js','stage5.js','reports.js','identity.js','vip.js','app.js']) vm.runInContext(fs.readFileSync(path.join(__dirname,'../js',f),'utf8'),c);
  c.api=async(p)=>{ calls.push(p); return c.__next?c.__next(p):{content:[],totalPages:0,totalElements:0,page:0}; };
  return {c,calls};
}
const run=(c,code)=>vm.runInContext(code,c);

test('config: features.js and app.js share one API base (no separate API_ORIGIN)', ()=>{
  const {c}=scope({apiBase:'https://api.tj/api/v1'});
  assert.equal(run(c,'API_BASE'),'https://api.tj/api/v1');
  assert.equal(run(c,"resolveMediaUrl('/api/v1/files/1')"),'https://api.tj/api/v1/files/1');
  assert.equal(run(c,"apiOrigin()"),'https://api.tj');
  assert.equal(/API_ORIGIN/.test(fs.readFileSync(path.join(__dirname,'../js/features.js'),'utf8')),false);
  assert.match(fs.readFileSync(path.join(__dirname,'../index.html'),'utf8'),/<script src="config.js"><\/script><script src="js\/events.js"><\/script><script src="js\/i18n.js">/);
});
test('config: localhost API opened from a public host is reported as a configuration error', ()=>{
  assert.match(run(scope({apiBase:'http://localhost:8080/api/v1',host:'tajfreelance.tj'}).c,'apiConfigProblem()'),/localhost/);
  assert.equal(run(scope({apiBase:'http://localhost:8080/api/v1',host:'localhost',protocol:'http:'}).c,'apiConfigProblem()'),'');
  assert.equal(run(scope({apiBase:'https://api.tj/api/v1',host:'tajfreelance.tj'}).c,'apiConfigProblem()'),'');
  assert.match(run(scope({apiBase:'http://api.tj/api/v1',host:'tajfreelance.tj',protocol:'https:'}).c,'apiConfigProblem()'),/HTTPS/);
});
test('projects: search request uses server parameters and page size 20', ()=>{
  const {c}=scope();
  assert.equal(run(c,"projectSearchPath({q:'logo design',categoryId:'3',budgetMin:'100',budgetMax:'5000',sort:'budget_desc'},2)"),
    '/projects?q=logo+design&categoryId=3&budgetMin=100&budgetMax=5000&sort=budget_desc&page=2&size=20');
  assert.equal(run(c,"projectSearchPath(defaultProjectFilters(),0)"),'/projects?sort=newest&page=0&size=20');
});
test('projects: filters survive in the hash and invalid values are dropped', ()=>{
  const {c}=scope();
  const f=run(c,"projectFiltersFromQuery('q=web&categoryId=4&budgetMin=-5&budgetMax=900&sort=hack')");
  assert.deepEqual({...f},{q:'web',categoryId:'4',budgetMin:'',budgetMax:'900',sort:'newest'});
  assert.equal(run(c,"projectFiltersToQuery({q:'web',categoryId:'4',budgetMin:'',budgetMax:'900',sort:'deadline'})"),'q=web&categoryId=4&budgetMax=900&sort=deadline');
  run(c,"applyHashQuery('projects','q=x&sort=budget_asc')");
  assert.equal(run(c,'state.projectFeed.filters.sort'),'budget_asc');
});
test('projects: "show more" appends the next page from the server', async ()=>{
  const {c,calls}=scope();
  c.__next=p=>({content:[{id:p.includes('page=0')?1:2}],totalPages:2,totalElements:2,page:p.includes('page=0')?0:1});
  await run(c,'loadProjectFeed(false)'); await run(c,'loadProjectFeed(true)');
  assert.deepEqual(calls,['/projects?sort=newest&page=0&size=20','/projects?sort=newest&page=1&size=20']);
  assert.deepEqual(run(c,'state.projectFeed.items.map(p=>p.id)'),[1,2]);
});
test('projects: a failed request shows the error state instead of an empty list', async ()=>{
  const {c}=scope();
  c.api=async()=>{ throw Object.assign(new Error('boom'),{status:500}); };
  await run(c,'loadProjectFeed(false)');
  assert.ok(run(c,'state.projectFeed.error'));
  assert.equal(run(c,'state.projectFeed.loading'),false);
});
test('events: templates contain no inline on*= handlers', ()=>{
  for(const f of fs.readdirSync(path.join(__dirname,'../js'))){
    const src=fs.readFileSync(path.join(__dirname,'../js',f),'utf8');
    assert.equal(/\son(click|submit|input|change|keydown|keyup|blur|focus|scroll|load|error|mousedown)="/.test(src),false,f);
  }
});
test('events: data-on actions run without eval and cannot reach constructors', ()=>{
  const {c}=scope(); const log=[];
  c.window.nav=p=>log.push(p); c.window.TAJ_SCOPE={state:{admin:{}}};
  const ev={key:'Enter',preventDefault(){log.push('pd')}};
  c.window.TAJ_EVENTS.runAction("if(event.key==='Enter')nav('projects')",{},ev);
  c.window.TAJ_EVENTS.runAction("state.admin.catFilter={q:'',status:''};nav('admin-categories')",{},ev);
  assert.deepEqual(log,['projects','admin-categories']);
  assert.deepEqual({...c.window.TAJ_SCOPE.state.admin.catFilter},{q:'',status:''});
  assert.throws(()=>c.window.TAJ_EVENTS.runAction("nav.constructor('return 1')()",{},ev));
});
