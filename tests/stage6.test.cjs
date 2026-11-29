// Stage 6: localization preservation, navigation accessibility and real-data dashboard tests.
const {test}=require('node:test');
const assert=require('node:assert/strict');
const fs=require('node:fs'), vm=require('node:vm'), path=require('node:path');

const run=(c,code)=>vm.runInContext(code,c);

function scope(){
  const calls=[]; const stored={};
  const c={window:{TAJ_API_BASE:'https://api.example.test/api/v1',addEventListener(){},scrollX:0,scrollY:0,scrollTo(){}},
    localStorage:{getItem(k){return stored[k]??null},setItem(k,v){stored[k]=String(v)},removeItem(k){delete stored[k]}},
    location:{hash:'',search:'',pathname:'/'},console,URL,URLSearchParams,FormData,setTimeout:()=>0,clearTimeout(){},navigator:{},
    document:{querySelector(){return null},querySelectorAll(){return []},body:{insertAdjacentHTML(){}},documentElement:{},activeElement:null},confirm:()=>true};
  vm.createContext(c);
  for(const f of ['i18n.js','features.js','stage5.js','reports.js','identity.js','vip.js','app.js']) vm.runInContext(fs.readFileSync(path.join(__dirname,'../js',f),'utf8'),c);
  c.toasts=[]; c.toast=m=>c.toasts.push(m); c.render=async()=>{}; c.closeModal=()=>{}; c.navs=[]; c.nav=p=>c.navs.push(p);
  c.api=async(p,o={})=>{calls.push({path:p,method:o.method||'GET',body:o.body,headers:o.headers});return c.__next?c.__next(p,o):null;};
  return {c,calls,stored};
}

test('stage6: changing language preserves unsent form values, focus, current page and persistence',async()=>{
  const {c,stored}=scope();
  const control={id:'projectTitle',tagName:'INPUT',type:'text',value:'My draft title',checked:false,selectionStart:5,selectionEnd:9,getAttribute(){return null;},
    setSelectionRange(a,b){this.selectionStart=a;this.selectionEnd=b;},focus(){this.focused=true;}};
  const noIdControl={id:'',tagName:'INPUT',type:'text',name:'freelancerQuery',value:'UI designer',checked:false,selectionStart:null,selectionEnd:null,getAttribute(name){return name==='placeholder'?'Search freelancers':null;}};
  const root={querySelectorAll(){return [control,noIdControl];}};
  c.document.querySelector=(selector)=>selector==='#app'?root:null;
  c.document.getElementById=(id)=>id==='projectTitle'?control:null;
  c.document.activeElement=control;
  run(c,"state.page='project-new'");
  c.__control=control; c.__control2=noIdControl;
  run(c,"render=async()=>{globalThis.__control.value='';globalThis.__control2.value='';return true}");
  await c.setLanguage('en');
  assert.equal(control.value,'My draft title');
  assert.equal(control.selectionStart,5); assert.equal(control.selectionEnd,9);
  assert.equal(noIdControl.value,'UI designer','controls without IDs should also survive locale switching');
  assert.equal(control.focused,true);
  assert.equal(run(c,'state.page'),'project-new');
  assert.equal(run(c,'state.language'),'en'); assert.equal(stored.tj_language,'en');
});

test('stage6: primary navigation and skip link expose accessible names',()=>{
  const {c}=scope();
  const html=c.header()+c.mobileNav();
  assert.match(html,/class="skip-link" href="#main-content"/);
  assert.match(html,/aria-label="Основная навигация"/);
  assert.match(html,/aria-label="Мобильная навигация"/);
  assert.match(html,/aria-label="Поиск проектов"/);
  assert.match(html,/aria-label="Язык"/);
});

test('stage6: dashboard metrics use live client project proposal and contract data',async()=>{
  const {c,calls}=scope();
  run(c,`state.me={id:21,role:'CLIENT',name:'Client',vip:{active:false}}; state.myProjects=[{id:31,status:'CREATED',title:'Landing'},{id:32,status:'IN_PROGRESS',title:'Store'}]; state.contracts=[{id:1,status:'IN_PROGRESS',amount:100},{id:2,status:'COMPLETED',amount:70}]; state.conversations=[]; state.notifications=[]; state.unreadCount=3;`);
  c.__next=async path=>path==='/projects/31/proposals'?[{id:1},{id:2}]:[];
  const html=await c.userDashboardHome();
  assert.deepEqual(calls.map(x=>x.path),['/projects/31/proposals']);
  assert.match(html,/>1<\/strong>[\s\S]*Активные проекты/);
  assert.match(html,/>2<\/strong>[\s\S]*Отклики по 3 последним проектам/);
  assert.match(html,/>1<\/strong>[\s\S]*Активные контракты/);
  assert.match(html,/>3<\/strong>[\s\S]*Непрочитанные уведомления/);
});

test('stage6: freelancer dashboard uses backend project total and proposal page total',async()=>{
  const {c,calls}=scope();
  run(c,`state.me={id:22,role:'FREELANCER',name:'Freelancer',rating:4.8,reviewCount:5,skills:[],vip:{active:false}}; state.projects=[{id:41,status:'CREATED',title:'Backend project'}]; state.projectsTotal=12; state.contracts=[{id:3,status:'IN_PROGRESS',amount:200}]; state.conversations=[]; state.notifications=[]; state.unreadCount=0;`);
  c.__next=async path=>path==='/proposals/my?page=0&size=1'?{content:[{}],totalElements:7}:null;
  const html=await c.userDashboardHome();
  assert.deepEqual(calls.map(x=>x.path),['/proposals/my?page=0&size=1']);
  assert.match(html,/>12<\/strong>[\s\S]*Доступные проекты/);
  assert.match(html,/>7<\/strong>[\s\S]*Отправленные отклики/);
  assert.match(html,/>1<\/strong>[\s\S]*Активные контракты/);
  assert.match(html,/4\.80 \/ 5/);
});

test('stage6: Tajik and English dictionaries cover the Stage 6 dashboard and navigation vocabulary',()=>{
  const {c}=scope();
  for(const phrase of ['Перейти к содержимому','Мобильная навигация','Активные проекты','Доступные проекты','Отправленные отклики','Профиль и репутация','Отклики по 3 последним проектам']){
    assert.notEqual(c.window.TAJ_I18N.translate(phrase,'tg'),phrase,`missing Tajik: ${phrase}`);
    assert.notEqual(c.window.TAJ_I18N.translate(phrase,'en'),phrase,`missing English: ${phrase}`);
  }
});

test('stage6: header search carries its query to the project filter instead of dropping it',()=>{
  const {c}=scope();
  c.searchHeaderProjects(' React developer ');
  assert.equal(run(c,'state.pendingProjectFilter.q'),'React developer');
  assert.equal(run(c,'state.pendingProjectFilter.categoryId'),'');
  assert.deepEqual(c.navs,['projects']);
});

test('stage6: data tables receive a keyboard-focusable labelled scroll region',()=>{
  const {c}=scope();
  const attrs={};
  const region={hasAttribute(name){return Object.prototype.hasOwnProperty.call(attrs,name);},setAttribute(name,value){attrs[name]=String(value);}};
  c.enhanceTableRegions({querySelectorAll(){return [region];}});
  assert.equal(attrs.tabindex,'0');
  assert.equal(attrs.role,'region');
  assert.equal(attrs['aria-label'],'Таблица с горизонтальной прокруткой');
});
