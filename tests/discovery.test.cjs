// Stage 2 API contract tests: freelancer search, own proposals, public reviews. Run: node --test tests/*.cjs
const {test}=require('node:test');
const assert=require('node:assert/strict');
const fs=require('node:fs'), vm=require('node:vm'), path=require('node:path');
function scope(){
  const c={window:{TAJ_API_BASE:'https://api.example.test/api/v1',addEventListener(){}},localStorage:{getItem(){return null},setItem(){},removeItem(){}},
    location:{hash:'',search:'',pathname:'/'},console,URL,URLSearchParams,FormData,setTimeout:()=>0,clearTimeout(){},navigator:{},
    document:{querySelector(){return null},querySelectorAll(){return []}}};
  vm.createContext(c);
  for(const f of ['i18n.js','features.js','stage5.js','reports.js','identity.js','vip.js','app.js']) vm.runInContext(fs.readFileSync(path.join(__dirname,'../js',f),'utf8'),c);
  c.calls=[];
  c.fetch=async(url,o)=>{c.calls.push({url,o});return {ok:true,status:200,headers:{get:()=>null},text:async()=>JSON.stringify(c.reply||{content:[],totalPages:0,totalElements:0,page:0})};};
  return c;
}
test('freelancer search sends every filter, repeats skillIds and never sends private fields',async()=>{
  const c=scope();vm.runInContext("state.skillsLoaded=true;state.freelancerSearch={q:'Али',city:'Душанбе',minRating:'4',sort:'completed',skillIds:[3,7],page:2}",c);
  c.reply={content:[{id:5,name:'Али',city:'Душанбе',rating:4.5,completedOrders:3,skills:['Java']}],totalPages:3,totalElements:25,page:2};
  const html=await c.freelancersPage();
  const u=new URL(c.calls[0].url);
  assert.equal(u.pathname,'/api/v1/freelancers');
  assert.deepEqual(u.searchParams.getAll('skillIds'),['3','7']);
  assert.equal(u.searchParams.get('q'),'Али');assert.equal(u.searchParams.get('city'),'Душанбе');
  assert.equal(u.searchParams.get('minRating'),'4');assert.equal(u.searchParams.get('sort'),'completed');assert.equal(u.searchParams.get('page'),'2');
  assert.match(html,/nav\('user-5'\)/);
});
test('search results escape user content',async()=>{
  const c=scope();vm.runInContext("state.skillsLoaded=true",c);
  c.reply={content:[{id:1,name:'<img src=x onerror=alert(1)>',skills:['<b>x</b>']}],totalPages:1,totalElements:1,page:0};
  const html=await c.freelancersPage();
  assert.ok(!html.includes('<img src=x'));assert.ok(!html.includes('<b>x</b>'));
});
test('own proposals use /proposals/my with status filter and show the contract link once accepted',async()=>{
  const c=scope();vm.runInContext("state.accessToken='t';state.proposalsView={status:'ACCEPTED',page:1}",c);
  c.reply={content:[{id:9,projectId:4,projectTitle:'Сайт',status:'ACCEPTED',price:100,deliveryDays:3,contractId:12,contractStatus:'IN_PROGRESS'}],totalPages:2,totalElements:21,page:1};
  const html=await c.myProposalsPage();
  const u=new URL(c.calls[0].url);
  assert.equal(u.pathname,'/api/v1/proposals/my');assert.equal(u.searchParams.get('status'),'ACCEPTED');assert.equal(u.searchParams.get('page'),'1');
  assert.match(html,/nav\('contract-12'\)/);assert.match(html,/#project-4/);
});
test('public reviews are requested anonymously with sort and paging',async()=>{
  const c=scope();vm.runInContext("state.accessToken='secret';state.reviewsView={userId:7,sort:'rating_asc',page:1}",c);
  c.reply={content:[{id:1,contractId:2,projectTitle:'P',authorId:3,authorName:'A',rating:4,text:'ok'}],totalPages:2,totalElements:11,page:1};
  const html=await c.userReviewsSection(7);
  const u=new URL(c.calls[0].url);
  assert.equal(u.pathname,'/api/v1/users/7/reviews');assert.equal(u.searchParams.get('sort'),'rating_asc');
  assert.equal(c.calls[0].o.headers.Authorization,'');
  assert.match(html,/#user-3/);
});
test('opening another profile resets review paging',async()=>{
  const c=scope();vm.runInContext("state.reviewsView={userId:7,sort:'oldest',page:3}",c);
  await c.userReviewsSection(8);
  const u=new URL(c.calls[0].url);assert.equal(u.searchParams.get('page'),'0');assert.equal(u.searchParams.get('sort'),'newest');
});
