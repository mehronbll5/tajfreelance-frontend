const {test}=require('node:test');
const assert=require('node:assert/strict');
const fs=require('node:fs');
const vm=require('node:vm');
const path=require('node:path');
function scope(){
 const c={window:{TAJ_API_BASE:'https://api.example.test/api/v1',addEventListener(){}},localStorage:{getItem(){return null}},location:{hash:'',search:'',pathname:'/'},console,URL,URLSearchParams,FormData,setTimeout(){},clearTimeout(){},document:{querySelector(){return null}}};
 vm.createContext(c);
 for(const f of ['features.js','stage5.js','reports.js','identity.js','vip.js','app.js']) vm.runInContext(fs.readFileSync(path.join(__dirname,'../js',f),'utf8'),c);
 return c;
}
const json=x=>JSON.parse(JSON.stringify(x));
test('partial update sends only bio and no system fields',()=>{const c=scope();assert.deepEqual(json(c.profilePatch({name:'Али',bio:'old',city:'Душанбе',skillIds:[1],rating:5},{name:'Али',bio:'new',city:'Душанбе'},[1])),{bio:'new'});});
test('empty city and bio explicitly clear fields',()=>{const c=scope();assert.deepEqual(json(c.profilePatch({city:'Душанбе',bio:'old',name:'Али'},{city:'',bio:'',name:'Али'})),{city:'',bio:''});});
test('empty skills remove existing skills',()=>assert.deepEqual(json(scope().profilePatch({name:'Али',skillIds:[1]},{name:'Али'},[])),{skillIds:[]}));
test('same unordered skills do not overwrite concurrent edits',()=>assert.deepEqual(json(scope().profilePatch({skillIds:[1,2]},{},[2,1])),{}));
test('name rejects blank, digit-only and markup; accepts Tajik name',()=>{const c=scope();for(const name of ['', '1','123','<Ali>'])assert.throws(()=>c.validateProfilePatch({name}));c.validateProfilePatch({name:'Меҳроб Мирзойоров'});});
test('profile field length limits are enforced',()=>{const c=scope();assert.throws(()=>c.validateProfilePatch({name:'a'.repeat(151)}));assert.throws(()=>c.validateProfilePatch({city:'a'.repeat(101)}));assert.throws(()=>c.validateProfilePatch({bio:'a'.repeat(2001)}));});
test('at most 20 skills',()=>{const c=scope();c.validateProfilePatch({skillIds:Array.from({length:20},(_,i)=>i+1)});assert.throws(()=>c.validateProfilePatch({skillIds:Array.from({length:21},(_,i)=>i+1)}));});
test('public avatar retains version and rejects protocol-relative injection',()=>{const c=scope();assert.equal(c.resolveMediaUrl('/api/v1/users/1/avatar?v=abc'),'https://api.example.test/api/v1/users/1/avatar?v=abc');assert.equal(c.resolveMediaUrl('//evil.test'),'');assert.equal(c.resolveMediaUrl('javascript:alert(1)'),'');});
test('concurrent refreshes share one token rotation',async()=>{const c=scope();let calls=0;c.fetch=async()=>{calls++;return {ok:true,status:200,json:async()=>({accessToken:'test-new',refreshToken:'test-rotation'})}};vm.runInContext("state.refreshToken='test-initial'",c);await Promise.all([c.refreshAccessToken(),c.refreshAccessToken(),c.refreshAccessToken()]);assert.equal(calls,1);});
test('admin details are recognized as protected admin pages',()=>{const c=scope();assert.equal(c.isAdminPage('admin-user-42'),true);assert.equal(c.isAdminPage('admin-skills'),true);assert.equal(c.isAdminPage('user-42'),false);});
