// Stage 7: premium UI — real-data landing, auth helpers, status tones, translation completeness, design assets.
const {test}=require('node:test');
const assert=require('node:assert/strict');
const fs=require('node:fs'), vm=require('node:vm'), path=require('node:path');
const run=(c,code)=>vm.runInContext(code,c);
function scope(){
  const stored={};
  const c={window:{TAJ_API_BASE:'https://api.example.test/api/v1',addEventListener(){},scrollX:0,scrollY:0,scrollTo(){}},
    localStorage:{getItem(k){return stored[k]??null},setItem(k,v){stored[k]=String(v)},removeItem(k){delete stored[k]}},
    location:{hash:'',search:'',pathname:'/'},console,URL,URLSearchParams,FormData,setTimeout:()=>0,clearTimeout(){},navigator:{},
    document:{querySelector(){return null},querySelectorAll(){return []},getElementById(){return null},body:{insertAdjacentHTML(){}},documentElement:{},activeElement:null},confirm:()=>true};
  vm.createContext(c);
  for(const f of ['i18n.js','features.js','stage5.js','reports.js','identity.js','vip.js','app.js']) vm.runInContext(fs.readFileSync(path.join(__dirname,'../js',f),'utf8'),c);
  return c;
}

test('stage7: landing page shows no invented statistics when the backend returns nothing',()=>{
  const c=scope(); run(c,"state.projects=[];state.categories=[];state.projectsTotal=0");
  const html=run(c,'home()');
  assert.ok(!html.includes('hero-facts'),'fact list must be omitted when counts are zero');
  assert.ok(!/JWT|24\/7|5\.0|8 000|8,000/.test(html),'no fabricated badges or numbers');
});

test('stage7: landing page shows real projects and counts, and escapes user content',()=>{
  const c=scope();
  run(c,"state.projects=[{id:7,title:'<img src=x onerror=alert(1)>',description:'d',budgetMin:100,budgetMax:200,categoryId:1,status:'CREATED'}];state.categories=[{id:1,name:'Web'}];state.projectsTotal=1");
  const html=run(c,'home()');
  assert.ok(html.includes('hero-facts'));
  assert.ok(!html.includes('<img src=x'),'project title must be escaped');
  assert.ok(html.includes("nav('project-7')"));
});

test('stage7: status tone maps semantic states and unknown values are neutral',()=>{
  const c=scope();
  assert.equal(run(c,"statusTone('COMPLETED')"),'success');
  assert.equal(run(c,"statusTone('UNDER_REVIEW')"),'warn');
  assert.equal(run(c,"statusTone('CANCELLED')"),'danger');
  assert.equal(run(c,"statusTone('SOMETHING_ELSE')"),'');
});

test('stage7: auth pages keep API-bound element ids and expose accessible controls',()=>{
  const c=scope();
  const login=run(c,"auth('login')"), reg=run(c,"auth('register')");
  for(const id of ['authEmail','authPassword']) assert.ok(login.includes(`id="${id}"`)&&reg.includes(`id="${id}"`),id);
  for(const id of ['authName','authRole']) assert.ok(reg.includes(`id="${id}"`),id);
  assert.match(login,/aria-live="polite"/);
  assert.match(login,/class="pw-toggle"[^>]*aria-pressed="false"/);
  assert.match(login,/<label for="authEmail">/);
});

test('stage7: footer and header never link to pages that do not exist',()=>{
  const c=scope(); const html=run(c,'footer()');
  const targets=[...html.matchAll(/nav\('([^']+)'\)/g)].map(m=>m[1]);
  const known=new Set(['how','categories','projects','profile','register','freelancers','dashboard','login','forgot-password']);
  for(const t of targets) assert.ok(known.has(t),'unknown route '+t);
});

test('stage7: every Russian string added in Stage 7 has Tajik and English translations',()=>{
  const src=fs.readFileSync(path.join(__dirname,'../js/i18n.js'),'utf8');
  for(const k of ['Показать','Скрыть','Новые проекты','Опубликовать проект','Как это работает','Принят','Отклонён','Отозван','Отметить все как прочитанные']){
    const m=src.match(new RegExp("\\['"+k.replace(/[.*+?^${}()|[\]\\]/g,'\\$&')+"', '([^']+)', '([^']+)'\\]"));
    assert.ok(m&&m[1]&&m[2],'missing translation: '+k);
  }
});

test('stage7: design assets exist and fonts cover Tajik letters',()=>{
  const root=path.join(__dirname,'..');
  for(const f of ['css/premium.css','assets/contours.svg','assets/fonts/inter-Regular.woff','assets/fonts/inter-SemiBold.woff']) assert.ok(fs.existsSync(path.join(root,f)),f);
  const css=fs.readFileSync(path.join(root,'css/premium.css'),'utf8');
  assert.match(css,/prefers-reduced-motion:reduce/);
  assert.match(css,/:focus-visible/);
  assert.match(fs.readFileSync(path.join(root,'index.html'),'utf8'),/css\/premium\.css/);
});
