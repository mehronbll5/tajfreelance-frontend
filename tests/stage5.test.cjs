// Stage 5 frontend contract tests: freelancer directory, reviews & rating summary, public profile, own skills and
// portfolio, categories directory, admin category/skill management, localization. Run: node --test tests/*.cjs
const {test}=require('node:test');
const assert=require('node:assert/strict');
const fs=require('node:fs'), vm=require('node:vm'), path=require('node:path');

/* Loads the real scripts in index.html order and records every API call (path, method, body, headers). */
function scope(){
  const calls=[];
  const c={window:{TAJ_API_BASE:'https://api.example.test/api/v1',addEventListener(){}},localStorage:{getItem(){return null},setItem(){},removeItem(){}},
    location:{hash:'',search:'',pathname:'/'},console,URL,URLSearchParams,FormData,setTimeout:()=>0,clearTimeout(){},navigator:{},
    document:{querySelector(){return null},querySelectorAll(){return []},body:{insertAdjacentHTML(){}}},confirm:()=>true};
  vm.createContext(c);
  for(const f of ['i18n.js','features.js','stage5.js','reports.js','identity.js','vip.js','app.js']) vm.runInContext(fs.readFileSync(path.join(__dirname,'../js',f),'utf8'),c);
  c.toasts=[]; c.toast=m=>c.toasts.push(m); c.render=async()=>{}; c.closeModal=()=>{}; c.navs=[]; c.nav=p=>c.navs.push(p);
  c.api=async(p,o={})=>{ calls.push({path:p,method:o.method||'GET',body:o.body,headers:o.headers}); return c.__next?c.__next(p,o):null; };
  return {c,calls};
}
const run=(c,code)=>vm.runInContext(code,c);

test('stage5: directory sends category, rating range, verified and sort anonymously', async()=>{
  const {c,calls}=scope();
  run(c,"state.accessToken='secret'; state.freelancerSearch={q:'design',categoryId:4,minRating:'3',maxRating:'4.5',verified:true,sort:'reviews',skillIds:[2],page:1}");
  c.__next=()=>({content:[{id:9,name:'Ali',title:'UI designer',rating:4.2,reviewCount:3,completedOrders:5,contactVerified:true,skills:['Figma'],skillDetails:[{id:2,name:'Figma'}],categories:[{id:4,name:'Design'}]}],totalPages:2,totalElements:13,page:1});
  const html=await c.freelancersPage();
  const u=new URL('https://x'+calls[0].path);
  assert.equal(u.pathname,'/freelancers');
  assert.equal(u.searchParams.get('categoryId'),'4'); assert.equal(u.searchParams.get('minRating'),'3'); assert.equal(u.searchParams.get('maxRating'),'4.5');
  assert.equal(u.searchParams.get('verified'),'true'); assert.equal(u.searchParams.get('sort'),'reviews'); assert.deepEqual(u.searchParams.getAll('skillIds'),['2']);
  assert.equal(calls[0].headers.Authorization,'', 'public search must not send the access token');
  assert.match(html,/nav\('user-9'\)/); assert.match(html,/Контакты подтверждены/); assert.match(html,/UI designer/);
  assert.match(html,/Найдено<\/span>: 13/);
});

test('stage5: filters round-trip through the URL hash and invalid values are dropped', ()=>{
  const {c}=scope();
  const hash=c.freelancerSearchToHash({q:'Али',categoryId:3,skillIds:[5,7],minRating:'4',maxRating:'',verified:true,sort:'completed',page:2});
  assert.equal(hash.split('?')[0],'freelancers');
  const back=c.freelancerSearchFromQuery(hash.split('?')[1]);
  assert.equal(back.q,'Али'); assert.equal(back.categoryId,3); assert.deepEqual([...back.skillIds],[5,7]);
  assert.equal(back.minRating,'4'); assert.equal(back.verified,true); assert.equal(back.sort,'completed'); assert.equal(back.page,2);
  const bad=c.freelancerSearchFromQuery('skills=1,x,-3,1&minRating=9&sort=drop&page=-4&categoryId=abc');
  assert.deepEqual([...bad.skillIds],[1]); assert.equal(bad.minRating,''); assert.equal(bad.sort,'rating'); assert.equal(bad.page,0); assert.equal(bad.categoryId,'');
  assert.equal(c.freelancerSearchToHash({sort:'rating',skillIds:[],page:0}),'freelancers');
  assert.deepEqual([...c.splitHash('freelancers?q=a')],['freelancers','q=a']);
  assert.deepEqual([...c.splitHash('')],['home','']);
});

test('stage5: min rating above max is rejected before any request', ()=>{
  const {c}=scope();
  c.flGo({minRating:'4',maxRating:'3',skillIds:[],page:0});
  assert.equal(c.navs.length,0);
  assert.match(c.toasts[0],/Минимальный рейтинг/);
});

test('stage5: empty and error states are rendered', async()=>{
  const {c}=scope();
  run(c,"state.freelancerSearch={q:'zzz',sort:'rating',skillIds:[],page:0}");
  c.__next=()=>({content:[],totalPages:0,totalElements:0,page:0});
  assert.match(await c.freelancersPage(),/Никого не найдено[\s\S]*Сбросить фильтры/);
  c.__next=()=>{ const e=new Error('minRating must not be greater than maxRating'); e.status=400; throw e; };
  const html=await c.freelancersPage();
  assert.match(html,/role="alert"/); assert.match(html,/Минимальный рейтинг не может быть больше максимального/);
});

test('stage5: rating summary shows average and 5..1 distribution', ()=>{
  const {c}=scope();
  const html=c.ratingSummaryHtml({averageRating:3.75,totalReviews:4,distribution:[{stars:5,count:2},{stars:4,count:1},{stars:3,count:0},{stars:2,count:0},{stars:1,count:1}]});
  assert.match(html,/<strong>3\.75<\/strong>/);
  assert.match(html,/aria-valuenow="50" aria-label="5 ★: 2"/);
  assert.match(html,/aria-valuenow="25" aria-label="1 ★: 1"/);
  assert.match(c.ratingSummaryHtml(null),/<strong>—<\/strong>/);
});

test('stage5: reviews section loads list and summary anonymously and escapes review text', async()=>{
  const {c,calls}=scope();
  run(c,"state.accessToken='secret'");
  c.__next=p=>p.includes('/summary')?{averageRating:5,totalReviews:1,distribution:[{stars:5,count:1}]}
    :{content:[{id:1,authorId:3,authorName:'Bob',rating:5,text:'<script>x</script>',createdAt:'2026-01-02T00:00:00Z',projectTitle:'Site'}],totalPages:1,totalElements:1,page:0};
  const html=await c.userReviewsSection(7);
  assert.equal(calls[0].path.split('?')[0],'/users/7/reviews'); assert.equal(calls[1].path,'/users/7/reviews/summary');
  assert.ok(calls.every(x=>x.headers.Authorization===''));
  assert.match(html,/Отзывы \(1\)/); assert.match(html,/#user-3/);
  assert.ok(!html.includes('<script>x')); assert.match(html,/&lt;script&gt;/);
});

test('stage5: public freelancer profile renders portfolio, history and never trusts unsafe links', async()=>{
  const {c,calls}=scope();
  c.__next=p=>{
    if(p==='/users/5') return {id:5,role:'FREELANCER',name:'Ali',rating:4.5,completedOrders:2,reviewCount:2};
    if(p==='/freelancers/5') return {id:5,name:'Ali',title:'Java developer',rating:4.5,reviewCount:2,completedOrders:2,contactVerified:false,
      email:'private@x.tj',phone:'+992900000000',
      skills:[{id:1,name:'Java'}],categories:[{id:2,name:'Dev'}],
      portfolio:[{id:1,title:'Shop',projectUrl:'javascript:alert(1)',imageUrl:'http://insecure/img.png'},{id:2,title:'CRM',projectUrl:'https://crm.example.tj',imageUrl:'https://cdn.example.tj/a.png'}],
      workHistory:[{contractId:3,projectId:4,projectTitle:'Landing',completedAt:'2026-01-01T00:00:00Z',clientRating:5}],
      reviewSummary:{averageRating:4.5,totalReviews:2,distribution:[{stars:5,count:1},{stars:4,count:1}]}};
    return {content:[],totalPages:0,totalElements:0,page:0};
  };
  const html=await c.publicProfilePage(5);
  assert.equal(calls[1].path,'/freelancers/5'); assert.equal(calls[1].headers.Authorization,'');
  assert.ok(!calls.some(x=>x.path==='/users/5/reviews/summary'),'summary comes with the profile');
  assert.match(html,/Java developer/); assert.match(html,/Landing/); assert.match(html,/nav\('freelancers\?skills=1'\)/);
  assert.ok(!html.includes('javascript:alert')); assert.ok(!html.includes('http://insecure'));
  assert.match(html,/href="https:\/\/crm\.example\.tj" target="_blank" rel="noopener noreferrer nofollow ugc"/);
  assert.ok(!html.includes('private@x.tj') && !html.includes('+992900000000'),'contact data is never rendered');
  assert.ok(!html.includes('Контакты подтверждены'),'no badge without real verification');
});

test('stage5: own skills are added and removed through /users/me/skills; cancelling the confirmation sends nothing', async()=>{
  const {c,calls}=scope();
  run(c,"state.accessToken='t'; state.me={id:5,role:'FREELANCER'}");
  await c.addMySkill(12);
  assert.deepEqual({path:calls[0].path,method:calls[0].method,body:{...calls[0].body}},{path:'/users/me/skills',method:'POST',body:{skillId:12}});
  c.confirm=()=>false; calls.length=0;
  await c.removeMySkill(12); assert.equal(calls.length,0);
  c.confirm=()=>true;
  await c.removeMySkill(12); assert.equal(calls[0].path,'/users/me/skills/12'); assert.equal(calls[0].method,'DELETE');
  c.__next=()=>{ const e=new Error('Skill is already in your profile'); e.status=409; throw e; };
  await c.addMySkill(12); assert.equal(c.toasts.at(-1),'Этот навык уже есть в профиле');
});

test('stage5: skills section shows count/limit and hides the input at the limit', ()=>{
  const {c}=scope();
  const full=c.mySkillsSection({skills:[{id:1,name:'Java',active:true},{id:2,name:'Go',active:true}],count:2,max:2});
  assert.match(full,/2 \/ 2/); assert.ok(!full.includes('id="mySkillInput"')); assert.match(full,/Достигнут лимит навыков/);
  const open=c.mySkillsSection({skills:[],count:0,max:20});
  assert.match(open,/id="mySkillInput"[^>]*role="combobox"/);
});

test('stage5: portfolio input validation', ()=>{
  const {c}=scope();
  assert.equal(c.validatePortfolioInput({title:'Shop site'}),'');
  assert.match(c.validatePortfolioInput({title:'x'}),/Название/);
  assert.match(c.validatePortfolioInput({title:'Shop',projectUrl:'javascript:alert(1)'}),/http/);
  assert.match(c.validatePortfolioInput({title:'Shop',imageUrl:'http://a.tj/x.png'}),/https/);
  assert.equal(c.validatePortfolioInput({title:'Shop',projectUrl:'http://a.tj',imageUrl:'https://a.tj/x.png'}),'');
});

test('stage5: categories directory searches on the server and details use the slug', async()=>{
  const {c,calls}=scope();
  run(c,"state.categoryView={q:'дизайн',filter:'all'}");
  c.__next=()=>[{id:1,name:'Дизайн',slug:'dizayn',openProjectCount:3,translations:{en:{name:'Design'}},children:[{id:2,name:'Логотипы',slug:'logotipy'}]}];
  let html=await c.categoriesPage();
  assert.equal(calls[0].path,'/categories?q=%D0%B4%D0%B8%D0%B7%D0%B0%D0%B9%D0%BD'); assert.equal(calls[0].headers.Authorization,'');
  assert.match(html,/nav\('category-dizayn'\)/); assert.match(html,/nav\('category-logotipy'\)/);
  run(c,"state.language='en'"); html=await c.categoriesPage(); assert.match(html,/>Design</);
  calls.length=0;
  c.__next=p=>p.startsWith('/skills')?{content:[{id:8,name:'Figma'}]}:{id:1,name:'Дизайн',slug:'dizayn',path:[{id:1,name:'Дизайн',slug:'dizayn'}],children:[],openProjectCount:3,skillCount:1,freelancerCount:2};
  html=await c.categoryDetailsPage('dizayn');
  assert.equal(calls[0].path,'/categories/dizayn'); assert.equal(calls[1].path,'/skills?categoryId=1&page=0&size=100');
  assert.match(html,/nav\('freelancers\?categoryId=1'\)/); assert.match(html,/nav\('freelancers\?skills=8'\)/);
  calls.length=0; html=await c.categoryDetailsPage('../admin'); assert.equal(calls.length,0);
});

test('stage5: admin category pages are hidden from non-admins, and a cached role cannot unlock them', async()=>{
  const {c,calls}=scope();
  run(c,"state.accessToken='x'; state.role='admin'; state.me={id:3,role:'CLIENT'}; state.page='admin-categories'");
  assert.equal(c.isAdmin(),false);
  assert.match(await c.adminPage(),/Доступ только для администратора/);
  assert.equal(calls.length,0);
});

test('stage5: admin category save validates input and sends translations; delete is blocked while in use', async()=>{
  const {c,calls}=scope();
  run(c,"state.accessToken='x'; state.me={id:1,role:'ADMIN'}");
  const values={acName:'Веб-разработка',acSlug:'Bad Slug',acParent:'',acOrder:'0',acDesc:'',acTgName:'Барномасозӣ',acTgDesc:'',acEnName:'Web',acEnDesc:'Sites'};
  const err={textContent:''};
  c.document.querySelector=sel=>sel==='#acError'?err:(values[sel.slice(1)]!==undefined?{value:values[sel.slice(1)]}:null);
  await c.adminSaveCategory(null);
  assert.equal(calls.length,0); assert.match(err.textContent,/Slug/);
  values.acSlug='veb-razrabotka';
  await c.adminSaveCategory(null);
  const post=calls.find(x=>x.path==='/categories');
  assert.equal(post.method,'POST');
  assert.deepEqual(JSON.parse(JSON.stringify(post.body)),{name:'Веб-разработка',slug:'veb-razrabotka',parentId:null,sortOrder:0,description:null,
    translations:{tg:{name:'Барномасозӣ',description:null},en:{name:'Web',description:'Sites'}}});
  calls.length=0;
  run(c,"state.admin.categoryItems=[{id:4,name:'Used',deletable:false},{id:5,name:'Free',deletable:true}]");
  await c.adminDeleteCategory(4); assert.equal(calls.length,0); assert.match(c.toasts.at(-1),/Деактивируйте/);
  await c.adminDeleteCategory(5); assert.equal(calls[0].method,'DELETE'); assert.equal(calls[0].path,'/categories/5');
  calls.length=0; await c.adminCategoryStatus(5,'DISABLED');
  assert.equal(calls[0].path,'/categories/5/status'); assert.equal(calls[0].method,'PATCH'); assert.equal(calls[0].body.status,'DISABLED');
});

test('stage5: admin skill save sends description and category, or removeCategory when cleared', async()=>{
  const {c,calls}=scope();
  run(c,"state.accessToken='x'; state.me={id:1,role:'ADMIN'}; state.admin.skillItems=[{id:3,name:'Java',categoryId:2,active:true}]");
  const values={adminSkillName:'Java',adminSkillDesc:'JVM',adminSkillCat:''};
  c.document.querySelector=sel=>values[sel.slice(1)]!==undefined?{value:values[sel.slice(1)]}:null;
  c.loadSkillCatalog=async()=>{};
  await c.adminSaveSkill(3);
  assert.equal(calls[0].path,'/admin/skills/3'); assert.equal(calls[0].method,'PATCH');
  assert.deepEqual({...calls[0].body},{name:'Java',description:'JVM',removeCategory:true});
  values.adminSkillCat='7'; calls.length=0; await c.adminSaveSkill(null);
  assert.equal(calls[0].method,'POST'); assert.deepEqual({...calls[0].body},{name:'Java',description:'JVM',categoryId:7});
});

test('stage5: review eligibility is requested for completed contracts only', async()=>{
  const {c,calls}=scope();
  run(c,"state.accessToken='x'; state.contracts=[{id:1,status:'COMPLETED'},{id:2,status:'IN_PROGRESS'},{id:3,status:'COMPLETED'}]");
  c.__next=()=>[{contractId:1,status:'ALREADY_REVIEWED',canReview:false},{contractId:3,status:'CAN_REVIEW',canReview:true,targetUserId:9}];
  await c.loadReviewEligibility();
  assert.equal(calls[0].path,'/reviews/eligibility?contractIds=1,3');
  assert.equal(run(c,'state.reviewedContracts.has(1)'),true);
  assert.equal(run(c,"state.reviewEligibility[3]"),'CAN_REVIEW');
  calls.length=0; await c.loadReviewEligibility(); assert.equal(calls.length,0,'cached per session');
});

test('stage5: backend errors are shown in the user language', ()=>{
  const {c}=scope();
  assert.equal(c.errText({message:'You have already reviewed this contract'}),'Вы уже оставили отзыв по этой сделке');
  assert.equal(c.errText({message:'Category is in use (projects: 3)'}),'Категория используется проектами, подкатегориями или навыками. Деактивируйте её вместо удаления.');
  assert.equal(c.errText({message:'Forbidden',status:403}),'Недостаточно прав для этого действия');
  run(c,"state.language='en'");
  assert.equal(c.t(c.errText({message:'Skill is already in your profile'})),'This skill is already in your profile');
});

test('stage5: every new UI phrase has Tajik and English translations', ()=>{
  const {c}=scope();
  for(const s of ['Фрилансеры','Сбросить фильтры','Только с подтверждёнными контактами','Мои навыки','История работ','Всего отзывов',
    'Категории проектов','Новая категория','Переводы','Навыки категории','Смотреть проекты','Найти фрилансеров','Специализация',
    'Сначала с высоким рейтингом','Больше всего отзывов','Больше всего завершённых сделок','Сначала новые профили','Удалить навык из профиля?',
    'Отзыв появится в публичном профиле и не может быть изменён после отправки.','Не удалось загрузить данные','Никого не найдено']){
    assert.notEqual(c.window.TAJ_I18N.translate(s,'en'),s,s);
    assert.notEqual(c.window.TAJ_I18N.translate(s,'tg'),s,s);
  }
});

test('stage5: public portfolio cards never show edit controls', async()=>{
  const {c}=scope();
  c.__next=p=>p==='/users/5'?{id:5,role:'FREELANCER',name:'Ali'}:p==='/freelancers/5'?{id:5,name:'Ali',portfolio:[{id:1,title:'One'},{id:2,title:'Two'},{id:3,title:'Three'}]}:{content:[]};
  const html=await c.publicProfilePage(5);
  assert.ok(!html.includes('openPortfolioModal') && !html.includes('deletePortfolioItem'));
  assert.match(c.myPortfolioSection([{id:1,title:'One'}]),/openPortfolioModal\(1\)/);
});
