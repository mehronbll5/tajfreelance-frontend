/* TajFreelance frontend v4 — features wired to the backend v2 API:
   skill catalog, avatar upload, public profiles, client projects (mine/edit/cancel),
   contract work submissions, reports and the ADMIN panel.
   Loaded before app.js; uses helpers from app.js only at call time. */

/* Backend origin is derived from the single API_BASE (js/app.js, configured in config.js). */
function apiOrigin(){ return API_BASE.replace(/\/api\/v1$/, ''); }

/** Backend returns uploaded avatars as a relative path (/api/v1/users/{id}/avatar?v=..). */
function resolveMediaUrl(url){
  if(!url) return '';
  const s=String(url);
  if(s.startsWith('/') && !s.startsWith('//') && !s.includes('\\')) return apiOrigin()+s;
  if(/^https?:\/\//i.test(s)) return s;
  return '';
}
function roleOf(){ return String(state.me?.role || state.role || '').toUpperCase(); }
/* UI hint only (the backend enforces hasRole('ADMIN')): trust the role from GET /users/me, never the cached localStorage value. */
function isAdmin(){ return !!state.accessToken && String(state.me?.role||'').toUpperCase()==='ADMIN'; }
function fmtDate(v){ return v ? new Date(v).toLocaleString(locale()) : '—'; }
function statusTag(s){
  const v=String(s||'').toUpperCase();
  const cls=['ACTIVE','COMPLETED','ACCEPTED','RESOLVED','CREATED'].includes(v)?'success':(['BLOCKED','CANCELLED','REJECTED','CHANGES_REQUESTED','WITHDRAWN'].includes(v)?'danger':'');
  return `<span class="tag ${cls}">${escapeHtml(v||'—')}</span>`;
}
function qs(params){
  const u=new URLSearchParams();
  Object.entries(params).forEach(([k,v])=>{ if(v!==undefined && v!==null && String(v).trim()!=='') u.set(k,String(v).trim()); });
  const s=u.toString(); return s?`?${s}`:'';
}
function openModal(title, body){
  closeModal();
  document.body.insertAdjacentHTML('beforeend',`<div class="modalback" id="modal"><div class="modal"><div class="modalhead"><h2>${title}</h2><button class="close" aria-label="Закрыть окно" data-on-click="closeModal()">×</button></div>${body}</div></div>`);
  enhanceModal();
  window.TAJ_I18N.translateDom(document.querySelector('#modal'),state.language);
}
function flattenCategories(list, out=[]){
  (list||[]).forEach(c=>{ out.push(c); if(Array.isArray(c.children)) flattenCategories(c.children,out); });
  return out;
}

/* ---------- Public user profiles (GET /users/{id}); the page itself lives in stage5.js ---------- */
async function getPublicUser(id){
  id=Number(id); if(!id) return null;
  try{ state.userCache[id]=await api(`/users/${id}`,{headers:{Authorization:''}},false); }catch(e){ delete state.userCache[id]; if(e.status!==404) throw e; return null; }
  return state.userCache[id];
}
function userLink(id, fallback){
  const u=state.userCache[Number(id)];
  return `<a href="#user-${Number(id)}" data-user-content>${escapeHtml(u?.name || fallback || `#${id}`)}</a>${typeof vipBadge==='function'?vipBadge(u?.vip):''}${typeof identityBadge==='function'?identityBadge(u?.identityVerified):''}`;
}

/* ---------- Skills & avatar (own profile) ---------- */
async function loadSkillCatalog(){
  // Load the complete active catalog; never treat a failed request as an empty catalog.
  const all=[];
  try{
    for(let page=0;page<1000;page++){
      const r=await api(`/skills?page=${page}&size=100`);
      const items=Array.isArray(r)?r:(r?.content||[]);
      all.push(...items);
      if(Array.isArray(r) || r?.last!==false || !items.length) break;
    }
  }catch(e){ state.skillsLoaded=false; toast(e.message); return; }
  state.skills=all; state.skillsLoaded=true;
}
function mySkillIds(){
  const d=state.me?.skillDetails;
  if(Array.isArray(d)) return d.map(s=>Number(s.id));
  const names=(state.me?.skills||[]).map(x=>String(x).toLowerCase());
  return state.skills.filter(s=>names.includes(String(s.name).toLowerCase())).map(s=>Number(s.id));
}
function profileSection(){
  const m=state.me||{};
  return `<section class="card" style="padding:25px"><div class="profile-head">
    ${renderAvatar(m.name||'?',m.avatar,'avatar avatar-xl')}
    <div style="flex:1"><h2 data-user-content>${escapeHtml(m.name||'—')}</h2><div class="muted">${escapeHtml(m.role||'')} · ${statusTag(m.status)}</div>
    <div class="row" style="justify-content:flex-start;gap:8px;margin-top:10px;flex-wrap:wrap">
      <label class="btn">Загрузить фото<input type="file" hidden accept="image/png,image/jpeg,image/webp" data-on-change="uploadAvatar(this)"></label>
      ${m.avatar?'<button class="btn ghost" data-on-click="deleteAvatar()">Удалить фото</button>':''}
    </div><small class="muted">PNG, JPEG или WebP · до 5 МБ · от 16 до 4096 px</small></div></div>
    <div class="divider"></div>
    <p><b>Email:</b> ${escapeHtml(m.email||'—')}</p><p><b>Телефон:</b> ${escapeHtml(m.phone||'—')}</p>
    ${roleOf()==='FREELANCER'?`<p><b>Специализация:</b> <span data-user-content>${escapeHtml(m.title||'—')}</span></p>`:''}
    <p><b>Город:</b> <span data-user-content>${escapeHtml(m.city||'—')}</span></p><p><b>Рейтинг:</b> ${m.rating??'—'} · ${m.completedOrders??0} завершённых заказов</p>
    ${m.bio?`<p><b>О себе:</b> <span data-user-content>${escapeHtml(m.bio)}</span></p>`:''}
    <div class="row" style="justify-content:flex-start;gap:8px"><button class="btn primary" data-on-click="openProfileModal()">Редактировать</button>${m.id?`<button class="btn" data-on-click="nav('user-${Number(m.id)}')">Как видят другие</button>`:''}</div>
  </section>`;
}
function openProfileModal(){
  const m=state.me||{};
  state.profileDraft={...m};
  const titleField=roleOf()==='FREELANCER'?`<div class="field"><label for="profileTitle">Специализация</label><input id="profileTitle" maxlength="120" value="${escapeHtml(m.title||'')}" placeholder="Например: Frontend-разработчик"><small class="muted">Показывается в каталоге фрилансеров. Навыки и портфолио редактируются на странице профиля.</small></div>`:'';
  openModal('Редактировать профиль',`<div class="field"><label for="profileName">Имя</label><input id="profileName" maxlength="150" value="${escapeHtml(m.name||'')}"></div>${titleField}<div class="field"><label for="profileCity">Город</label><input id="profileCity" maxlength="100" value="${escapeHtml(m.city||'')}"></div><div class="field"><label for="profileBio">О себе</label><textarea id="profileBio" rows="4" maxlength="2000">${escapeHtml(m.bio||'')}</textarea></div><button id="profileSave" class="btn primary" style="width:100%" data-on-click="updateProfile()">Сохранить</button>`);
}
function filterSkillChips(q){ const x=String(q||'').toLowerCase(); document.querySelectorAll('[data-skill]').forEach(el=>el.style.display=el.dataset.skill.includes(x)?'':'none'); }
/** Category 3: send only changed editable fields, so concurrent changes survive. */
function profilePatch(original, values, skillIds){
  const body={};
  for(const key of ['name','city','bio','title']){
    if(key==='title' && values.title===undefined) continue;
    const value=String(values[key]??'');
    if(value!==String(original[key]??'')) body[key]=value;
  }
  if(skillIds!==undefined){
    const before=[...(original.skillIds||[])].sort((a,b)=>a-b);
    const after=[...skillIds].sort((a,b)=>a-b);
    if(JSON.stringify(before)!==JSON.stringify(after)) body.skillIds=after;
  }
  return body;
}
function validateProfilePatch(body){
  if(body.name!==undefined){
    const n=body.name.normalize('NFC').trim();
    if(n.length<2 || n.length>150 || !/\p{L}/u.test(n) || /[<>]/.test(n)) throw new Error('Имя: 2–150 символов, содержит буквы, без < и >');
  }
  if(body.city!==undefined){
    const c=body.city.normalize('NFC').trim();
    if(c.length>100 || (c && (!/\p{L}/u.test(c) || /[<>]/.test(c)))) throw new Error('Город: до 100 символов, содержит буквы, без < и >');
  }
  if(body.bio!==undefined && body.bio.length>2000) throw new Error('О себе: до 2000 символов');
  if(body.title!==undefined){
    const x=body.title.normalize('NFC').trim();
    if(x.length>120 || (x && (x.length<2 || !/\p{L}/u.test(x) || /[<>]/.test(x)))) throw new Error('Специализация: 2–120 символов, содержит буквы, без < и >');
  }
  if(body.skillIds && body.skillIds.length>20) throw new Error('Можно выбрать не более 20 навыков');
}
async function updateProfile(){
  const button=document.querySelector('#profileSave'); if(button?.disabled) return;
  try{
    const values=Object.fromEntries(['name','city','bio','title'].map(k=>[k,document.querySelector('#profile'+k[0].toUpperCase()+k.slice(1))?.value]).filter(([,v])=>v!==undefined));
    const picker=document.querySelector('#skillPicker');
    const ids=picker?[...picker.querySelectorAll('input:checked')].map(i=>Number(i.value)):undefined;
    const body=profilePatch(state.profileDraft||state.me||{},values,ids);
    validateProfilePatch(body);
    if(!Object.keys(body).length){closeModal();return;}
    if(button) button.disabled=true;
    state.me=await api('/users/me',{method:'PUT',body});
    delete state.userCache[Number(state.me?.id)];
    closeModal(); toast('Профиль обновлён'); render();
  }catch(e){toast(e.message);}finally{if(button) button.disabled=false;}
}
async function validateAvatarFile(file){
  if(!file.size) throw new Error('Файл пуст');
  if(!['image/png','image/jpeg','image/webp'].includes(file.type)) throw new Error('Допустимы только PNG, JPEG или WebP');
  if(file.size>5*1024*1024) throw new Error('Файл больше 5 МБ');
  const url=URL.createObjectURL(file);
  try{
    const image=new Image(); image.src=url;
    await image.decode();
    if(image.naturalWidth<16 || image.naturalHeight<16 || image.naturalWidth>4096 || image.naturalHeight>4096) throw new Error('Фото: от 16 до 4096 px по каждой стороне');
  }catch(e){throw new Error(e.message?.startsWith('Фото:')?e.message:'Не удалось прочитать изображение');}
  finally{URL.revokeObjectURL(url);}
}
async function uploadAvatar(input){
  const file=input.files?.[0]; if(!file || state.avatarBusy) return;
  state.avatarBusy=true; input.disabled=true;
  try{
    await validateAvatarFile(file);
    const fd=new FormData(); fd.append('file',file,file.name);
    state.me=await api('/users/me/avatar',{method:'POST',body:fd});
    delete state.userCache[Number(state.me?.id)]; toast('Фото обновлено'); render();
  }catch(e){toast(e.message);}finally{input.value='';input.disabled=false;state.avatarBusy=false;}
}
async function deleteAvatar(){
  if(!confirm(t('Удалить фото профиля?'))) return;
  try{ state.me=await api('/users/me/avatar',{method:'DELETE'}); delete state.userCache[Number(state.me?.id)]; toast('Фото удалено'); render(); }
  catch(e){ toast(e.message); }
}

/* ---------- Client: my projects (GET /projects/mine, PATCH, cancel) ---------- */
async function loadMyProjects(){
  if(roleOf()!=='CLIENT'){ state.myProjects=[]; return; }
  try{ state.myProjects=(await api('/projects/mine?page=0&size=100'))?.content||[]; }catch(_){ state.myProjects=[]; }
}
function myProjectsSection(){
  if(roleOf()==='CLIENT'){
    return `<section class="list card"><div class="row"><h2>Мои проекты</h2><button class="btn primary" data-on-click="openProjectModal()">+ Создать проект</button></div>${state.myProjects.length?state.myProjects.map(p=>`<div class="listitem"><div><b data-user-content>${escapeHtml(p.title)}</b><div class="muted">${escapeHtml(categoryName(p.categoryId))} · ${money(p.budgetMin,p.budgetMax)}</div></div><div class="row" style="gap:8px">${statusTag(p.status)}<button class="btn" data-on-click="nav('project-${Number(p.id)}')">Открыть</button>${p.status==='CREATED'?`<button class="btn ghost" data-on-click="openEditProject(${Number(p.id)})">Изменить</button><button class="btn ghost" data-on-click="cancelProject(${Number(p.id)})">Отменить</button>`:''}</div></div>`).join(''):'<div class="empty">У вас пока нет проектов.</div>'}</section>`;
  }
  return `<section class="list card"><div class="row"><h2>Открытые проекты</h2><button class="btn" data-on-click="nav('projects')">Открыть marketplace</button></div>${state.projects.slice(0,8).map(p=>`<div class="listitem"><div><b data-user-content>${escapeHtml(p.title)}</b><div class="muted">${escapeHtml(categoryName(p.categoryId))}</div></div><button class="btn" data-on-click="nav('project-${Number(p.id)}')">Открыть</button></div>`).join('')||'<div class="empty">Нет проектов.</div>'}</section>`;
}
function findProject(id){ return [...state.myProjects,...state.projects].find(x=>Number(x.id)===Number(id)); }
function openEditProject(id){
  const p=findProject(id); if(!p){toast('Проект не найден');return;}
  const cats=flattenCategories(state.categories);
  const dl=p.deadline?new Date(p.deadline):null;
  const dlv=dl?new Date(dl.getTime()-dl.getTimezoneOffset()*60000).toISOString().slice(0,16):'';
  openModal('Изменить проект',`<div class="field"><label>Название</label><input id="editTitle" maxlength="255" value="${escapeHtml(p.title||'')}"></div><div class="field"><label>Категория</label><select id="editCat">${cats.map(c=>`<option value="${c.id}" ${Number(c.id)===Number(p.categoryId)?'selected':''}>${escapeHtml(c.name)}</option>`).join('')}</select></div><div class="field"><label>Описание</label><textarea id="editDesc" rows="4">${escapeHtml(p.description||'')}</textarea></div><div class="row"><div class="field" style="flex:1"><label>От, TJS</label><input id="editMin" type="number" min="0" value="${p.budgetMin??''}"></div><div class="field" style="flex:1"><label>До, TJS</label><input id="editMax" type="number" min="0" value="${p.budgetMax??''}"></div></div><div class="field"><label>Дедлайн</label><input id="editDeadline" type="datetime-local" value="${dlv}"></div><button class="btn primary" style="width:100%" data-on-click="saveProject(${Number(id)})">Сохранить</button>`);
}
async function saveProject(id){
  const body={title:document.querySelector('#editTitle').value.trim(),description:document.querySelector('#editDesc').value.trim(),categoryId:Number(document.querySelector('#editCat').value)};
  const mn=document.querySelector('#editMin').value, mx=document.querySelector('#editMax').value, dl=document.querySelector('#editDeadline').value;
  if(mn!=='') body.budgetMin=Number(mn); if(mx!=='') body.budgetMax=Number(mx); if(dl) body.deadline=new Date(dl).toISOString();
  if(body.title.length<5){toast('Название: минимум 5 символов');return;}
  if(body.description.length<20){toast('Описание: минимум 20 символов');return;}
  if(body.budgetMin!=null && body.budgetMax!=null && body.budgetMin>body.budgetMax){toast('Минимальный бюджет больше максимального');return;}
  try{ await api(`/projects/${id}`,{method:'PATCH',body}); closeModal(); toast('Проект обновлён'); await Promise.all([loadPublicData(),loadMyProjects()]); render(); }
  catch(e){ toast(e.message); }
}
async function cancelProject(id){
  if(!confirm(t('Отменить проект? Это действие нельзя отменить.'))) return;
  try{ await api(`/projects/${id}/cancel`,{method:'POST'}); toast('Проект отменён'); await Promise.all([loadPublicData(),loadMyProjects()]); render(); }
  catch(e){ toast(e.message); }
}

/* ---------- Reports: see js/reports.js (Stage 4) ---------- */

/* ---------- Contracts & work submissions ---------- */
const PROJECT_STATUS={CREATED:'Открыт',IN_PROGRESS:'В работе',UNDER_REVIEW:'На проверке',COMPLETED:'Завершён',CANCELLED:'Отменён'};
const CONTRACT_STATUS={IN_PROGRESS:'В работе',UNDER_REVIEW:'На проверке',COMPLETED:'Завершена',CANCELLED:'Отменена'};
const SUBMISSION_STATUS={PENDING_REVIEW:'Ожидает проверки',ACCEPTED:'Принята',CHANGES_REQUESTED:'Нужны правки'};
async function contractPage(id){
  if(!state.accessToken) return auth('login');
  let c;
  try{ c=await api(`/contracts/${id}`); }catch(e){ return `<div class="page"><div class="container empty card">${escapeHtml(e.message)}</div></div>`; }
  let subs=[], milestones=[], history=[];
  await Promise.all([
    api(`/contracts/${id}/submissions?page=0&size=50`).then(r=>{subs=r?.content||[];}).catch(()=>{}),
    api(`/contracts/${id}/milestones`).then(r=>{milestones=Array.isArray(r)?r:[];}).catch(()=>{}),
    api(`/contracts/${id}/history`).then(r=>{history=Array.isArray(r)?r:[];}).catch(()=>{})
  ]);
  const me=Number(state.me?.id), isClient=Number(c.clientId)===me, isFreelancer=Number(c.freelancerId)===me;
  const otherId=isClient?c.freelancerId:c.clientId; await getPublicUser(otherId);
  let project=findProject(c.projectId); if(!project){ try{ project=await api(`/projects/${c.projectId}`,{},false); }catch(_){} }
  const pending=subs.find(s=>s.status==='PENDING_REVIEW');
  const canSubmit=isFreelancer && c.status==='IN_PROGRESS' && !pending;
  const subHtml=subs.length?subs.map(s=>`<div class="listitem submission"><div style="flex:1"><div class="row" style="justify-content:flex-start;gap:8px"><b>Версия ${s.versionNumber}</b>${statusTag(s.status)}<small class="muted">${fmtDate(s.submittedAt)}</small></div>
    <p data-user-content style="white-space:pre-line">${escapeHtml(s.description||'')}</p>
    ${(s.attachments||[]).map(a=>a.type==='LINK'?`<div>🔗 <a href="${escapeHtml(safeHref(a.url))}" target="_blank" rel="noopener noreferrer nofollow" data-user-content>${escapeHtml(a.url||a.fileName||'')}</a></div>`:`<div>📄 <a href="#" data-on-click="downloadSubmissionFile(event,${Number(c.id)},${Number(s.id)},${Number(a.id)},decodeURIComponent('${encodeURIComponent(a.fileName||'file').replace(/'/g,'%27')}'))" data-user-content>${escapeHtml(a.fileName||'Файл')}</a> <small class="muted">${escapeHtml(formatFileSize(a.sizeBytes))}</small></div>`).join('')}
    ${s.reviewComment?`<div class="muted" style="margin-top:6px"><b>Комментарий заказчика:</b> <span data-user-content>${escapeHtml(s.reviewComment)}</span></div>`:''}
    ${isClient && s.status==='PENDING_REVIEW'?`<div class="row" style="justify-content:flex-start;gap:8px;margin-top:10px"><button class="btn primary" data-on-click="acceptSubmission(${Number(c.id)},${Number(s.id)})">Принять работу</button><button class="btn ghost" data-on-click="openChangesModal(${Number(c.id)},${Number(s.id)})">Запросить правки</button></div>`:''}
  </div></div>`).join(''):'<div class="empty">Работа ещё не сдавалась.</div>';
  const form=canSubmit?`<section class="card" style="padding:22px;margin-top:18px"><h3>Сдать работу</h3>
    <div class="field"><label>Описание результата</label><textarea id="subDesc" rows="4" maxlength="5000" placeholder="Что сделано, как проверить"></textarea></div>
    <div class="field"><label>Ссылки (до 5, по одной в строке)</label><textarea id="subLinks" rows="2" placeholder="https://..."></textarea></div>
    <div class="field"><label>Файлы (до 10)</label><input id="subFiles" type="file" multiple></div>
    <button class="btn primary" id="subBtn" data-on-click="submitWork(${Number(c.id)})">Отправить на проверку</button></section>`:'';
  return `<div class="page"><div class="container"><button class="btn" data-on-click="nav('orders')">← К сделкам</button>
  <div class="detail" style="margin-top:18px"><main class="detail-main card"><div class="eyebrow">Сделка #${Number(c.id)}</div><h1 data-user-content>${escapeHtml(project?.title||`Проект #${c.projectId}`)}</h1>
    <p>${statusTag(c.status)} <span class="muted">${escapeHtml(CONTRACT_STATUS[c.status]||'')}</span></p>
    ${milestonesHtml(c,milestones,isClient,isFreelancer)}
    <div class="divider"></div><h3>История сдачи работы</h3>${subHtml}${historyHtml(history)}</main>
  <aside class="detail-side card"><div class="muted">Сумма</div><h2>${money(c.amount)}</h2><div class="divider"></div>
    <p class="muted">${isClient?'Фрилансер':'Заказчик'}: ${userLink(otherId)}<br>Начата: ${fmtDate(c.startedAt)}<br>${c.completedAt?`Завершена: ${fmtDate(c.completedAt)}`:''}</p>
    <button class="btn" style="width:100%" data-on-click="nav('project-${Number(c.projectId)}')">Открыть проект</button>
  </aside></div>${form}</div></div>`;
}
function safeHref(u){ return /^https?:\/\//i.test(String(u||''))?String(u):'#'; }
async function submitWork(contractId){
  const description=document.querySelector('#subDesc').value.trim();
  const links=document.querySelector('#subLinks').value.split('\n').map(x=>x.trim()).filter(Boolean);
  const files=[...(document.querySelector('#subFiles').files||[])];
  if(!description){toast('Опишите результат работы');return;}
  if(links.length>5){toast('Не более 5 ссылок');return;}
  if(links.some(l=>!/^https?:\/\//i.test(l))){toast('Ссылки должны начинаться с http:// или https://');return;}
  if(files.length>10){toast('Не более 10 файлов');return;}
  const btn=document.querySelector('#subBtn'); if(btn) btn.disabled=true;
  try{
    const attachments=[];
    for(const f of files){ const fd=new FormData(); fd.append('file',f,f.name); const up=await api('/files/upload',{method:'POST',body:fd}); attachments.push({key:up.key,fileName:up.originalFilename||f.name}); }
    await api(`/contracts/${contractId}/submissions`,{method:'POST',body:{description,links,attachments}});
    toast('Работа отправлена на проверку'); await loadPrivateData(); render();
  }catch(e){ toast(e.message); } finally{ if(btn) btn.disabled=false; }
}
async function acceptSubmission(contractId,submissionId){
  const comment=prompt(t('Комментарий (необязательно)'))||'';
  try{ await api(`/contracts/${contractId}/submissions/${submissionId}/accept`,{method:'POST',body:comment.trim()?{comment:comment.trim()}:{}}); toast('Работа принята, сделка завершена'); await loadPrivateData(); render(); }
  catch(e){ toast(e.message); }
}
function openChangesModal(contractId,submissionId){
  openModal('Запросить правки',`<div class="field"><label>Что нужно исправить</label><textarea id="changesComment" rows="4" maxlength="2000"></textarea></div><button class="btn primary" style="width:100%" data-on-click="requestChanges(${contractId},${submissionId})">Отправить</button>`);
}
async function requestChanges(contractId,submissionId){
  const comment=document.querySelector('#changesComment').value.trim();
  if(!comment){toast('Опишите, что нужно исправить');return;}
  try{ await api(`/contracts/${contractId}/submissions/${submissionId}/request-changes`,{method:'POST',body:{comment}}); closeModal(); toast('Запрос на правки отправлен'); await loadPrivateData(); render(); }
  catch(e){ toast(e.message); }
}
async function downloadSubmissionFile(event,contractId,submissionId,attachmentId,name){
  event.preventDefault();
  try{await apiDownload(`/contracts/${contractId}/submissions/${submissionId}/attachments/${attachmentId}`,name);}catch(e){toast(e.message);}
}

/* ---------- ADMIN panel (matches TajFreelance Backend Admin API) ----------
   Endpoints used — all ADMIN-only on the backend:
   GET  /admin/overview                       counters
   GET  /admin/users?search&status&page&size  list (search = email/phone substring)
   PATCH /admin/users/{id}/status {status}    ACTIVE | BLOCKED
   GET  /admin/reports?page&size, PATCH /admin/reports/{id}/status?status=
   POST /admin/contracts/{id}/cancel {reason}
   GET  /categories, POST /categories {name,parentId}                       */
const ADMIN_PAGES=['admin','admin-users','admin-categories','admin-reports','admin-skills','admin-sanctions','admin-identity','admin-vip'];
function adminFilters(){ return state.admin.filters; }
function adminPager(cur,total,fn){ return total>1?`<div class="row" style="justify-content:center;gap:8px;margin-top:14px"><button class="btn" ${cur<=0?'disabled':''} data-on-click="${fn}(${cur-1})">←</button><span class="muted">${cur+1} / ${total}</span><button class="btn" ${cur+1>=total?'disabled':''} data-on-click="${fn}(${cur+1})">→</button></div>`:''; }
async function adminPage(){
  if(!isAdmin()) return `<section class="card empty">Доступ только для администратора.</section>`;
  if(/^admin-user-\d+$/.test(state.page)) return adminUserDetailsPage(Number(state.page.slice(11)));
  if(state.page==='admin-skills') return adminSkillsPage();
  if(state.page==='admin-users') return adminUsersPage();
  if(state.page==='admin-categories') return adminCategoriesPage();
  if(state.page==='admin-reports') return adminReportsPage();
  if(state.page==='admin-sanctions') return adminSanctionsPage();
  if(state.page==='admin-identity') return adminIdentityQueuePage();
  if(state.page==='admin-vip') return adminVipPage();
  if(/^admin-identity-user-\d+$/.test(state.page)) return adminIdentityUserPage(Number(state.page.slice(20)));
  if(/^admin-identity-\d+$/.test(state.page)) return adminIdentityDetailPage(Number(state.page.slice(15)));
  if(/^admin-report-\d+$/.test(state.page)) return adminReportDetailsPage(Number(state.page.slice(13)));
  if(state.page==='admin') return adminOverviewPage();
  let o={}; try{ o=await api('/admin/overview')||{}; }catch(e){ toast(e.message); }
  const labels={totalUsers:'Всего пользователей',active:'Активные',blocked:'Заблокированные',pending:'Ожидают',clients:'Заказчики',freelancers:'Фрилансеры',admins:'Администраторы'};
  const order=['totalUsers','active','blocked','pending','clients','freelancers','admins'];
  const entries=Object.entries(o).sort((a,b)=>order.indexOf(a[0])-order.indexOf(b[0]));
  return `<div class="dashcards">${entries.map(([k,v])=>`<div class="stat dashcard"><strong>${Number(v)}</strong><div class="muted">${escapeHtml(labels[k]||k)}</div></div>`).join('')||'<div class="empty card">Нет данных</div>'}</div>
  <div class="row" style="justify-content:flex-start;gap:8px;margin-top:18px;flex-wrap:wrap"><button class="btn primary" data-on-click="nav('admin-users')">Пользователи</button><button class="btn" data-on-click="nav('admin-skills')">Навыки</button><button class="btn" data-on-click="nav('admin-categories')">Категории</button><button class="btn" data-on-click="nav('admin-reports')">Жалобы и сделки</button></div>`;
}
async function adminUsersPage(){
  const f=adminFilters();
  let page={content:[],totalPages:0,totalElements:0,number:0};
  try{ page=await api('/admin/users'+qs({...f,page:state.admin.page,size:20}))||page; }
  catch(e){ toast(e.message); }
  const cur=Number(page.number ?? page.page ?? state.admin.page), total=Number(page.totalPages||0);
  const myId=Number(state.me?.id);
  const action=u=>{
    if(Number(u.id)===myId) return '<span class="muted">Это вы</span>';
    if(u.role==='ADMIN') return '<span class="muted">Админ</span>';
    return u.status==='BLOCKED'
      ? `<button class="btn primary" data-on-click="adminSetStatus(${Number(u.id)},'ACTIVE')">Разблокировать</button>`
      : `<button class="btn danger" data-on-click="adminSetStatus(${Number(u.id)},'BLOCKED')">Заблокировать</button>`;
  };
  return `<section class="card" style="padding:20px"><form class="admin-filters" data-on-submit="applyAdminFilters(event)">
    <div class="field" style="grid-column:span 2"><label>Поиск</label><input id="afSearch" maxlength="100" value="${escapeHtml(f.search||'')}" placeholder="имя, email или телефон"></div>
    <div class="field"><label>Статус</label><select id="afStatus">${[['','Все'],['ACTIVE','Активные'],['BLOCKED','Заблокированные'],['PENDING','Ожидают']].map(([v,l])=>`<option value="${v}" ${String(f.status||'')===v?'selected':''}>${l}</option>`).join('')}</select></div>
    ${['id','name','email','phone'].map(k=>`<div class="field"><label>${{id:'ID',name:'Имя',email:'Email',phone:'Телефон'}[k]}</label><input id="af${k}" ${k==='id'?'type="number" min="1"':'maxlength="100"'} value="${escapeHtml(f[k]||'')}"></div>`).join('')}
    <div class="field"><label>Роль</label><select id="afrole">${['','CLIENT','FREELANCER','ADMIN'].map(v=>`<option value="${v}" ${f.role===v?'selected':''}>${v||'Все'}</option>`).join('')}</select></div>
    ${['emailVerified','phoneVerified'].map(k=>`<div class="field"><label>${k==='emailVerified'?'Email подтверждён':'Телефон подтверждён'}</label><select id="af${k}">${[['','Все'],['true','Да'],['false','Нет']].map(([v,l])=>`<option value="${v}" ${String(f[k]??'')===v?'selected':''}>${l}</option>`).join('')}</select></div>`).join('')}
    ${['createdAtFrom','createdAtTo'].map(k=>`<div class="field"><label>${k==='createdAtFrom'?'Создан с':'Создан до'}</label><input id="af${k}" type="datetime-local" value="${escapeHtml(f[k]?new Date(new Date(f[k]).getTime()-new Date(f[k]).getTimezoneOffset()*60000).toISOString().slice(0,16):'')}"></div>`).join('')}
    <div class="field"><label>Сортировка</label><select id="afsort">${['createdAt','id','email','phone','role','status'].map(v=>`<option value="${v}" ${(f.sort||'createdAt')===v?'selected':''}>${v}</option>`).join('')}</select></div>
    <div class="field"><label>Порядок</label><select id="afdirection"><option value="DESC" ${f.direction!=='ASC'?'selected':''}>По убыванию</option><option value="ASC" ${f.direction==='ASC'?'selected':''}>По возрастанию</option></select></div>
    <div class="row" style="gap:8px;align-items:flex-end;justify-content:flex-start"><button class="btn primary">Найти</button><button type="button" class="btn ghost" data-on-click="resetAdminFilters()">Сбросить</button></div>
  </form></section>
  <section class="list card" style="margin-top:18px"><div class="row"><h2>Найдено: ${Number(page.totalElements||0)}</h2><small class="muted">${escapeHtml(f.sort||'createdAt')} · ${escapeHtml(f.direction||'DESC')}</small></div>
  <div class="table-wrap"><table class="admin-table"><thead><tr><th>ID</th><th>Email</th><th>Телефон</th><th>Роль</th><th>Статус</th><th>Создан</th><th></th></tr></thead><tbody>
  ${(page.content||[]).map(u=>`<tr><td>${Number(u.id)} <button class="btn ghost" data-on-click="nav('admin-user-${Number(u.id)}')">Карточка</button></td><td>${escapeHtml(u.email||'—')}</td><td>${escapeHtml(u.phone||'—')}</td><td>${escapeHtml(u.role)}</td><td>${statusTag(u.status)}</td><td>${fmtDate(u.createdAt)}</td><td>${action(u)}</td></tr>`).join('')||'<tr><td colspan="7" class="muted">Ничего не найдено</td></tr>'}
  </tbody></table></div>
  ${adminPager(cur,total,'adminGoPage')}
  <p class="muted" style="margin-top:12px">При блокировке все сессии пользователя завершаются сразу. После разблокировки он входит заново.</p>
  </section>`;
}
function applyAdminFilters(e){
  e.preventDefault();
  const v=id=>document.querySelector('#'+id)?.value.trim()||'';
  state.admin.filters={search:v('afSearch'),status:v('afStatus')};
  for(const k of ['id','name','email','phone','role','emailVerified','phoneVerified','sort','direction']) state.admin.filters[k]=v('af'+k);
  for(const k of ['createdAtFrom','createdAtTo']){const d=v('af'+k); if(d) state.admin.filters[k]=new Date(d).toISOString();}
  if(state.admin.filters.createdAtFrom && state.admin.filters.createdAtTo && state.admin.filters.createdAtFrom>state.admin.filters.createdAtTo){toast('Начальная дата позже конечной');return;}
  state.admin.page=0; render();
}
function resetAdminFilters(){ state.admin.filters={}; state.admin.page=0; render(); }
function adminGoPage(p){ state.admin.page=Math.max(0,p); render(); }
async function adminSetStatus(id,status){
  if(status==='BLOCKED' && !confirm(t('Заблокировать пользователя? Все его сессии будут завершены.'))) return;
  const reason=prompt(t('Причина изменения статуса (до 500 символов, необязательно)'));
  if(reason===null) return;
  if(reason.length>500){toast('Причина: до 500 символов');return;}
  try{
    await api(`/admin/users/${Number(id)}/status`,{method:'PATCH',body:{status,reason:reason.trim()||null}});
    delete state.userCache[Number(id)];
    toast(status==='BLOCKED'?'Пользователь заблокирован':'Пользователь разблокирован');
    render();
  }catch(e){ toast(e.status===403?'Этого пользователя нельзя изменить':e.message); }
}
async function adminCancelContract(){
  const id=Number(document.querySelector('#cancelContractId').value), reason=document.querySelector('#cancelContractReason').value.trim();
  if(!id||!reason){toast('Укажите ID сделки и причину');return;}
  if(!confirm(t('Отменить сделку?'))) return;
  try{ await api(`/admin/contracts/${id}/cancel`,{method:'POST',body:{reason}}); toast('Сделка отменена'); }
  catch(e){ toast(e.status===409?'Эту сделку уже нельзя отменить':e.message); }
}


/* Complete administrative account card and paginated audit trail. */
async function adminUserDetailsPage(id){
  let u,h;
  try{[u,h]=await Promise.all([api(`/admin/users/${id}`),api(`/admin/users/${id}/status-history`+qs({page:state.admin.historyPage,size:20,direction:'DESC'}))]);}
  catch(e){return `<div class="empty card">${escapeHtml(e.message)}</div>`;}
  const activityNames={projectsAsClient:'Проекты заказчика',proposalsAsFreelancer:'Отклики',contractsAsClient:'Сделки заказчика',contractsAsFreelancer:'Сделки фрилансера',activeContracts:'Активные сделки',activeRefreshSessions:'Активные сессии'};
  return `<button class="btn" data-on-click="nav('admin-users')">← Пользователи</button><section class="card" style="padding:22px;margin-top:18px">
    <div class="profile-head">${renderAvatar(u.name||'?',u.avatar,'avatar avatar-xl')}<div><h2 data-user-content>${escapeHtml(u.name||'—')}</h2><p>#${Number(u.id)} · ${escapeHtml(u.role)} · ${statusTag(u.status)}</p></div></div>
    <p>Email: ${escapeHtml(u.email||'—')} · ${u.emailVerifiedAt?'Подтверждён':'Не подтверждён'}</p><p>Телефон: ${escapeHtml(u.phone||'—')} · ${u.phoneVerifiedAt?'Подтверждён':'Не подтверждён'}</p>
    <p data-user-content>${escapeHtml(u.city||'—')}</p><p data-user-content style="white-space:pre-line">${escapeHtml(u.bio||'')}</p>
    <p>⭐ ${Number(u.rating||0)} · ${Number(u.completedOrders||0)} завершённых заказов</p><p>${(u.skills||[]).map(s=>`<span class="tag" data-user-content>${escapeHtml(s.name)} ${s.active?'':'(неактивен)'}</span>`).join(' ')}</p><p>Создан: ${fmtDate(u.createdAt)}</p>
    ${u.role!=='ADMIN'?`<p><button class="btn ghost" data-on-click="nav('admin-identity-user-${Number(u.id)}')">Верификация личности</button></p>`:''}
    ${Number(u.id)!==Number(state.me?.id) && u.role!=='ADMIN'?`<button class="btn ${u.status==='BLOCKED'?'primary':'danger'}" data-on-click="adminSetStatus(${Number(u.id)},'${u.status==='BLOCKED'?'ACTIVE':'BLOCKED'}')">${u.status==='BLOCKED'?'Разблокировать':'Заблокировать'}</button>`:''}
    </section><div class="dashcards" style="margin-top:18px">${Object.entries(u.activity||{}).map(([k,v])=>`<div class="stat dashcard"><strong>${Number(v)}</strong><div>${escapeHtml(activityNames[k]||k)}</div></div>`).join('')}</div>
    <section class="list card" style="margin-top:18px"><h2>История статусов (${Number(h.totalElements||0)})</h2>${(h.content||[]).map(x=>`<div class="listitem"><div>${statusTag(x.previousStatus)} → ${statusTag(x.newStatus)}<p data-user-content>${escapeHtml(x.reason||'Без причины')}</p><small>Администратор #${Number(x.adminId)} · ${x.sessionsRevoked?'Сессии завершены':'Сессии не менялись'}</small></div><small>${fmtDate(x.createdAt)}</small></div>`).join('')||'<div class="empty">История пуста</div>'}${adminPager(Number(h.number||0),Number(h.totalPages||0),'adminHistoryGo')}</section>`;
}
function adminHistoryGo(p){state.admin.historyPage=Math.max(0,p);render();}
/* ---------- Stage 2: freelancer search (GET /freelancers) ---------- */
function pagerHtml(cur,total,fn){
  if(total<=1) return '';
  return `<div class="pager"><button class="btn" ${cur<=0?'disabled':''} data-on-click="${fn}(${cur-1})">← Назад</button><span class="muted">${cur+1} / ${total}</span><button class="btn" ${cur+1>=total?'disabled':''} data-on-click="${fn}(${cur+1})">Вперёд →</button></div>`;
}
function ratingStars(r){ const n=Math.round(Number(r)||0); return '★'.repeat(n)+'☆'.repeat(Math.max(0,5-n)); }
async function loadSkillCatalogQuiet(){
  const r=await api('/skills?page=0&size=100'); state.skills=Array.isArray(r)?r:(r?.content||[]);
}
/* ---------- Stage 2: own proposals history (GET /proposals/my) ---------- */
async function myProposalsPage(){
  const v=state.proposalsView;
  let page={content:[],totalPages:0,totalElements:0,page:0}, failed='';
  try{ page=await api('/proposals/my'+qs({status:v.status,page:v.page,size:20}))||page; }catch(e){ if(!e.stale) failed=e.message; }
  state.proposals=page.content||[];
  const rows=state.proposals.map(x=>`<div class="listitem"><div style="flex:1">
      <a href="#project-${Number(x.projectId)}"><b data-user-content>${escapeHtml(x.projectTitle||('#'+x.projectId))}</b></a>
      <div class="muted">${money(x.price)} · ${Number(x.deliveryDays)} <span>дней</span> · ${fmtDate(x.createdAt)}</div>
      <details style="margin-top:6px"><summary class="muted">Сопроводительное письмо</summary><p data-user-content style="white-space:pre-line">${escapeHtml(x.coverLetter||'')}</p></details>
      ${x.contractId?`<div style="margin-top:8px"><button class="btn primary" data-on-click="nav('contract-${Number(x.contractId)}')">Открыть сделку</button> ${statusTag(x.contractStatus)}</div>`:''}
      ${x.withdrawnAt?`<div class="muted" style="margin-top:6px">Отозван: ${fmtDate(x.withdrawnAt)}</div>`:''}
      <div class="row" style="justify-content:flex-start;gap:8px;margin-top:8px">
        ${x.canWithdraw?`<button class="btn ghost" data-on-click="withdrawProposal(${Number(x.id)})">Отозвать отклик</button>`:''}
        ${x.canResubmit?`<button class="btn" data-on-click="openProposal(${Number(x.projectId)})">Отправить снова</button>`:''}</div>
    </div><div style="text-align:right">${statusTag(x.status)}<div class="muted" style="margin-top:6px"><span>Проект</span>: ${escapeHtml(x.projectStatus||'')}</div></div></div>`).join('');
  return `<section class="list card"><div class="row"><h2>Мои отклики</h2>
    <select aria-label="Фильтр откликов" data-on-change="proposalsFilter(this.value)">${[['','Все отклики'],['PENDING','На рассмотрении'],['ACCEPTED','Принятые'],['REJECTED','Отклонённые'],['WITHDRAWN','Отозванные']].map(([s,l])=>`<option value="${s}" ${String(v.status||'')===s?'selected':''}>${l}</option>`).join('')}</select></div>
    ${failed?`<div class="empty">${escapeHtml(failed)}</div>`:(rows||'<div class="empty">Откликов пока нет.</div>')}
    ${pagerHtml(Number(page.page??0),Number(page.totalPages||0),'proposalsGoPage')}</section>`;
}
function proposalsFilter(s){ state.proposalsView={status:s,page:0}; render(); }
function proposalsGoPage(p){ state.proposalsView.page=Math.max(0,p); render(); }

/* ---------- Stage 2: public reviews (GET /users/{id}/reviews) ---------- */
/* =====================================================================
   Stage 3: notifications, chat sync, milestones, contract history, withdrawal
   ===================================================================== */

/* ---------- Notifications (REST /notifications + STOMP /user/queue/notifications) ---------- */
const NOTIFICATION_TEXT={
  NEW_PROPOSAL:'Новый отклик на ваш проект', PROPOSAL_ACCEPTED:'Ваш отклик принят', PROPOSAL_REJECTED:'Ваш отклик отклонён',
  PROPOSAL_WITHDRAWN:'Фрилансер отозвал отклик', PROPOSAL_RESUBMITTED:'Фрилансер повторно отправил отклик',
  NEW_CONTRACT:'Создан новый контракт', CONTRACT_CANCELLED:'Контракт отменён', WORK_SUBMITTED:'Работа сдана на проверку',
  WORK_RESUBMITTED:'Доработанная работа сдана на проверку', CHANGES_REQUESTED:'Заказчик запросил доработки',
  MILESTONE_CREATED:'Добавлен этап контракта', MILESTONE_STARTED:'Фрилансер начал этап', MILESTONE_COMPLETED:'Этап контракта принят',
  PROJECT_COMPLETED:'Проект завершён', PROJECT_CANCELLED:'Проект отменён', NEW_REVIEW:'Вы получили новый отзыв', NEW_MESSAGE:'Новое сообщение',
  REPORT_CREATED:'Жалоба успешно создана', REPORT_IN_REVIEW:'Жалоба принята на рассмотрение', REPORT_INFO_REQUESTED:'Запрошена дополнительная информация',
  REPORT_RESOLVED:'Рассмотрение завершено: жалоба удовлетворена', REPORT_REJECTED:'Рассмотрение завершено: жалоба отклонена', REPORT_CLOSED:'Жалоба закрыта',
  REPORT_ADMIN_RESPONSE:'Новый ответ администратора по жалобе', REPORT_ASSIGNED:'Вам назначена жалоба', REPORT_MODERATION_ACTION:'Применена мера модерации'
};
function notificationTitle(n){ return n?.title || NOTIFICATION_TEXT[String(n?.type||'').toUpperCase()] || String(n?.type||'Уведомление'); }
function isUnread(n){ return n && !n.read && !n.readAt; }
function unreadBadge(){ const n=Number(state.unreadCount)||0; return n>0?` <span class="badge-count" data-unread-badge>${n>99?'99+':n}</span>`:''; }
function updateUnreadBadges(){
  // Patch the counter in place so a live notification does not re-render (and reset) the page the user is on.
  document.querySelectorAll('[data-unread-badge]').forEach(el=>el.remove());
  const html=unreadBadge(); if(!html) return;
  document.querySelectorAll('.notif-bell, .sidebtn').forEach(b=>{ if(b.classList.contains('notif-bell') || /nav\('notifications'\)/.test(b.getAttribute('data-on-click')||'')) b.insertAdjacentHTML('beforeend',html); });
}
async function refreshUnreadCount(){
  if(!state.accessToken) return;
  try{ const r=await api('/notifications/unread/count'); state.unreadCount=Number(r?.unread)||0; }
  catch(e){ if(!e.stale) state.unreadCount=state.notifications.filter(isUnread).length; }
  updateUnreadBadges();
}
/** STOMP push: insert once (dedup by id), bump the counter, refresh data the notification is about. */
function onRealtimeNotification(n){
  if(!n || n.id==null) return;
  if(state.notifications.some(x=>Number(x.id)===Number(n.id))) return;
  state.notifications.unshift(n);
  if(isUnread(n)) state.unreadCount=(Number(state.unreadCount)||0)+1;
  updateUnreadBadges();
  const type=String(n.type||'').toUpperCase();
  if(type==='NEW_MESSAGE'){
    const p=notificationPayload(n);
    // The chat itself is the source of truth; when the conversation is open the message already arrived on its topic.
    if(state.page==='chat' && Number(p.conversationId)===Number(state.activeConversationId)) return;
    api('/conversations').then(list=>{ state.conversations=list||state.conversations; if(state.page==='chat') render(); }).catch(()=>{});
  }
  toast(notificationTitle(n));
  if(state.page==='notifications' || state.page==='dashboard') render();
  else if(/^contract-/.test(state.page) && /CONTRACT|MILESTONE|WORK_|CHANGES_/.test(type)) render();
  else if(/^REPORT_/.test(type) && (state.page==='reports' || state.page===`report-${Number(n.entityId)}` || state.page===`admin-report-${Number(n.entityId)}`)) render();
  else if(state.page==='orders' && /CONTRACT|PROPOSAL_ACCEPTED/.test(type)) loadPrivateData().then(render);
  if(/^IDENTITY_/.test(type)){
    // The badge on the own profile comes from GET /users/me; refresh it and the verification pages.
    api('/users/me').then(me=>{ if(me) state.me=me; if(['identity','admin-identity'].includes(state.page)||/^admin-identity-/.test(state.page)) render(); }).catch(()=>{});
  }
}
function notificationTarget(n){
  const p=notificationPayload(n), id=Number(n.entityId)||null, type=String(n.entityType||'').toUpperCase();
  if(type==='REPORT' && id) return String(n.type||'').toUpperCase()==='REPORT_ASSIGNED'?`admin-report-${id}`:`report-${id}`;
  if(type==='IDENTITY') return String(n.type||'').toUpperCase()==='IDENTITY_VERIFICATION_REQUESTED'&&id?`admin-identity-${id}`:'identity';
  if(type==='PROJECT' && id) return `project-${id}`;
  if(type==='PROPOSAL' && p.projectId) return `project-${Number(p.projectId)}`;
  if(type==='CONTRACT' && id) return `contract-${id}`;
  if(type==='SUBMISSION' && p.contractId) return `contract-${Number(p.contractId)}`;
  if(type==='CONVERSATION' && id) return 'chat';
  if(p.contractId) return `contract-${Number(p.contractId)}`;
  if(p.projectId) return `project-${Number(p.projectId)}`;
  return null;
}
function notificationSummary(n){
  const p=notificationPayload(n), parts=[];
  if(p.title && p.title!==notificationTitle(n)) parts.push(escapeHtml(p.title));
  if(p.reportId) parts.push(`Жалоба #${Number(p.reportId)}`);
  if(p.message) parts.push(`<span data-user-content>${escapeHtml(String(p.message).slice(0,200))}</span>`);
  if(p.projectId) parts.push(`Проект #${Number(p.projectId)}`);
  if(p.contractId) parts.push(`Сделка #${Number(p.contractId)}`);
  if(p.freelancerId) parts.push(`Фрилансер #${Number(p.freelancerId)}`);
  if(p.preview) parts.push(escapeHtml(String(p.preview).slice(0,120)));
  return parts.join(' · ');
}
function notificationsSection(){
  const list=state.notifications;
  const unread=Number(state.unreadCount)||0;
  return `<section class="list card"><div class="row"><h2>Уведомления ${unread?`<span class="badge-count">${unread}</span>`:''}</h2>
    <button class="btn" ${unread?'':'disabled'} data-on-click="markAllNotificationsRead()">Отметить все как прочитанные</button></div>
    ${list.length?list.map(x=>{const p=notificationPayload(x);const isProposal=String(x.type).toUpperCase()==='NEW_PROPOSAL' && p.projectId && p.freelancerId;
      return `<div class="listitem notification ${isUnread(x)?'unread':''}"><div style="flex:1;cursor:pointer" data-on-click="openNotification(${Number(x.id)})">
        <b>${isUnread(x)?'● ':''}${escapeHtml(notificationTitle(x))}</b><div class="muted">${notificationSummary(x)}</div></div>
        <div style="text-align:right"><small class="muted">${fmtDate(x.createdAt)}</small>
        <div class="row" style="gap:6px;justify-content:flex-end;margin-top:6px">${isProposal?`<button class="btn" data-on-click="openNotificationChat(${Number(x.id)})">Чат</button>`:''}
        ${isUnread(x)?`<button class="btn ghost" data-on-click="markNotificationRead(${Number(x.id)})">Прочитано</button>`:''}</div></div></div>`;}).join(''):'<div class="empty">Уведомлений нет.</div>'}</section>`;
}
async function markNotificationRead(id, silent){
  const n=state.notifications.find(x=>Number(x.id)===Number(id));
  try{
    const updated=await api(`/notifications/${Number(id)}/read`,{method:'PATCH'});
    if(n){ const was=isUnread(n); Object.assign(n,updated||{read:true,readAt:new Date().toISOString()}); if(was) state.unreadCount=Math.max(0,(Number(state.unreadCount)||0)-1); }
    await refreshUnreadCount();
    if(!silent) render();
  }catch(e){ toast(e.message); }
}
async function markAllNotificationsRead(){
  try{
    await api('/notifications/read-all',{method:'PATCH'});
    const now=new Date().toISOString();
    state.notifications.forEach(n=>{ if(isUnread(n)){ n.read=true; n.readAt=now; } });
    state.unreadCount=0; await refreshUnreadCount(); render();
  }catch(e){ toast(e.message); }
}
/** Details modal: GET /notifications/{id} (ownership enforced by the backend), marks it read, offers navigation. */
async function openNotification(id){
  let n;
  try{ n=await api(`/notifications/${Number(id)}`); }catch(e){ toast(e.message); return; }
  if(isUnread(n)) await markNotificationRead(id,true);
  const target=notificationTarget(n);
  openModal(escapeHtml(notificationTitle(n)),`<p class="muted">${fmtDate(n.createdAt)} · ${escapeHtml(n.priority||'')}</p>
    <p>${notificationSummary(n)||'—'}</p>
    ${target?`<button class="btn primary" data-on-click="closeModal();${target==='chat'?`state.activeConversationId=${Number(n.entityId)};state.messages=[];`:''}nav('${target==='chat'?`chat?c=${Number(n.entityId)}`:target}')">Открыть</button>`:''}`);
  if(state.page==='notifications') render();
}

/* ---------- Chat synchronisation ---------- */
function wsReconnectDelay(attempt){ const base=Math.min(30000,1000*Math.pow(2,Math.max(0,attempt))); return Math.round(base*(0.8+Math.random()*0.4)); }
/** Merge messages by id and keep chronological order. Returns true when anything new was added (duplicate prevention). */
function mergeMessages(list){
  let added=false;
  const ids=new Set(state.messages.map(m=>Number(m.id)));
  (list||[]).forEach(m=>{
    if(!m || m.id==null || ids.has(Number(m.id))) return;
    if(state.activeConversationId && m.conversationId && Number(m.conversationId)!==Number(state.activeConversationId)) return;
    ids.add(Number(m.id)); state.messages.push(m); added=true;
  });
  if(added) state.messages.sort((a,b)=>(new Date(a.createdAt||0)-new Date(b.createdAt||0))||(Number(a.id)-Number(b.id)));
  return added;
}
function touchConversation(cid,msg){
  const c=state.conversations.find(x=>Number(x.id)===Number(cid));
  if(c && msg){ c.lastMessage=msg.body; c.lastMessageAt=msg.createdAt; }
}
/** After a reconnect: re-read the open conversation, the conversation list and notifications that arrived offline. */
async function resyncAfterReconnect(){
  if(!state.accessToken) return;
  try{
    const cid=Number(state.activeConversationId);
    const [msgs,convs,notifs]=await Promise.all([
      cid?api(`/conversations/${cid}/messages?page=0&size=50`):Promise.resolve(null),
      api('/conversations'),
      api('/notifications?page=0&size=50')
    ]);
    const changed=msgs?mergeMessages((msgs.content||[]).slice().reverse()):false;
    if(Array.isArray(convs)) state.conversations=convs;
    if(notifs?.content) state.notifications=notifs.content;
    await refreshUnreadCount();
    if(changed || ['chat','notifications'].includes(state.page)) render();
  }catch(e){ if(!e.stale) console.warn('resync failed',e.message); }
}

/* ---------- Proposal withdrawal (POST /proposals/{id}/withdraw) ---------- */
async function withdrawProposal(id){
  if(!confirm(t('Отозвать отклик? Заказчик больше не увидит его в списке активных откликов.'))) return;
  try{ await api(`/proposals/${Number(id)}/withdraw`,{method:'POST'}); toast('Отклик отозван'); await loadPublicData(); render(); }
  catch(e){ toast(e.message); }
}

/* ---------- Contract milestones + history ---------- */
const MILESTONE_STATUS={PENDING:'Ожидает',IN_PROGRESS:'В работе',COMPLETED:'Принят'};
const HISTORY_TEXT={CONTRACT_CREATED:'Сделка создана',WORK_SUBMITTED:'Работа сдана',SUBMISSION_ACCEPTED:'Работа принята',CHANGES_REQUESTED:'Запрошены правки',
  MILESTONE_CREATED:'Добавлен этап',MILESTONE_STARTED:'Этап начат',MILESTONE_COMPLETED:'Этап принят',CONTRACT_COMPLETED:'Сделка завершена',CONTRACT_CANCELLED:'Сделка отменена'};
function contractIsActive(c){ return c && (c.status==='IN_PROGRESS' || c.status==='UNDER_REVIEW'); }
/** Mirrors the backend rules so only allowed buttons are shown; the backend re-checks every action. */
function milestoneActions(c,m,isClient,isFreelancer){
  if(!contractIsActive(c)) return [];
  const a=[];
  if(isFreelancer && m.status==='PENDING') a.push('start');
  if(isClient && m.status==='IN_PROGRESS') a.push('complete');
  if(isClient && m.status==='PENDING') a.push('delete');
  return a;
}
function milestonesHtml(c,milestones,isClient,isFreelancer){
  const planned=milestones.reduce((s,m)=>s+Number(m.amount||0),0);
  const rows=milestones.length?milestones.map(m=>{const acts=milestoneActions(c,m,isClient,isFreelancer);return `<div class="listitem"><div style="flex:1">
      <div class="row" style="justify-content:flex-start;gap:8px"><b data-user-content>${escapeHtml(m.title)}</b>${statusTag(m.status)}<small class="muted">${escapeHtml(MILESTONE_STATUS[m.status]||'')}</small></div>
      ${m.description?`<p data-user-content style="white-space:pre-line">${escapeHtml(m.description)}</p>`:''}
      <small class="muted">${money(m.amount)}${m.dueAt?` · срок: ${fmtDate(m.dueAt)}`:''}</small></div>
      <div class="row" style="gap:6px">${acts.includes('start')?`<button class="btn primary" data-on-click="milestoneAction(${Number(c.id)},${Number(m.id)},'start')">Начать</button>`:''}
      ${acts.includes('complete')?`<button class="btn primary" data-on-click="milestoneAction(${Number(c.id)},${Number(m.id)},'complete')">Принять этап</button>`:''}
      ${acts.includes('delete')?`<button class="btn ghost" data-on-click="deleteMilestone(${Number(c.id)},${Number(m.id)})">Удалить</button>`:''}</div></div>`;}).join(''):'<div class="empty">Этапы не добавлены.</div>';
  const form=isClient && contractIsActive(c)?`<details style="margin-top:12px"><summary class="btn">+ Добавить этап</summary><div style="margin-top:10px">
      <div class="field"><label>Название</label><input id="msTitle" maxlength="255"></div>
      <div class="field"><label>Описание</label><textarea id="msDesc" rows="2" maxlength="5000"></textarea></div>
      <div class="field"><label>Сумма (осталось распределить: ${money(Math.max(0,Number(c.amount)-planned))})</label><input id="msAmount" type="number" min="0.01" step="0.01"></div>
      <div class="field"><label>Срок (необязательно)</label><input id="msDue" type="date"></div>
      <button class="btn primary" data-on-click="createMilestone(${Number(c.id)})">Сохранить этап</button>
      <p class="muted"><small>Этапы — план работ. Оплата через платформу пока не поддерживается.</small></p></div></details>`:'';
  return `<div class="divider"></div><h3>Этапы</h3>${rows}${form}`;
}
function historyHtml(events){
  if(!events.length) return '';
  return `<div class="divider"></div><h3>История сделки</h3><div class="timeline">${events.map(e=>`<div class="listitem"><div style="flex:1"><b>${escapeHtml(HISTORY_TEXT[e.type]||e.type)}</b>${e.details?` <span class="muted" data-user-content>${escapeHtml(e.details)}</span>`:''}</div><small class="muted">${fmtDate(e.at)}</small></div>`).join('')}</div>`;
}
function validateMilestoneInput(title,amount,dueDate){
  if(!String(title||'').trim()) throw new Error('Укажите название этапа');
  if(String(title).trim().length>255) throw new Error('Название этапа: максимум 255 символов');
  const a=Number(amount); if(!Number.isFinite(a) || a<0.01) throw new Error('Сумма этапа должна быть больше 0');
  if(dueDate && new Date(dueDate+'T23:59:59')<new Date()) throw new Error('Срок этапа должен быть в будущем');
  return {title:String(title).trim(),amount:Math.round(a*100)/100,dueAt:dueDate?new Date(dueDate+'T23:59:59').toISOString():null};
}
async function createMilestone(contractId){
  try{
    const v=validateMilestoneInput(document.querySelector('#msTitle')?.value,document.querySelector('#msAmount')?.value,document.querySelector('#msDue')?.value);
    const description=document.querySelector('#msDesc')?.value.trim()||null;
    await api(`/contracts/${Number(contractId)}/milestones`,{method:'POST',body:{...v,description}});
    toast('Этап добавлен'); render();
  }catch(e){ toast(e.message); }
}
async function milestoneAction(contractId,milestoneId,action){
  if(!['start','complete'].includes(action)) return;
  try{ await api(`/contracts/${Number(contractId)}/milestones/${Number(milestoneId)}/${action}`,{method:'POST'}); toast(action==='start'?'Этап начат':'Этап принят'); render(); }
  catch(e){ toast(e.message); }
}
async function deleteMilestone(contractId,milestoneId){
  if(!confirm(t('Удалить этап?'))) return;
  try{ await api(`/contracts/${Number(contractId)}/milestones/${Number(milestoneId)}`,{method:'DELETE'}); toast('Этап удалён'); render(); }
  catch(e){ toast(e.message); }
}
