/* TajFreelance Stage 5 — reviews & rating summary, category directory, own skills & portfolio, freelancer
   directory with URL-synced filters, public freelancer profiles, admin category and skill management.
   Loaded after features.js and before reports.js/app.js; uses helpers from those files at call time.
   Security: every permission is enforced by the backend, which reads account roles from its user_roles table on
   each request. isAdmin()/roleOf() below only decide which controls to show; nothing here trusts a cached role. */

/* ---------- shared helpers ---------- */
const FREELANCER_SORTS=[['rating','Сначала с высоким рейтингом'],['reviews','Больше всего отзывов'],['completed','Больше всего завершённых сделок'],['newest','Сначала новые профили']];
const REVIEW_SORTS=[['newest','Сначала новые'],['oldest','Сначала старые'],['rating_desc','Сначала высокие оценки'],['rating_asc','Сначала низкие оценки']];
const CATEGORY_ICONS=['💻','📱','🎨','✍️','📈','🎬','🧩','📊','🛠️','🎧'];
const ANON={headers:{Authorization:''}};
const SLUG_RE=/^[a-z0-9]+(?:-[a-z0-9]+)*$/;

function catText(c){
  const tr=c&&c.translations&&c.translations[state.language];
  return {name:(tr&&tr.name)||c?.name||'', description:(tr&&tr.description)||c?.description||''};
}
function catName(c){ return catText(c).name; }
function findCategory(id){ return flattenCategories(state.categories).find(c=>Number(c.id)===Number(id))||null; }
function categorySubtreeIds(id){
  const root=findCategory(id), out=new Set();
  if(root) flattenCategories([root]).forEach(c=>out.add(Number(c.id)));
  return out;
}
function categoryOptions(selected, exclude=new Set(), allLabel='Все категории', list=state.categories){
  const out=[];
  const walk=(items,d)=>(items||[]).forEach(c=>{
    if(exclude.has(Number(c.id))) return;
    out.push(`<option value="${Number(c.id)}" ${Number(selected)===Number(c.id)?'selected':''}>${'— '.repeat(d)}${escapeHtml(catName(c))}</option>`);
    walk(c.children,d+1);
  });
  walk(list,0);
  return `<option value="">${allLabel}</option>${out.join('')}`;
}

/** Backend validation/business messages are English; show the user a translated Russian phrase (then t()). */
const API_ERROR_TEXT=[
  [/already reviewed/i,'Вы уже оставили отзыв по этой сделке'],
  [/only be left on completed/i,'Отзыв можно оставить только после завершения сделки'],
  [/only a participant/i,'Отзыв может оставить только участник сделки'],
  [/cannot review yourself/i,'Нельзя оставить отзыв самому себе'],
  [/already in your profile/i,'Этот навык уже есть в профиле'],
  [/^no more than/i,'Достигнут лимит навыков в профиле'],
  [/unknown or inactive skill/i,'Этот навык недоступен'],
  [/only freelancers manage profile skills/i,'Навыки в профиле доступны только фрилансерам'],
  [/only freelancers have a portfolio/i,'Портфолио доступно только фрилансерам'],
  [/skill already exists/i,'Такой навык уже существует'],
  [/category identifier already exists/i,'Этот адрес (slug) уже занят'],
  [/category name (or identifier )?already exists/i,'Категория с таким названием уже существует'],
  [/category is in use/i,'Категория используется проектами, подкатегориями или навыками. Деактивируйте её вместо удаления.'],
  [/activate the parent category first/i,'Сначала активируйте родительскую категорию'],
  [/moved under itself/i,'Нельзя переместить категорию внутрь неё самой или её подкатегории'],
  [/nested at most/i,'Превышена допустимая глубина вложенности категорий'],
  [/changed by another administrator/i,'Категорию изменил другой администратор. Обновите страницу и повторите.'],
  [/category is not active/i,'Категория неактивна'],
  [/category not found/i,'Категория не найдена'],
  [/freelancer not found/i,'Фрилансер не найден'],
  [/minRating must not be greater/i,'Минимальный рейтинг не может быть больше максимального'],
  [/must contain letters/i,'Текст должен содержать буквы'],
  [/forbidden characters/i,'Текст содержит недопустимые символы'],
  [/must be an? (valid )?https/i,'Ссылка на изображение должна начинаться с https://'],
  [/public host|credentials|link must|url must/i,'Ссылка недопустима: используйте публичный адрес http(s)://'],
];
function errText(e){
  const m=String(e?.message||'');
  for(const [re,ru] of API_ERROR_TEXT) if(re.test(m)) return ru;
  if(e?.status===403) return 'Недостаточно прав для этого действия';
  return m||'Произошла ошибка. Попробуйте ещё раз.';
}
function skeletonCards(n=6){
  return `<div class="freelancer-grid" aria-busy="true" aria-label="Загрузка">${Array.from({length:n},()=>`<div class="card skeleton-card"><div class="skeleton skeleton-avatar"></div><div class="skeleton skeleton-line"></div><div class="skeleton skeleton-line short"></div><div class="skeleton skeleton-line"></div></div>`).join('')}</div>`;
}
function skeletonPage(){ return `<div class="skeleton-page" aria-busy="true" aria-label="Загрузка"><div class="skeleton skeleton-title"></div>${skeletonCards(3)}</div>`; }
function errorState(message, retry='render()'){
  return `<div class="error-state card" role="alert"><b>Не удалось загрузить данные</b><p class="muted">${escapeHtml(t(message))}</p><button class="btn" data-on-click="${retry}">Повторить</button></div>`;
}
function fmtDay(v){ return v?new Date(v).toLocaleDateString(locale()):'—'; }
function fmtRating(r){ const v=Number(r); return Number.isFinite(v)&&v>0?v.toFixed(2):'—'; }
function starsLabel(r){ const v=Math.max(0,Math.min(5,Number(r)||0)); return `<span class="stars" role="img" aria-label="${v.toFixed(1)} / 5">${ratingStars(v)}</span>`; }
function verifiedBadge(){ return `<span class="tag success badge-verified" title="Email или телефон подтверждён">✓ Контакты подтверждены</span>`; }
function ratingSummaryHtml(s){
  const total=Number(s?.totalReviews||0), avg=Number(s?.averageRating||0);
  const rows=[5,4,3,2,1].map(n=>{
    const b=(s?.distribution||[]).find(x=>Number(x.stars)===n), count=Number(b?.count||0);
    const pct=total?Math.round(count*100/total):0;
    return `<div class="rating-bar-row"><span class="rating-bar-label">${n} ★</span><div class="rating-bar" role="progressbar" aria-valuemin="0" aria-valuemax="100" aria-valuenow="${pct}" aria-label="${n} ★: ${count}"><i style="width:${pct}%"></i></div><span class="muted rating-bar-count">${count}</span></div>`;
  }).join('');
  return `<div class="rating-summary"><div class="rating-score"><strong>${total?avg.toFixed(2):'—'}</strong>${starsLabel(avg)}<div class="muted"><span>Всего отзывов</span>: ${total}</div></div><div class="rating-bars">${rows}</div></div>`;
}
function rememberSkillNames(list){ state.skillNameCache=state.skillNameCache||{}; (list||[]).forEach(s=>{ if(s&&s.id) state.skillNameCache[Number(s.id)]=s.name; }); }
function skillName(id){
  const n=Number(id);
  return state.skillNameCache?.[n] || (state.skills||[]).find(s=>Number(s.id)===n)?.name || `#${n}`;
}

/* ---------- skill suggestions (shared by the directory filter and the own-profile editor) ---------- */
let suggestSeq=0, suggestTimer=null;
function skillSuggest(inputId, listId, q, pickFn, excludeIds=[]){
  clearTimeout(suggestTimer);
  const list=document.querySelector('#'+listId), input=document.querySelector('#'+inputId);
  const term=String(q||'').trim();
  if(!list) return;
  if(!term){ list.innerHTML=''; input?.setAttribute('aria-expanded','false'); return; }
  const seq=++suggestSeq;
  suggestTimer=setTimeout(async()=>{
    let items=[];
    try{ items=await api(`/skills/suggest?q=${encodeURIComponent(term.slice(0,50))}&limit=8`,ANON,false)||[]; }
    catch(e){ if(seq===suggestSeq) list.innerHTML=`<div class="suggest-empty">${escapeHtml(t(errText(e)))}</div>`; return; }
    if(seq!==suggestSeq) return;
    rememberSkillNames(items);
    const exclude=new Set(excludeIds.map(Number));
    items=items.filter(s=>!exclude.has(Number(s.id)));
    list.innerHTML=items.length?items.map((s,i)=>`<button type="button" role="option" class="suggest-item" id="${listId}-${i}" data-id="${Number(s.id)}" data-on-click="${pickFn}(${Number(s.id)})"><span data-user-content>${escapeHtml(s.name)}</span></button>`).join('')
      :`<div class="suggest-empty">${escapeHtml(t('Навык не найден в каталоге'))}</div>`;
    input?.setAttribute('aria-expanded',items.length?'true':'false');
  },200);
}
function skillSuggestKey(e, listId){
  if(e.key==='Escape'){ const l=document.querySelector('#'+listId); if(l) l.innerHTML=''; return; }
  if(e.key==='Enter'){ e.preventDefault(); document.querySelector(`#${listId} .suggest-item`)?.click(); }
  if(e.key==='ArrowDown'){ e.preventDefault(); document.querySelector(`#${listId} .suggest-item`)?.focus(); }
}

/* ---------- freelancer directory: GET /freelancers (filters live in the URL hash) ---------- */
function freelancerSearchToHash(f){
  const p=new URLSearchParams();
  if(f.q) p.set('q',f.q); if(f.city) p.set('city',f.city); if(f.categoryId) p.set('categoryId',f.categoryId);
  if((f.skillIds||[]).length) p.set('skills',f.skillIds.join(','));
  if(f.minRating) p.set('minRating',f.minRating); if(f.maxRating) p.set('maxRating',f.maxRating);
  if(f.verified) p.set('verified','true');
  if(f.identityVerified) p.set('identityVerified','true');
  if(f.sort && f.sort!=='rating') p.set('sort',f.sort);
  if(Number(f.page)>0) p.set('page',String(Number(f.page)));
  const s=p.toString(); return 'freelancers'+(s?'?'+s:'');
}
function freelancerSearchFromQuery(query){
  const p=new URLSearchParams(query||'');
  const id=v=>{ const n=Number(v); return Number.isInteger(n)&&n>0?n:''; };
  const rating=v=>{ if(v===null||v==='') return ''; const n=Number(v); return Number.isFinite(n)&&n>=0&&n<=5?String(n):''; };
  const sort=p.get('sort');
  return {q:(p.get('q')||'').slice(0,100), city:(p.get('city')||'').slice(0,100), categoryId:id(p.get('categoryId')),
    skillIds:[...new Set((p.get('skills')||'').split(',').map(Number).filter(n=>Number.isInteger(n)&&n>0))].slice(0,20),
    minRating:rating(p.get('minRating')), maxRating:rating(p.get('maxRating')), verified:p.get('verified')==='true', identityVerified:p.get('identityVerified')==='true',
    sort:FREELANCER_SORTS.some(([k])=>k===sort)?sort:'rating', page:Math.max(0,Math.floor(Number(p.get('page'))||0))};
}
/** Called by app.js for every navigation: pages whose state lives in the hash query read it here. */
function applyHashQuery(page, query){
  if(page==='freelancers') state.freelancerSearch=freelancerSearchFromQuery(query);
  else if(page==='projects'&&typeof projectFiltersFromQuery==='function'){ projectFeedState().filters=projectFiltersFromQuery(query); }
  else if(page==='categories'){ const p=new URLSearchParams(query||''); state.categoryView={q:(p.get('q')||'').slice(0,100),filter:p.get('filter')==='open'?'open':'all'}; }
}
function freelancerCard(u){
  const selected=new Set((state.freelancerSearch?.skillIds||[]).map(Number));
  const skills=(u.skillDetails&&u.skillDetails.length?u.skillDetails:(u.skills||[]).map(name=>({name})));
  const cats=(u.categories||[]).map(c=>findCategory(c.id)||c);
  const vip=isVipActive(u.vip);
  return `<button type="button" class="card freelancer-card ${vip?'vip-card-highlight':''}" data-on-click="nav('user-${Number(u.id)}')">
      ${vip?'<span class="vip-ribbon">VIP</span>':''}<div class="freelancer-head">${renderAvatar(u.name||'?',u.avatar,'avatar')}<div class="freelancer-id"><b><span data-user-content>${escapeHtml(u.name||'—')}</span>${vipBadge(vip)}${identityBadge(u.identityVerified)}</b>
        ${u.title?`<div class="freelancer-title" data-user-content>${escapeHtml(u.title)}</div>`:''}
        <div class="muted">${u.city?`📍 <span data-user-content>${escapeHtml(u.city)}</span>`:'&nbsp;'}</div></div></div>
      ${u.contactVerified?verifiedBadge():''}
      <div class="freelancer-meta"><span class="nowrap">${starsLabel(u.rating)} <b>${fmtRating(u.rating)}</b></span> · <span class="nowrap"><span>Отзывов</span>: ${Number(u.reviewCount||0)}</span> · <span class="nowrap"><span>Завершённых сделок</span>: ${Number(u.completedOrders||0)}</span></div>
      ${cats.length?`<div class="freelancer-cats">${cats.slice(0,3).map(c=>`<span class="tag cat-tag" data-user-content>${escapeHtml(catName(c))}</span>`).join('')}</div>`:''}
      ${u.bio?`<p class="muted freelancer-bio" data-user-content>${escapeHtml(u.bio)}</p>`:''}
      <div class="freelancer-skills">${skills.slice(0,8).map(s=>`<span class="tag ${s.id&&selected.has(Number(s.id))?'tag-match':''}" data-user-content>${escapeHtml(s.name)}</span>`).join('')}</div>
    </button>`;
}
async function freelancersPage(){
  const f=state.freelancerSearch||(state.freelancerSearch={sort:'rating',skillIds:[],page:0});
  let page={content:[],totalPages:0,totalElements:0,page:0}, failed='';
  try{
    const params=new URLSearchParams();
    if(f.q) params.set('q',f.q); if(f.city) params.set('city',f.city);
    if(f.categoryId) params.set('categoryId',f.categoryId);
    if(f.minRating) params.set('minRating',f.minRating); if(f.maxRating) params.set('maxRating',f.maxRating);
    if(f.verified) params.set('verified','true');
    if(f.identityVerified) params.set('identityVerified','true');
    params.set('sort',f.sort||'rating');
    (f.skillIds||[]).forEach(id=>params.append('skillIds',id));
    params.set('page',f.page||0); params.set('size',12);
    page=await api(`/freelancers?${params}`,ANON,false)||page;
  }catch(e){ if(e.stale) return ''; failed=errText(e); }
  (page.content||[]).forEach(u=>rememberSkillNames(u.skillDetails));
  if((f.skillIds||[]).some(id=>skillName(id).startsWith('#'))){
    try{ const r=await api('/skills?page=0&size=100',ANON,false); rememberSkillNames(Array.isArray(r)?r:(r?.content||[])); }catch(_){}
  }
  const active=[];
  if(f.q) active.push(['q',`«${escapeHtml(f.q)}»`]);
  if(f.categoryId){ const c=findCategory(f.categoryId); active.push(['categoryId',`<span data-user-content>${escapeHtml(c?catName(c):'#'+f.categoryId)}</span>`]); }
  (f.skillIds||[]).forEach(id=>active.push(['skill:'+Number(id),`<span data-user-content>${escapeHtml(skillName(id))}</span>`]));
  if(f.minRating) active.push(['minRating',`★ ≥ ${escapeHtml(f.minRating)}`]);
  if(f.maxRating) active.push(['maxRating',`★ ≤ ${escapeHtml(f.maxRating)}`]);
  if(f.verified) active.push(['verified','<span>Контакты подтверждены</span>']);
  if(f.identityVerified) active.push(['identityVerified','<span>Личность подтверждена</span>']);
  if(f.city) active.push(['city',`📍 <span data-user-content>${escapeHtml(f.city)}</span>`]);
  const wide=typeof window.innerWidth!=='number'||window.innerWidth>900;
  const ratingSelect=(id,label,value,opts)=>`<div class="field"><label for="${id}">${label}</label><select id="${id}">${opts.map(([v,l])=>`<option value="${v}" ${String(value||'')===v?'selected':''}>${l}</option>`).join('')}</select></div>`;
  const cur=Number(page.page??page.number??0), total=Number(page.totalPages||0);
  const results=failed?errorState(failed)
    :((page.content||[]).length?`<div class="freelancer-grid">${page.content.map(freelancerCard).join('')}</div>${pagerHtml(cur,total,'freelancerGoPage')}`
    :`<div class="empty card"><b>Никого не найдено</b><p class="muted">Попробуйте изменить или сбросить фильтры.</p>${active.length?'<button class="btn" data-on-click="resetFreelancerFilters()">Сбросить фильтры</button>':''}</div>`);
  return `<div class="page"><div class="container"><div class="page-head"><div><div class="eyebrow">Исполнители</div><h1>Фрилансеры</h1><p class="muted">Найдите исполнителя по имени, специализации, навыкам и рейтингу.</p></div></div>
  <form class="directory-search card" role="search" data-on-submit="applyFreelancerFilters(event)"><label class="sr-only" for="flQ">Поиск</label>
    <input id="flQ" maxlength="100" value="${escapeHtml(f.q||'')}" placeholder="Имя, специализация, навык или описание">
    <button class="btn primary">Найти</button></form>
  <div class="layout"><aside class="filters card fl-filters"><details id="flPanel" ${wide?'open':''}><summary><span>Фильтры</span>${active.length?`<span class="badge-count">${active.length}</span>`:''}</summary>
    <form data-on-submit="applyFreelancerFilters(event)" aria-label="Фильтры">
    <div class="field"><label for="flCategory">Категория</label><select id="flCategory">${categoryOptions(f.categoryId)}</select></div>
    <div class="field suggest-field"><label for="flSkillInput">Навыки</label>
      <div class="selected-skills">${(f.skillIds||[]).map(id=>`<span class="tag tag-match"><span data-user-content>${escapeHtml(skillName(id))}</span><button type="button" class="chip-remove" aria-label="Убрать навык" title="Убрать навык" data-on-click="flRemoveSkill(${Number(id)})">×</button></span>`).join('')}</div>
      <input id="flSkillInput" role="combobox" aria-autocomplete="list" aria-expanded="false" aria-controls="flSkillSuggest" autocomplete="off" maxlength="50" placeholder="Начните вводить навык" data-on-input="skillSuggest('flSkillInput','flSkillSuggest',this.value,'flAddSkill',state.freelancerSearch.skillIds||[])" data-on-keydown="skillSuggestKey(event,'flSkillSuggest')">
      <div id="flSkillSuggest" class="suggest-list" role="listbox" aria-label="Подсказки навыков"></div></div>
    <div class="field-pair">${ratingSelect('flMin','Рейтинг от',f.minRating,[['','Любой'],['1','1'],['2','2'],['3','3'],['3.5','3.5'],['4','4'],['4.5','4.5']])}
    ${ratingSelect('flMax','Рейтинг до',f.maxRating,[['','Любой'],['2','2'],['3','3'],['4','4'],['4.5','4.5'],['5','5']])}</div>
    <div id="flRatingError" class="form-error" role="alert"></div>
    <label class="check-row"><input type="checkbox" id="flVerified" ${f.verified?'checked':''}> <span>Только с подтверждёнными контактами</span></label>
    <label class="check-row"><input type="checkbox" id="flIdentity" ${f.identityVerified?'checked':''}> <span>Только с подтверждённой личностью</span></label>
    <div class="field"><label for="flCity">Город</label><input id="flCity" maxlength="100" value="${escapeHtml(f.city||'')}" placeholder="Душанбе"></div>
    <div class="row filter-actions"><button class="btn primary">Применить</button><button type="button" class="btn ghost" data-on-click="resetFreelancerFilters()">Сбросить фильтры</button></div>
  </form></details></aside>
  <main><div class="results-toolbar"><div class="muted" aria-live="polite">${failed?'':`<span>Найдено</span>: ${Number(page.totalElements||0)}`}</div>
    <label class="sort-control"><span>Сортировка</span> <select id="flSort" data-on-change="freelancerSort(this.value)">${FREELANCER_SORTS.map(([v,l])=>`<option value="${v}" ${(f.sort||'rating')===v?'selected':''}>${l}</option>`).join('')}</select></label></div>
    ${active.length?`<div class="active-filters">${active.map(([k,l])=>`<span class="tag">${l}<button type="button" class="chip-remove" aria-label="Убрать фильтр" title="Убрать фильтр" data-on-click="flClear('${k}')">×</button></span>`).join('')}<button type="button" class="btn ghost small-btn" data-on-click="resetFreelancerFilters()">Очистить всё</button></div>`:''}
    <div id="flResults">${results}</div></main></div></div></div>`;
}
function flCollect(){
  const v=id=>document.querySelector('#'+id)?.value?.trim()||'';
  const f=state.freelancerSearch||{};
  return {q:v('flQ').slice(0,100), city:v('flCity').slice(0,100), categoryId:Number(v('flCategory'))||'',
    skillIds:[...(f.skillIds||[])], minRating:v('flMin'), maxRating:v('flMax'),
    verified:!!document.querySelector('#flVerified')?.checked, identityVerified:!!document.querySelector('#flIdentity')?.checked, sort:v('flSort')||f.sort||'rating', page:0};
}
function flGo(next){
  if(next.minRating && next.maxRating && Number(next.minRating)>Number(next.maxRating)){
    const el=document.querySelector('#flRatingError'); if(el) el.textContent=t('Минимальный рейтинг не может быть больше максимального');
    toast('Минимальный рейтинг не может быть больше максимального'); return;
  }
  state.freelancerSearch=next;
  const box=document.querySelector('#flResults'); if(box) box.innerHTML=skeletonCards(6);
  nav(freelancerSearchToHash(next));
}
function applyFreelancerFilters(e){ e?.preventDefault?.(); flGo(flCollect()); }
function resetFreelancerFilters(){ state.freelancerSearch={sort:'rating',skillIds:[],page:0}; nav('freelancers'); }
function freelancerGoPage(p){ flGo({...state.freelancerSearch,page:Math.max(0,p)}); window.scrollTo?.(0,0); }
function freelancerSort(s){ flGo({...flCollect(),sort:s}); }
function flAddSkill(id){ const f=flCollect(); if(!f.skillIds.includes(Number(id)) && f.skillIds.length<20) f.skillIds.push(Number(id)); flGo(f); }
function flRemoveSkill(id){ const f=flCollect(); f.skillIds=f.skillIds.filter(x=>Number(x)!==Number(id)); flGo(f); }
function flClear(key){
  const f={...state.freelancerSearch,page:0};
  if(key.startsWith('skill:')) f.skillIds=(f.skillIds||[]).filter(x=>Number(x)!==Number(key.slice(6)));
  else if(key==='verified') f.verified=false;
  else if(key==='identityVerified') f.identityVerified=false;
  else f[key]='';
  flGo(f);
}

/* ---------- public reviews: GET /users/{id}/reviews + /reviews/summary ---------- */
async function userReviewsSection(userId, summary){
  const v=state.reviewsView.userId===Number(userId)?state.reviewsView:(state.reviewsView={userId:Number(userId),sort:'newest',page:0});
  let page={content:[],totalPages:0,totalElements:0,page:0}, sum=summary||null;
  try{
    const requests=[api(`/users/${Number(userId)}/reviews`+qs({sort:v.sort,page:v.page,size:10}),ANON,false)];
    if(!sum) requests.push(api(`/users/${Number(userId)}/reviews/summary`,ANON,false).catch(e=>{ if(e.stale) throw e; return null; }));
    const [r,s]=await Promise.all(requests);
    page=r||page; if(!sum) sum=s;
  }catch(e){ if(e.stale) return ''; return `<section class="card section-card" id="reviews"><h2>Отзывы</h2>${errorState(errText(e))}</section>`; }
  const items=(page.content||[]).map(r=>`<article class="review-item"><div class="review-head">
      <div>${r.authorId&&r.authorName?`<a href="#user-${Number(r.authorId)}" data-user-content>${escapeHtml(r.authorName)}</a>${identityBadge(r.authorIdentityVerified)}`:'<span class="muted">Пользователь недоступен</span>'}
      <div class="muted small"><time datetime="${escapeHtml(String(r.createdAt||''))}">${fmtDay(r.createdAt)}</time>${r.projectTitle||r.contractId?` · <span>Проект сделки</span>: <span data-user-content>${escapeHtml(r.projectTitle||('#'+r.contractId))}</span>`:''}</div></div>
      ${starsLabel(r.rating)}</div>
      ${r.text?`<p data-user-content class="prewrap review-text">${escapeHtml(r.text)}</p>`:''}
      ${state.accessToken&&r.id&&Number(r.authorId)!==Number(state.me?.id)?`<button class="btn ghost small-btn" data-on-click="openReportModal('REVIEW',${Number(r.id)})">Пожаловаться</button>`:''}
    </article>`).join('');
  return `<section class="list card section-card" id="reviews"><div class="row"><h2>Отзывы (${Number(sum?.totalReviews??page.totalElements??0)})</h2>
    <label class="sort-control"><span class="sr-only">Сортировка отзывов</span><select data-on-change="reviewsSort(this.value)" aria-label="Сортировка отзывов">${REVIEW_SORTS.map(([s,l])=>`<option value="${s}" ${v.sort===s?'selected':''}>${l}</option>`).join('')}</select></label></div>
    ${ratingSummaryHtml(sum)}
    ${items||'<div class="empty">Отзывов пока нет.</div>'}
    ${pagerHtml(Number(page.page??0),Number(page.totalPages||0),'reviewsGoPage')}</section>`;
}
function reviewsSort(s){ state.reviewsView.sort=s; state.reviewsView.page=0; render(); }
function reviewsGoPage(p){ state.reviewsView.page=Math.max(0,p); render(); }

/** Orders page: which completed contracts the signed-in user may still review (GET /reviews/eligibility). */
async function loadReviewEligibility(){
  state.reviewEligibility=state.reviewEligibility||{};
  const ids=(state.contracts||[]).filter(c=>String(c.status).toUpperCase()==='COMPLETED').map(c=>Number(c.id))
    .filter(id=>!(id in state.reviewEligibility)).slice(0,50);
  if(!ids.length) return;
  try{
    const res=await api('/reviews/eligibility?contractIds='+ids.join(','));
    (res||[]).forEach(r=>{ const id=Number(r.contractId); state.reviewEligibility[id]=r.status; if(r.status==='ALREADY_REVIEWED') state.reviewedContracts.add(id); });
  }catch(e){ /* the review form still works; the backend answers 409/422 for ineligible contracts */ }
}

/* ---------- public profile: GET /users/{id} (+ GET /freelancers/{id} for freelancers) ---------- */
async function publicProfilePage(id){
  let u;
  try{ u=await getPublicUser(id); }catch(e){ if(e.stale) return ''; return `<div class="page"><div class="container">${errorState(errText(e))}</div></div>`; }
  if(!u) return `<div class="page"><div class="container empty card"><b>Профиль не найден или недоступен</b><p><button class="btn" data-on-click="nav('freelancers')">К каталогу фрилансеров</button></p></div></div>`;
  const mine=Number(state.me?.id)===Number(u.id);
  const freelancer=String(u.role||'').toUpperCase()==='FREELANCER';
  let fp=null, fpError='';
  if(freelancer){
    try{ fp=await api(`/freelancers/${Number(u.id)}`,ANON,false); }
    catch(e){ if(e.stale) return ''; if(e.status!==404) fpError=errText(e); }
  }
  const p={...u,...(fp||{})};
  rememberSkillNames(fp?.skills);
  const roleLabel=freelancer?'Фрилансер':String(u.role).toUpperCase()==='CLIENT'?'Заказчик':escapeHtml(u.role||'');
  const reviewCount=Number(fp?.reviewSummary?.totalReviews ?? p.reviewCount ?? 0);
  const skills=(fp?.skills||[]).map(s=>`<button type="button" class="tag tag-link" data-on-click="nav('freelancers?skills=${Number(s.id)}')"><span data-user-content>${escapeHtml(s.name)}</span></button>`).join('');
  const cats=(fp?.categories||[]).map(c=>{ const full=findCategory(c.id)||c; return `<button type="button" class="tag tag-link cat-tag" data-on-click="nav('category-${escapeHtml(full.slug||String(Number(c.id)))}')"><span data-user-content>${escapeHtml(catName(full))}</span></button>`; }).join('');
  const portfolio=(fp?.portfolio||[]).map(item=>portfolioCard(item,false)).join('');
  const history=(fp?.workHistory||[]).map(w=>`<li class="work-item"><div><b data-user-content>${escapeHtml(w.projectTitle||('#'+w.projectId))}</b>
      <div class="muted small">${w.categoryName?`<span data-user-content>${escapeHtml(catName(findCategory(w.categoryId)||{name:w.categoryName}))}</span> · `:''}<span>Завершено</span>: ${fmtDay(w.completedAt)}</div>
      ${w.clientReview?`<p class="muted prewrap" data-user-content>«${escapeHtml(w.clientReview)}»</p>`:''}</div>${w.clientRating?starsLabel(w.clientRating):'<span class="muted small">Без оценки</span>'}</li>`).join('');
  const vip=isVipActive(fp?.vip)||isVipActive(u.vip);
  const aside=`<aside class="card profile-aside ${vip?'vip-profile':''}">
      ${renderAvatar(p.name||'?',p.avatar,'avatar avatar-xl')}
      <h1 data-user-content>${escapeHtml(p.name||'Пользователь')}</h1>
      <div class="profile-badges">${vipBadge(vip,true)}${identityBadge(u.identityVerified===true||fp?.identityVerified===true,true)}</div>
      ${p.title?`<div class="profile-title" data-user-content>${escapeHtml(p.title)}</div>`:''}
      <div class="muted">${roleLabel}${p.city?` · 📍 <span data-user-content>${escapeHtml(p.city)}</span>`:''}</div>
      ${fp?.contactVerified?verifiedBadge():''}
      <div class="profile-rating">${starsLabel(p.rating)} <b>${fmtRating(p.rating)}</b></div>
      <dl class="profile-stats"><div><dt>Отзывов</dt><dd>${reviewCount}</dd></div><div><dt>Завершённых сделок</dt><dd>${Number(p.completedOrders||0)}</dd></div>${fp?.memberSince?`<div><dt>На платформе с</dt><dd>${fmtDay(fp.memberSince)}</dd></div>`:''}</dl>
      <div class="profile-actions">${mine?`<button class="btn" data-on-click="nav('profile')">Редактировать профиль</button>`:''}${state.accessToken&&!mine?`<button class="btn ghost" data-on-click="openReportModal('PROFILE',${Number(u.id)})">Пожаловаться</button>`:''}</div>
    </aside>`;
  const section=(title,body)=>`<section class="card section-card"><h2>${title}</h2>${body}</section>`;
  const main=`<main class="profile-main">
      ${fpError?errorState(fpError):''}
      ${section('О себе',p.bio?`<p data-user-content class="prewrap">${escapeHtml(p.bio)}</p>`:'<p class="muted">Пользователь пока ничего не рассказал о себе.</p>')}
      ${freelancer?section('Навыки',skills?`<div class="tag-cloud">${skills}</div>`:'<p class="muted">Навыки не указаны.</p>'):''}
      ${freelancer&&cats?section('Специализация',`<div class="tag-cloud">${cats}</div>`):''}
      ${freelancer?section('Портфолио',portfolio?`<div class="portfolio-grid">${portfolio}</div>`:'<p class="muted">Работ в портфолио пока нет.</p>'):''}
      ${freelancer?section('История работ',history?`<ul class="work-history">${history}</ul>`:'<p class="muted">Завершённых публичных проектов пока нет.</p>'):''}
      ${await userReviewsSection(u.id, fp?.reviewSummary)}
    </main>`;
  return `<div class="page"><div class="container"><div class="row profile-back-row">${typeof returnToChatButton==='function'?returnToChatButton():''}<button class="btn" data-on-click="history.back()">← Назад</button></div><div class="profile-layout">${aside}${main}</div></div></div>`;
}
function portfolioCard(item, editable=false){
  const img=/^https:\/\//i.test(String(item.imageUrl||''))?`<img src="${escapeHtml(item.imageUrl)}" alt="${escapeHtml(item.title||'')}" loading="lazy" referrerpolicy="no-referrer">`:`<div class="portfolio-placeholder" aria-hidden="true">🗂️</div>`;
  const link=/^https?:\/\//i.test(String(item.projectUrl||''))?`<a href="${escapeHtml(item.projectUrl)}" target="_blank" rel="noopener noreferrer nofollow ugc">Открыть проект ↗</a>`:'';
  return `<article class="portfolio-card">${img}<div class="portfolio-body"><b data-user-content>${escapeHtml(item.title||'')}</b>
    ${item.description?`<p class="muted prewrap" data-user-content>${escapeHtml(item.description)}</p>`:''}${link}
    ${editable?`<div class="row portfolio-actions"><button class="btn small-btn" data-on-click="openPortfolioModal(${Number(item.id)})">Изменить</button><button class="btn ghost small-btn" data-on-click="deletePortfolioItem(${Number(item.id)})">Удалить</button></div>`:''}</div></article>`;
}

/* ---------- own profile: skills (/users/me/skills) and portfolio (/users/me/portfolio) ---------- */
async function profilePage(){
  const base=profileSection();
  if(roleOf()!=='FREELANCER') return base;
  const [skills,portfolio]=await Promise.all([
    api('/users/me/skills').catch(e=>{ if(e.stale) throw e; return {error:errText(e)}; }),
    api('/users/me/portfolio').catch(e=>{ if(e.stale) throw e; return {error:errText(e)}; })]);
  return base+mySkillsSection(skills)+myPortfolioSection(portfolio);
}
function mySkillsSection(data){
  if(data?.error) return `<section class="card section-card"><h2>Мои навыки</h2>${errorState(data.error)}</section>`;
  const skills=data?.skills||[], count=Number(data?.count??skills.length), max=Number(data?.max||20);
  state.mySkills=skills; rememberSkillNames(skills);
  return `<section class="card section-card" aria-labelledby="mySkillsTitle"><div class="row"><h2 id="mySkillsTitle">Мои навыки</h2><span class="muted">${count} / ${max}</span></div>
    <p class="muted">Навыки видны в публичном профиле и помогают заказчикам найти вас в каталоге фрилансеров.</p>
    <div class="tag-cloud">${skills.map(s=>`<span class="tag skill-owned ${s.active===false?'muted':''}"><span data-user-content>${escapeHtml(s.name)}</span>${s.active===false?' <small>(неактивен)</small>':''}<button type="button" class="chip-remove" aria-label="Удалить навык" title="Удалить навык" data-on-click="removeMySkill(${Number(s.id)})">×</button></span>`).join('')||'<span class="muted">Навыки пока не добавлены.</span>'}</div>
    ${count<max?`<div class="field suggest-field skill-add"><label for="mySkillInput">Добавить навык</label>
      <input id="mySkillInput" role="combobox" aria-autocomplete="list" aria-expanded="false" aria-controls="mySkillSuggest" autocomplete="off" maxlength="50" placeholder="Начните вводить, например: Java" data-on-input="skillSuggest('mySkillInput','mySkillSuggest',this.value,'addMySkill',(state.mySkills||[]).map(s=>s.id))" data-on-keydown="skillSuggestKey(event,'mySkillSuggest')">
      <div id="mySkillSuggest" class="suggest-list" role="listbox" aria-label="Подсказки навыков"></div>
      <small class="muted">Навыки выбираются из каталога. Нужного навыка нет — напишите администратору.</small></div>`
      :'<p class="notice">Достигнут лимит навыков. Удалите навык, чтобы добавить новый.</p>'}
  </section>`;
}
async function refreshMe(){ try{ state.me=await api('/users/me'); delete state.userCache[Number(state.me?.id)]; }catch(_){} }
async function addMySkill(id){
  if(state.skillBusy) return; state.skillBusy=true;
  try{ await api('/users/me/skills',{method:'POST',body:{skillId:Number(id)}}); toast('Навык добавлен'); await refreshMe(); await render(); document.querySelector('#mySkillInput')?.focus(); }
  catch(e){ toast(errText(e)); }
  finally{ state.skillBusy=false; }
}
async function removeMySkill(id){
  if(!confirm(t('Удалить навык из профиля?'))) return;
  try{ await api(`/users/me/skills/${Number(id)}`,{method:'DELETE'}); toast('Навык удалён'); await refreshMe(); render(); }
  catch(e){ toast(errText(e)); }
}
function myPortfolioSection(list){
  if(list?.error) return `<section class="card section-card"><h2>Портфолио</h2>${errorState(list.error)}</section>`;
  const items=Array.isArray(list)?list:(list?.content||[]);
  state.myPortfolio=items;
  return `<section class="card section-card"><div class="row"><h2>Портфолио</h2><button class="btn primary" data-on-click="openPortfolioModal()">+ Добавить работу</button></div>
    ${items.length?`<div class="portfolio-grid">${items.map(i=>portfolioCard(i,true)).join('')}</div>`:'<div class="empty">Добавьте примеры работ — их увидят заказчики в вашем профиле.</div>'}</section>`;
}
function validatePortfolioInput(v){
  const title=String(v.title||'').trim();
  if(title.length<2||title.length>150) return 'Название: от 2 до 150 символов';
  if(/[<>]/.test(title)) return 'Текст содержит недопустимые символы';
  if(String(v.description||'').length>2000) return 'Описание: до 2000 символов';
  if(v.projectUrl && (!/^https?:\/\/[^\s/$.?#][^\s]*$/i.test(v.projectUrl)||v.projectUrl.length>500)) return 'Ссылка на проект должна начинаться с http:// или https://';
  if(v.imageUrl && (!/^https:\/\/[^\s/$.?#][^\s]*$/i.test(v.imageUrl)||v.imageUrl.length>500)) return 'Ссылка на изображение должна начинаться с https://';
  return '';
}
function openPortfolioModal(id){
  const item=(state.myPortfolio||[]).find(x=>Number(x.id)===Number(id));
  openModal(item?'Изменить работу':'Добавить работу',`<form data-on-submit="event.preventDefault();savePortfolioItem(${item?Number(item.id):'null'})" novalidate>
    <div class="field"><label for="pfTitle">Название *</label><input id="pfTitle" maxlength="150" required value="${escapeHtml(item?.title||'')}"></div>
    <div class="field"><label for="pfDescription">Описание</label><textarea id="pfDescription" rows="4" maxlength="2000">${escapeHtml(item?.description||'')}</textarea></div>
    <div class="field"><label for="pfProjectUrl">Ссылка на проект</label><input id="pfProjectUrl" type="url" maxlength="500" placeholder="https://" value="${escapeHtml(item?.projectUrl||'')}"></div>
    <div class="field"><label for="pfImageUrl">Ссылка на изображение (https)</label><input id="pfImageUrl" type="url" maxlength="500" placeholder="https://" value="${escapeHtml(item?.imageUrl||'')}"></div>
    <div id="pfError" class="form-error" role="alert"></div>
    <button id="pfSave" class="btn primary" style="width:100%">Сохранить</button></form>`);
  document.querySelector('#pfTitle')?.focus();
}
async function savePortfolioItem(id){
  const v=k=>document.querySelector('#'+k)?.value.trim()||'';
  const body={title:v('pfTitle'),description:v('pfDescription')||null,projectUrl:v('pfProjectUrl')||null,imageUrl:v('pfImageUrl')||null};
  const problem=validatePortfolioInput(body), err=document.querySelector('#pfError'), button=document.querySelector('#pfSave');
  if(problem){ if(err) err.textContent=t(problem); return; }
  if(button?.disabled) return; if(button) button.disabled=true;
  try{ await api(id?`/users/me/portfolio/${Number(id)}`:'/users/me/portfolio',{method:id?'PUT':'POST',body}); closeModal(); toast('Портфолио обновлено'); render(); }
  catch(e){ if(err) err.textContent=t(errText(e)); else toast(errText(e)); }
  finally{ if(button) button.disabled=false; }
}
async function deletePortfolioItem(id){
  if(!confirm(t('Удалить работу из портфолио?'))) return;
  try{ await api(`/users/me/portfolio/${Number(id)}`,{method:'DELETE'}); toast('Работа удалена'); render(); }
  catch(e){ toast(errText(e)); }
}

/* ---------- category directory: GET /categories[?q] and GET /categories/{idOrSlug} ---------- */
async function categoriesPage(){
  const v=state.categoryView||(state.categoryView={q:'',filter:'all'});
  let tree=[], failed='';
  try{ tree=await api('/categories'+qs({q:v.q}),ANON,false)||[]; if(!v.q) state.categories=tree; }
  catch(e){ if(e.stale) return ''; failed=errText(e); }
  const hasOpen=c=>Number(c.openProjectCount||0)>0||(c.children||[]).some(hasOpen);
  const list=v.filter==='open'?tree.filter(hasOpen):tree;
  const card=(c,i)=>{ const tx=catText(c), key=escapeHtml(c.slug||String(Number(c.id)));
    return `<article class="card cat-card"><button type="button" class="cat-card-main" data-on-click="nav('category-${key}')"><span class="ico" aria-hidden="true">${CATEGORY_ICONS[i%CATEGORY_ICONS.length]}</span>
      <b data-user-content>${escapeHtml(tx.name)}</b>${tx.description?`<p class="muted cat-desc" data-user-content>${escapeHtml(tx.description)}</p>`:''}
      <small class="muted">${c.openProjectCount!=null?`<span>Открытых проектов</span>: ${Number(c.openProjectCount)}`:'<span>Найти проекты →</span>'}</small></button>
      ${(c.children||[]).length?`<div class="tag-cloud">${c.children.map(s=>`<button type="button" class="tag tag-link" data-on-click="nav('category-${escapeHtml(s.slug||String(Number(s.id)))}')"><span data-user-content>${escapeHtml(catName(s))}</span></button>`).join('')}</div>`:''}</article>`; };
  return `<div class="page"><div class="container"><div class="page-head"><div><div class="eyebrow">Каталог</div><h1>Категории</h1><p class="muted">Выберите направление, чтобы найти проекты и исполнителей.</p></div></div>
    <form class="directory-search card" role="search" data-on-submit="event.preventDefault();categorySearch()"><label class="sr-only" for="catQ">Поиск категорий</label>
      <input id="catQ" maxlength="100" value="${escapeHtml(v.q||'')}" placeholder="Поиск категорий">
      <label class="sr-only" for="catFilterSel">Фильтр</label><select id="catFilterSel" data-on-change="categorySearch()"><option value="all" ${v.filter!=='open'?'selected':''}>Все категории</option><option value="open" ${v.filter==='open'?'selected':''}>Только с открытыми проектами</option></select>
      <button class="btn primary">Найти</button></form>
    ${failed?errorState(failed):(list.length?`<div class="cat-grid">${list.map(card).join('')}</div>`
      :`<div class="empty card"><b>Категории не найдены</b>${v.q||v.filter==='open'?`<p><button class="btn" data-on-click="nav('categories')">Сбросить фильтры</button></p>`:''}</div>`)}
  </div></div>`;
}
function categorySearch(){
  const q=(document.querySelector('#catQ')?.value||'').trim().slice(0,100), filter=document.querySelector('#catFilterSel')?.value==='open'?'open':'all';
  const p=new URLSearchParams(); if(q) p.set('q',q); if(filter==='open') p.set('filter','open');
  const s=p.toString(); nav('categories'+(s?'?'+s:''));
}
async function categoryDetailsPage(key){
  key=String(key||'').toLowerCase();
  if(!/^[a-z0-9-]{1,160}$/.test(key)) return `<div class="page"><div class="container empty card">Категория не найдена</div></div>`;
  let c;
  try{ c=await api(`/categories/${encodeURIComponent(key)}`,ANON,false); }
  catch(e){ if(e.stale) return ''; return `<div class="page"><div class="container">${e.status===404?`<div class="empty card"><b>Категория не найдена</b><p><button class="btn" data-on-click="nav('categories')">Все категории</button></p></div>`:errorState(errText(e))}</div></div>`; }
  let skills=[];
  try{ const r=await api(`/skills?categoryId=${Number(c.id)}&page=0&size=100`,ANON,false); skills=Array.isArray(r)?r:(r?.content||[]); rememberSkillNames(skills); }catch(e){ if(e.stale) return ''; }
  const tx=catText(c);
  const crumbs=(c.path||[]).map((p,i,arr)=>i===arr.length-1?`<span aria-current="page" data-user-content>${escapeHtml(catName(p))}</span>`:`<a href="#category-${escapeHtml(p.slug||String(Number(p.id)))}" data-user-content>${escapeHtml(catName(p))}</a>`).join(' › ');
  return `<div class="page"><div class="container"><nav class="breadcrumbs" aria-label="Навигация"><a href="#categories">Категории</a> › ${crumbs||`<span data-user-content>${escapeHtml(tx.name)}</span>`}</nav>
    <section class="card section-card category-hero"><h1 data-user-content>${escapeHtml(tx.name)}</h1>
      ${tx.description?`<p class="prewrap" data-user-content>${escapeHtml(tx.description)}</p>`:'<p class="muted">Описание категории пока не добавлено.</p>'}
      <div class="dashcards"><div class="stat dashcard"><strong>${Number(c.openProjectCount||0)}</strong><div class="muted">Открытых проектов</div></div><div class="stat dashcard"><strong>${Number(c.freelancerCount||0)}</strong><div class="muted">Фрилансеров</div></div><div class="stat dashcard"><strong>${Number(c.skillCount||0)}</strong><div class="muted">Навыков</div></div></div>
      <div class="row profile-actions"><button class="btn primary" data-on-click="filterCat(${Number(c.id)})">Смотреть проекты</button><button class="btn" data-on-click="nav('freelancers?categoryId=${Number(c.id)}')">Найти фрилансеров</button></div></section>
    ${(c.children||[]).length?`<section class="card section-card"><h2>Подкатегории</h2><div class="cat-grid">${c.children.map((s,i)=>`<button type="button" class="card cat-card cat-card-main" data-on-click="nav('category-${escapeHtml(s.slug||String(Number(s.id)))}')"><span class="ico" aria-hidden="true">${CATEGORY_ICONS[i%CATEGORY_ICONS.length]}</span><b data-user-content>${escapeHtml(catName(s))}</b>${catText(s).description?`<p class="muted cat-desc" data-user-content>${escapeHtml(catText(s).description)}</p>`:''}</button>`).join('')}</div></section>`:''}
    <section class="card section-card"><h2>Навыки категории</h2>${skills.length?`<div class="tag-cloud">${skills.map(s=>`<button type="button" class="tag tag-link" data-on-click="nav('freelancers?skills=${Number(s.id)}')" title="Найти фрилансеров с этим навыком"><span data-user-content>${escapeHtml(s.name)}</span></button>`).join('')}</div>`:'<p class="muted">Навыки для этой категории пока не добавлены.</p>'}</section>
  </div></div>`;
}

/* ---------- admin: categories (GET /admin/categories, POST/PUT/PATCH status/DELETE /categories) ---------- */
async function adminCategoriesPage(){
  const f=state.admin.catFilter||(state.admin.catFilter={q:'',status:''});
  let list=[];
  try{ list=await api('/admin/categories'+qs({q:f.q,status:f.status}))||[]; }
  catch(e){ if(e.stale) return ''; return errorState(errText(e)); }
  if(!f.q && !f.status) state.admin.categoryAll=list;
  state.admin.categoryItems=list;
  const row=c=>`<tr><td><div style="padding-left:${Number(c.depth||0)*18}px"><b data-user-content>${escapeHtml(c.name)}</b><div class="muted small">/${escapeHtml(c.slug||'')} · ID ${Number(c.id)}</div>${c.description?`<div class="muted small cat-desc" data-user-content>${escapeHtml(c.description)}</div>`:''}</div></td>
    <td>${statusTag(c.status)}</td><td>${Number(c.openProjectCount||0)} / ${Number(c.projectCount||0)}</td><td>${Number(c.childCount||0)}</td><td>${Number(c.skillCount||0)}</td>
    <td><div class="row table-actions"><button class="btn small-btn" data-on-click="openAdminCategory(${Number(c.id)})">Изменить</button>
      ${c.status==='ACTIVE'?`<button class="btn ghost small-btn" data-on-click="adminCategoryStatus(${Number(c.id)},'DISABLED')">Деактивировать</button>`:`<button class="btn primary small-btn" data-on-click="adminCategoryStatus(${Number(c.id)},'ACTIVE')">Активировать</button>`}
      <button class="btn danger small-btn" ${c.deletable?'':'disabled'} title="${c.deletable?'Удалить':'Нельзя удалить: есть связанные проекты, подкатегории или навыки'}" data-on-click="adminDeleteCategory(${Number(c.id)})">Удалить</button></div></td></tr>`;
  return `<section class="card" style="padding:20px"><div class="row"><h2>Категории проектов</h2><button class="btn primary" data-on-click="openAdminCategory()">+ Новая категория</button></div>
    <p class="muted">Деактивированная категория скрывается из каталога вместе с подкатегориями; проекты и история сохраняются. Удалить можно только неиспользуемую категорию.</p>
    <form class="admin-filters" data-on-submit="event.preventDefault();adminCategoryFilter()"><div class="field" style="grid-column:span 2"><label for="acQ">Поиск</label><input id="acQ" maxlength="100" value="${escapeHtml(f.q||'')}" placeholder="Название, slug или перевод"></div>
      <div class="field"><label for="acStatus">Статус</label><select id="acStatus">${[['','Все'],['ACTIVE','Активные'],['DISABLED','Неактивные']].map(([v,l])=>`<option value="${v}" ${f.status===v?'selected':''}>${l}</option>`).join('')}</select></div>
      <div class="row" style="gap:8px;align-items:flex-end;justify-content:flex-start"><button class="btn primary">Найти</button><button type="button" class="btn ghost" data-on-click="state.admin.catFilter={q:'',status:''};render()">Сбросить</button></div></form></section>
  <section class="list card" style="margin-top:18px"><h2>Найдено: ${list.length}</h2><div class="table-wrap"><table class="admin-table"><thead><tr><th>Категория</th><th>Статус</th><th>Проекты (открытые / всего)</th><th>Подкатегории</th><th>Навыки</th><th></th></tr></thead>
    <tbody>${list.map(row).join('')||'<tr><td colspan="6" class="muted">Категории не найдены</td></tr>'}</tbody></table></div></section>`;
}
function adminCategoryFilter(){ state.admin.catFilter={q:document.querySelector('#acQ').value.trim().slice(0,100),status:document.querySelector('#acStatus').value}; render(); }
async function openAdminCategory(id){
  let all=state.admin.categoryAll;
  if(!all){ try{ all=state.admin.categoryAll=await api('/admin/categories')||[]; }catch(e){ toast(errText(e)); return; } }
  const c=(state.admin.categoryItems||[]).find(x=>Number(x.id)===Number(id))||all.find(x=>Number(x.id)===Number(id));
  // A category can't be moved under itself or one of its descendants (the backend checks the same rule).
  const exclude=new Set();
  if(c){ exclude.add(Number(c.id)); let grew=true; while(grew){ grew=false; all.forEach(x=>{ if(x.parentId&&exclude.has(Number(x.parentId))&&!exclude.has(Number(x.id))){ exclude.add(Number(x.id)); grew=true; } }); } }
  const opts=all.filter(x=>!exclude.has(Number(x.id))).map(x=>`<option value="${Number(x.id)}" ${Number(c?.parentId)===Number(x.id)?'selected':''}>${'— '.repeat(Number(x.depth||0))}${escapeHtml(x.name)}${x.status!=='ACTIVE'?' (неактивна)':''}</option>`).join('');
  const tr=k=>c?.translations?.[k]||{};
  state.admin.editingCategory=c||null;
  openModal(c?'Изменить категорию':'Новая категория',`<form data-on-submit="event.preventDefault();adminSaveCategory(${c?Number(c.id):'null'})" novalidate>
    <div class="field"><label for="acName">Название (русский) *</label><input id="acName" maxlength="150" required value="${escapeHtml(c?.name||'')}"></div>
    <div class="field"><label for="acSlug">Адрес (slug)</label><input id="acSlug" maxlength="160" value="${escapeHtml(c?.slug||'')}" placeholder="создаётся автоматически" pattern="[a-z0-9]+(-[a-z0-9]+)*"><small class="muted">Латиница, цифры и дефис, например: veb-razrabotka</small></div>
    <div class="field"><label for="acParent">Родительская категория</label><select id="acParent"><option value="">Верхний уровень</option>${opts}</select></div>
    <div class="field"><label for="acOrder">Порядок сортировки</label><input id="acOrder" type="number" min="-10000" max="10000" step="1" value="${Number(c?.sortOrder||0)}"></div>
    <div class="field"><label for="acDesc">Описание (русский)</label><textarea id="acDesc" rows="3" maxlength="2000">${escapeHtml(c?.description||'')}</textarea></div>
    <fieldset class="translations"><legend>Переводы</legend>
      <div class="field"><label for="acTgName">Название (тоҷикӣ)</label><input id="acTgName" maxlength="150" value="${escapeHtml(tr('tg').name||'')}"></div>
      <div class="field"><label for="acTgDesc">Описание (тоҷикӣ)</label><textarea id="acTgDesc" rows="2" maxlength="2000">${escapeHtml(tr('tg').description||'')}</textarea></div>
      <div class="field"><label for="acEnName">Название (English)</label><input id="acEnName" maxlength="150" value="${escapeHtml(tr('en').name||'')}"></div>
      <div class="field"><label for="acEnDesc">Описание (English)</label><textarea id="acEnDesc" rows="2" maxlength="2000">${escapeHtml(tr('en').description||'')}</textarea></div></fieldset>
    <div id="acError" class="form-error" role="alert"></div>
    <button id="acSave" class="btn primary" style="width:100%">Сохранить</button></form>`);
  document.querySelector('#acName')?.focus();
}
function adminCategoryPayload(){
  const v=id=>document.querySelector('#'+id)?.value.trim()||'';
  const text=(n,d)=>(v(n)||v(d))?{name:v(n)||null,description:v(d)||null}:null;
  const translations={}; const tg=text('acTgName','acTgDesc'), en=text('acEnName','acEnDesc');
  if(tg) translations.tg=tg; if(en) translations.en=en;
  return {name:v('acName'),slug:v('acSlug').toLowerCase()||null,parentId:Number(v('acParent'))||null,sortOrder:Math.trunc(Number(v('acOrder'))||0),description:v('acDesc')||null,translations};
}
function validateCategoryPayload(b){
  if(b.name.length<2||b.name.length>150) return 'Название: от 2 до 150 символов';
  if(!/\p{L}/u.test(b.name)||/[<>]/.test(b.name)) return 'Текст должен содержать буквы, без < и >';
  if(b.slug && (!SLUG_RE.test(b.slug)||b.slug.length>160)) return 'Slug: латиница, цифры и дефис, например: veb-razrabotka';
  if(b.description && b.description.length>2000) return 'Описание: до 2000 символов';
  if(b.sortOrder<-10000||b.sortOrder>10000) return 'Порядок сортировки: от -10000 до 10000';
  for(const tr of Object.values(b.translations||{})){ if((tr.name||'').length>150||/[<>]/.test(tr.name||'')) return 'Перевод названия: до 150 символов, без < и >'; if((tr.description||'').length>2000) return 'Описание: до 2000 символов'; }
  return '';
}
async function adminSaveCategory(id){
  const body=adminCategoryPayload(), err=document.querySelector('#acError'), button=document.querySelector('#acSave');
  const problem=validateCategoryPayload(body);
  if(problem){ if(err) err.textContent=t(problem); return; }
  if(button?.disabled) return; if(button) button.disabled=true;
  try{
    await api(id?`/categories/${Number(id)}`:'/categories',{method:id?'PUT':'POST',body});
    closeModal(); toast(id?'Категория сохранена':'Категория добавлена');
    state.admin.categoryAll=null; await loadPublicData(); render();
  }catch(e){ if(err) err.textContent=t(errText(e)); else toast(errText(e)); }
  finally{ if(button) button.disabled=false; }
}
async function adminCategoryStatus(id,status){
  if(status==='DISABLED' && !confirm(t('Деактивировать категорию? Она и её подкатегории скроются из каталога и формы создания проектов. Существующие проекты сохранятся.'))) return;
  try{ await api(`/categories/${Number(id)}/status`,{method:'PATCH',body:{status}}); toast(status==='ACTIVE'?'Категория активирована':'Категория деактивирована'); state.admin.categoryAll=null; await loadPublicData(); render(); }
  catch(e){ toast(errText(e)); }
}
async function adminDeleteCategory(id){
  const c=(state.admin.categoryItems||[]).find(x=>Number(x.id)===Number(id));
  if(c && !c.deletable){ toast('Категория используется проектами, подкатегориями или навыками. Деактивируйте её вместо удаления.'); return; }
  if(!confirm(t('Удалить категорию без возможности восстановления?'))) return;
  try{ await api(`/categories/${Number(id)}`,{method:'DELETE'}); toast('Категория удалена'); state.admin.categoryAll=null; await loadPublicData(); render(); }
  catch(e){ toast(errText(e)); }
}

/* ---------- admin: skills (GET/POST/PATCH /admin/skills, GET /admin/skills/usage) ---------- */
async function adminSkillsPage(){
  let page;
  try{ page=await api('/admin/skills'+qs({search:state.admin.skillQuery,active:state.admin.skillActive,categoryId:state.admin.skillCategory,page:state.admin.skillsPage||0,size:20})); }
  catch(e){ if(e.stale) return ''; return errorState(errText(e)); }
  state.admin.skillItems=page?.content||[];
  let usage={};
  if(state.admin.skillItems.length){ try{ usage=await api('/admin/skills/usage?ids='+state.admin.skillItems.map(s=>Number(s.id)).join(','))||{}; }catch(e){ if(e.stale) return ''; } }
  const catLabel=id=>{ const c=findCategory(id); return c?`<span data-user-content>${escapeHtml(catName(c))}</span>`:(id?`#${Number(id)}`:'<span class="muted">Без категории</span>'); };
  return `<section class="card" style="padding:20px"><div class="row"><h2>Каталог навыков</h2><button class="btn primary" data-on-click="openAdminSkill()">+ Добавить навык</button></div>
    <p class="muted">Неактивный навык нельзя выбрать в профиле или фильтре; у фрилансеров, которые уже его указали, связь сохраняется.</p>
    <form class="admin-filters" data-on-submit="event.preventDefault();adminSkillFilter()"><div class="field"><label for="skillSearch">Поиск навыка</label><input id="skillSearch" maxlength="100" value="${escapeHtml(state.admin.skillQuery||'')}"></div>
    <div class="field"><label for="skillActive">Статус</label><select id="skillActive">${[['','Все'],['true','Активные'],['false','Неактивные']].map(([v,l])=>`<option value="${v}" ${String(state.admin.skillActive??'')===v?'selected':''}>${l}</option>`).join('')}</select></div>
    <div class="field"><label for="skillCategory">Категория</label><select id="skillCategory">${categoryOptions(state.admin.skillCategory,new Set(),'Все категории')}</select></div>
    <div class="row" style="align-items:flex-end;justify-content:flex-start"><button class="btn primary">Найти</button></div></form></section>
  <section class="list card" style="margin-top:18px"><h2>Навыки (${Number(page?.totalElements||0)})</h2><div class="table-wrap"><table class="admin-table"><thead><tr><th>Навык</th><th>Категория</th><th>У фрилансеров</th><th>Статус</th><th></th></tr></thead><tbody>
    ${state.admin.skillItems.map(s=>`<tr><td><b data-user-content>${escapeHtml(s.name)}</b>${s.description?`<div class="muted small" data-user-content>${escapeHtml(s.description)}</div>`:''}</td><td>${catLabel(s.categoryId)}</td><td>${Number(usage[s.id]??usage[String(s.id)]??0)}</td><td>${statusTag(s.active?'ACTIVE':'INACTIVE')}</td>
      <td><div class="row table-actions"><button class="btn small-btn" data-on-click="openAdminSkill(${Number(s.id)})">Изменить</button><button class="btn ghost small-btn" data-on-click="adminToggleSkill(${Number(s.id)},${!s.active})">${s.active?'Деактивировать':'Активировать'}</button></div></td></tr>`).join('')||'<tr><td colspan="5" class="muted">Навыки не найдены</td></tr>'}
    </tbody></table></div>${adminPager(Number(page?.number||0),Number(page?.totalPages||0),'adminSkillsGo')}</section>`;
}
function adminSkillFilter(){ state.admin.skillQuery=document.querySelector('#skillSearch').value.trim(); state.admin.skillActive=document.querySelector('#skillActive').value; state.admin.skillCategory=Number(document.querySelector('#skillCategory').value)||''; state.admin.skillsPage=0; render(); }
function adminSkillsGo(p){ state.admin.skillsPage=Math.max(0,p); render(); }
function openAdminSkill(id){
  const s=state.admin.skillItems?.find(x=>Number(x.id)===Number(id));
  openModal(s?'Изменить навык':'Добавить навык',`<form data-on-submit="event.preventDefault();adminSaveSkill(${s?Number(s.id):'null'})" novalidate>
    <div class="field"><label for="adminSkillName">Название *</label><input id="adminSkillName" maxlength="50" required value="${escapeHtml(s?.name||'')}"></div>
    <div class="field"><label for="adminSkillDesc">Описание</label><textarea id="adminSkillDesc" rows="3" maxlength="500">${escapeHtml(s?.description||'')}</textarea></div>
    <div class="field"><label for="adminSkillCat">Категория</label><select id="adminSkillCat">${categoryOptions(s?.categoryId,new Set(),'Без категории')}</select></div>
    <div id="adminSkillError" class="form-error" role="alert"></div>
    <button id="adminSkillSave" class="btn primary" style="width:100%">Сохранить</button></form>`);
  document.querySelector('#adminSkillName')?.focus();
}
async function adminSaveSkill(id){
  const name=document.querySelector('#adminSkillName').value.trim(), description=document.querySelector('#adminSkillDesc')?.value.trim()||'';
  const categoryId=Number(document.querySelector('#adminSkillCat')?.value)||null, err=document.querySelector('#adminSkillError');
  const fail=m=>{ if(err) err.textContent=t(m); else toast(m); };
  if(!name||name.length>50){ fail('Название: 1–50 символов'); return; }
  if(/[<>]/.test(name)){ fail('Текст содержит недопустимые символы'); return; }
  if(description.length>500){ fail('Описание: до 500 символов'); return; }
  const before=state.admin.skillItems?.find(x=>Number(x.id)===Number(id));
  const body={name,description};
  if(categoryId) body.categoryId=categoryId; else if(before?.categoryId) body.removeCategory=true;
  try{ await api(id?`/admin/skills/${Number(id)}`:'/admin/skills',{method:id?'PATCH':'POST',body}); closeModal(); await loadSkillCatalog(); toast('Навык сохранён'); render(); }
  catch(e){ fail(errText(e)); }
}
async function adminToggleSkill(id,active){
  if(!active && !confirm(t('Деактивировать навык? Его нельзя будет выбрать в профиле и фильтрах.'))) return;
  try{ await api(`/admin/skills/${Number(id)}`,{method:'PATCH',body:{active}}); await loadSkillCatalog(); toast('Статус навыка обновлён'); render(); }
  catch(e){ toast(errText(e)); }
}
