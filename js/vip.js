/* Stage 9 phase 2 — VIP membership (golden badge), user VIP card, admin VIP management.
   The backend is the only source of truth: a badge is drawn only for vip.active === true (or a backend boolean
   such as conversation.clientVip === true). VIP is never derived from identity verification and vice versa. */

const VIP_CROWN_SVG='<svg viewBox="0 0 24 24" aria-hidden="true" focusable="false"><path d="M3 8.5l4.2 3.3L12 5l4.8 6.8L21 8.5l-1.8 9.5H4.8z"/><path d="M5 20.5h14"/></svg>';
/** true only for an active VIP confirmed by the backend. Accepts {active:true} objects or plain booleans from DTOs. */
function isVipActive(v){ return v===true || (!!v && typeof v==='object' && v.active===true); }
/** Golden badge. `withLabel` = large pill for profile headers. Separate from identityBadge() (blue). */
function vipBadge(v, withLabel=false){
  if(!isVipActive(v)) return '';
  return withLabel
    ? `<span class="vip-badge vip-badge-labeled" title="VIP-участник TajFreelance">${VIP_CROWN_SVG}<span>VIP</span></span>`
    : `<span class="vip-badge" role="img" aria-label="VIP-участник" title="VIP-участник">${VIP_CROWN_SVG}<span>VIP</span></span>`;
}
function vipDaysLeft(expiresAt){
  if(!expiresAt) return null;
  return Math.max(0, Math.ceil((new Date(expiresAt).getTime()-Date.now())/86400000));
}
const VIP_STATUS_LABEL={ACTIVE:'Активен',EXPIRED:'Истёк',REVOKED:'Отозван',NONE:'Нет VIP'};
const VIP_TYPE_LABEL={CLIENT:'VIP заказчика',FREELANCER:'VIP фрилансера'};
function vipStatusTag(s){
  const v=String(s||'NONE').toUpperCase();
  const tone=v==='ACTIVE'?'vip-tone':v==='EXPIRED'?'warn':v==='REVOKED'?'danger':'';
  return `<span class="tag ${tone}">${escapeHtml(VIP_STATUS_LABEL[v]||v)}</span>`;
}

/* ---------- user dashboard card (GET /vip/me; fallback /users/me.vip) ---------- */
async function loadMyVip(){
  // GET /users/me already carries the owner VIP view (incl. expiresAt); GET /vip/me is used when it is absent.
  if(state.me && state.me.vip!==undefined){ state.myVip=state.me.vip; return state.myVip; }
  try{ state.myVip=await api('/vip/me'); }catch(e){ if(e.stale) throw e; state.myVip=null; }
  return state.myVip;
}
async function vipMembershipCard(){
  const role=roleOf(); if(role!=='CLIENT'&&role!=='FREELANCER') return '';
  const v=await loadMyVip();
  if(!isVipActive(v)){
    // GET /vip/me only reports the effective state; it does not reveal whether a past membership expired or was revoked.
    return `<section class="card vip-card vip-card-none" aria-label="VIP-статус"><div class="vip-card-icon">${VIP_CROWN_SVG}</div><div><h2>VIP-статус</h2>
      <p class="muted">Сейчас у вас нет активного VIP-статуса.</p>
      <p class="muted small">VIP-статус выдаётся администраторами TajFreelance. ${role==='FREELANCER'?'VIP-фрилансеры выше в поиске, их карточки выделены золотым значком.':'Свежие проекты VIP-заказчиков показываются выше и выделены золотой рамкой.'}</p></div></section>`;
  }
  const left=vipDaysLeft(v.expiresAt);
  return `<section class="card vip-card vip-card-active" aria-label="VIP-статус"><div class="vip-card-icon">${VIP_CROWN_SVG}</div><div class="vip-card-body">
    <div class="row"><h2>VIP-статус ${vipBadge(v)}</h2>${vipStatusTag('ACTIVE')}</div>
    <dl class="vip-facts"><div><dt>Тип</dt><dd>${escapeHtml(VIP_TYPE_LABEL[v.type]||v.type||'—')}</dd></div>
      <div><dt>Активирован</dt><dd>${v.grantedAt?fmtDay(v.grantedAt):'—'}</dd></div>
      <div><dt>Действует до</dt><dd>${v.expiresAt?fmtDay(v.expiresAt):'Бессрочно'}</dd></div>
      <div><dt>Осталось</dt><dd>${left==null?'∞':`${left} <span>дн.</span>`}</dd></div></dl>
    <p class="muted small">${role==='FREELANCER'?'Ваш профиль получает приоритет в поиске фрилансеров и золотое выделение.':'Ваши новые проекты показываются выше в ленте и выделены золотом.'}</p></div></section>`;
}

/* ---------- admin: VIP management (/admin/vip/*) ---------- */
function vipAdminState(){ return state.vipAdmin||(state.vipAdmin={q:'',type:'',status:'',expiring:'',sort:'grantedAt',direction:'desc',page:0}); }
async function adminVipPage(){
  if(!isAdmin()) return `<section class="card empty">Доступ только для администратора.</section>`;
  const f=vipAdminState();
  let stats=null, list={content:[],totalPages:0,totalElements:0}, failed='';
  try{
    [stats,list]=await Promise.all([api('/admin/vip/statistics'),api('/admin/vip/users'+qs({q:f.q,type:f.type,status:f.status,expiringWithinDays:f.expiring,sort:f.sort,direction:f.direction,page:f.page,size:20}))]);
  }catch(e){ if(e.stale) return ''; failed=e.message; }
  const s=stats||{};
  const total=Number(s.activeTotal||0)+Number(s.expiredTotal||0)+Number(s.revokedTotal||0);
  const card=(v,l,tone='')=>`<div class="stat dashcard ${tone}"><strong>${v??'—'}</strong><div class="muted">${l}</div></div>`;
  const sortBtn=(field,label)=>`<button type="button" class="th-sort ${f.sort===field?'active':''}" data-on-click="vipSort('${field}')">${label}${f.sort===field?(f.direction==='asc'?' ↑':' ↓'):''}</button>`;
  const rows=(list.content||[]).map(m=>{
    const eff=String(m.effectiveStatus||m.status||'').toUpperCase(); const left=eff==='ACTIVE'?vipDaysLeft(m.expiresAt):null;
    return `<tr><td><div class="vip-user">${renderAvatar(m.userName||'?',m.userAvatar,'avatar avatar-sm')}<div><b data-user-content>${escapeHtml(m.userName||'—')}</b>${eff==='ACTIVE'?vipBadge(true):''}<small class="muted">ID ${Number(m.userId)}</small></div></div></td>
      <td>${escapeHtml(roleLabel(m.type))}</td><td>${vipStatusTag(eff)}${!m.expiresAt&&eff==='ACTIVE'?' <span class="tag">Бессрочно</span>':''}</td>
      <td>${m.grantedAt?fmtDay(m.grantedAt):'—'}</td><td>${m.expiresAt?fmtDay(m.expiresAt):'—'}</td>
      <td>${eff==='ACTIVE'?(left==null?'∞':left):'—'}</td><td data-user-content>${escapeHtml(m.grantedByName||(m.grantedBy?`#${m.grantedBy}`:'—'))}</td>
      <td><div class="vip-actions">${eff==='ACTIVE'&&m.expiresAt?`<button class="btn small-btn" data-on-click="openVipGrantModal(${Number(m.userId)},'renew')">Продлить</button>`:''}${eff==='EXPIRED'?`<button class="btn small-btn" data-on-click="openVipGrantModal(${Number(m.userId)},'renew')">Возобновить</button>`:''}${eff==='REVOKED'?`<button class="btn small-btn" data-on-click="openVipGrantModal(${Number(m.userId)},'grant')">Выдать снова</button>`:''}${eff==='ACTIVE'?`<button class="btn small-btn danger-btn" data-on-click="openVipRevokeModal(${Number(m.userId)})">Отозвать</button>`:''}<button class="btn small-btn ghost" data-on-click="openVipHistory(${Number(m.userId)})">История</button><button class="btn small-btn ghost" data-on-click="nav('admin-user-${Number(m.userId)}')">Профиль</button></div></td></tr>`;
  }).join('');
  return `<section class="dashcards vip-stats" aria-label="Статистика VIP">${card(total,'Всего VIP-записей')}${card(s.activeTotal,'Активные VIP','vip-stat')}${card(s.expiredTotal,'Истёкшие')}${card(s.revokedTotal,'Отозванные')}${card(s.activeClients,'VIP-заказчики')}${card(s.activeFreelancers,'VIP-фрилансеры')}${card(s.expiringWithin7Days,'Истекают за 7 дней','warn-stat')}${card(s.permanentActive,'Бессрочные')}</section>
  <section class="card list"><div class="row"><h2>VIP-участники</h2><button class="btn primary" data-on-click="openVipGrantModal(null,'grant')">${VIP_CROWN_SVG.replace('<svg','<svg class="btn-ico"')} Выдать VIP</button></div>
    <form class="vip-filters" data-on-submit="event.preventDefault();vipFilter()">
      <input id="vipQ" placeholder="Поиск по имени" aria-label="Поиск по имени" value="${escapeHtml(f.q)}">
      <select id="vipType" aria-label="Роль"><option value="">Все роли</option><option value="CLIENT" ${f.type==='CLIENT'?'selected':''}>Заказчик</option><option value="FREELANCER" ${f.type==='FREELANCER'?'selected':''}>Фрилансер</option></select>
      <select id="vipStatus" aria-label="Статус"><option value="">Все статусы</option>${['ACTIVE','EXPIRED','REVOKED'].map(x=>`<option value="${x}" ${f.status===x?'selected':''}>${VIP_STATUS_LABEL[x]}</option>`).join('')}</select>
      <select id="vipExpiring" aria-label="Срок"><option value="">Любой срок</option>${[7,30,90].map(d=>`<option value="${d}" ${String(f.expiring)===String(d)?'selected':''}>Истекают за ${d} дн.</option>`).join('')}</select>
      <button class="btn" type="submit">Найти</button></form>
    ${failed?errorState(failed):''}
    <div class="table-wrap"><table class="table vip-table"><thead><tr><th>Пользователь</th><th>Роль</th><th>Статус</th><th>${sortBtn('grantedAt','Активирован')}</th><th>${sortBtn('expiresAt','Истекает')}</th><th>Осталось дн.</th><th>Выдал</th><th>Действия</th></tr></thead>
    <tbody>${rows||`<tr><td colspan="8" class="empty">Записей не найдено.</td></tr>`}</tbody></table></div>
    ${adminPager(Number(list.page??f.page),Number(list.totalPages||0),'vipPage')}<p class="muted small">Всего: ${Number(list.totalElements||0)}</p></section>`;
}
function vipFilter(){ const f=vipAdminState(); f.q=document.querySelector('#vipQ')?.value.trim()||''; f.type=document.querySelector('#vipType')?.value||''; f.status=document.querySelector('#vipStatus')?.value||''; f.expiring=document.querySelector('#vipExpiring')?.value||''; f.page=0; render(); }
function vipSort(field){ const f=vipAdminState(); if(f.sort===field) f.direction=f.direction==='asc'?'desc':'asc'; else {f.sort=field;f.direction='desc';} f.page=0; render(); }
function vipPage(p){ vipAdminState().page=Math.max(0,p); render(); }

async function vipLookupUser(){
  const id=Number(document.querySelector('#vipUserId')?.value); const out=document.querySelector('#vipUserPreview'); if(!out) return;
  if(!id){ out.innerHTML=''; return; }
  try{ const u=await api(`/admin/users/${id}`); const name=u?.name||u?.profile?.name||u?.email||`#${id}`; out.innerHTML=`<span class="tag">${escapeHtml(roleLabel(u?.role))}</span> <b data-user-content>${escapeHtml(name)}</b> <span class="muted">${escapeHtml(u?.status||'')}</span>`; }
  catch(e){ out.innerHTML=`<span class="field-error">${escapeHtml(t(e.status===404?'Пользователь не найден':e.message))}</span>`; }
}
function openVipGrantModal(userId, mode){
  const renew=mode==='renew'; const min=new Date(Date.now()+86400000).toISOString().slice(0,10);
  openModal(renew?'Продлить VIP':'Выдать VIP',`<form class="vip-form" data-on-submit="submitVipGrant(event,'${renew?'renew':'grant'}')">
    <div class="field"><label for="vipUserId">ID пользователя</label><input id="vipUserId" type="number" min="1" required value="${userId?Number(userId):''}" ${userId?'readonly':''} data-on-change="vipLookupUser()"><div id="vipUserPreview" class="muted small"></div></div>
    <fieldset class="field"><legend>Срок</legend>
      <label class="radio"><input type="radio" name="vipKind" value="temp" checked data-on-change="document.querySelector('#vipTempBox').hidden=false"> Временный</label>
      <label class="radio"><input type="radio" name="vipKind" value="perm" data-on-change="document.querySelector('#vipTempBox').hidden=true"> Бессрочный</label></fieldset>
    <div id="vipTempBox" class="field"><label for="vipDays">Количество дней</label><input id="vipDays" type="number" min="1" max="3650" value="30">
      <label for="vipUntil">или дата окончания</label><input id="vipUntil" type="date" min="${min}"></div>
    <div class="field"><label for="vipReason">Комментарий (необязательно)</label><textarea id="vipReason" maxlength="500"></textarea></div>
    <p class="muted small">${renew?'Новая дата окончания должна быть позже текущей. Бессрочный VIP продлить нельзя.':'Выдать VIP можно только активному заказчику или фрилансеру без действующего VIP.'}</p>
    <div class="row"><button type="button" class="btn ghost" data-on-click="closeModal()">Отмена</button><button class="btn primary" type="submit">${renew?'Подтвердить продление':'Подтвердить выдачу'}</button></div></form>`);
  if(userId) vipLookupUser();
}
async function submitVipGrant(e, mode){
  e.preventDefault(); const btn=e.submitter||e.target.querySelector('[type=submit]'); 
  const id=Number(document.querySelector('#vipUserId').value); if(!id) return;
  const perm=document.querySelector('input[name=vipKind]:checked')?.value==='perm';
  const body={reason:document.querySelector('#vipReason').value.trim()||null};
  if(perm) body.permanent=true;
  else{
    const until=document.querySelector('#vipUntil').value; const days=Number(document.querySelector('#vipDays').value);
    const end=until?new Date(until+'T23:59:59'):new Date(Date.now()+days*86400000);
    if(!(end.getTime()>Date.now())){ toast('Укажите дату в будущем'); return; }
    body.expiresAt=end.toISOString();
  }
  if(btn) btn.disabled=true;
  try{ await api(`/admin/vip/${id}/${mode}`,{method:'POST',body}); closeModal(); toast(mode==='renew'?'VIP продлён':'VIP выдан'); render(); }
  catch(err){ toast(typeof errText==='function'?errText(err):err.message); }
  finally{ if(btn) btn.disabled=false; }
}
function openVipRevokeModal(userId){
  openModal('Отозвать VIP',`<form class="vip-form" data-on-submit="submitVipRevoke(event,${Number(userId)})"><p>Пользователь <b>#${Number(userId)}</b> сразу потеряет VIP-значок и приоритет в выдаче. Запись останется в истории.</p>
    <div class="field"><label for="vipRevokeReason">Причина (обязательно)</label><textarea id="vipRevokeReason" maxlength="500" required></textarea></div>
    <div class="row"><button type="button" class="btn ghost" data-on-click="closeModal()">Отмена</button><button class="btn danger-btn" type="submit">Отозвать VIP</button></div></form>`);
}
async function submitVipRevoke(e,userId){
  e.preventDefault(); const reason=document.querySelector('#vipRevokeReason').value.trim(); if(!reason){toast('Укажите причину');return;}
  const btn=e.target.querySelector('[type=submit]'); if(btn) btn.disabled=true;
  try{ await api(`/admin/vip/${userId}/revoke`,{method:'POST',body:{reason}}); closeModal(); toast('VIP отозван'); render(); }
  catch(err){ toast(typeof errText==='function'?errText(err):err.message); } finally{ if(btn) btn.disabled=false; }
}
const VIP_AUDIT_LABEL={GRANTED:'Выдан',RENEWED:'Продлён',REVOKED:'Отозван',EXPIRED:'Истёк'};
async function openVipHistory(userId){
  openModal('История VIP',`<div class="empty">Загрузка...</div>`);
  try{
    const h=await api(`/admin/vip/users/${Number(userId)}/history?page=0&size=50`);
    const periods=(h.memberships||[]).map(m=>`<li class="listitem"><div><b>${vipStatusTag(m.effectiveStatus||m.status)} ${escapeHtml(roleLabel(m.type))}</b><div class="muted small">${fmtDay(m.grantedAt)} → ${m.expiresAt?fmtDay(m.expiresAt):'Бессрочно'} · <span>Выдал</span>: <span data-user-content>${escapeHtml(m.grantedByName||(m.grantedBy?'#'+m.grantedBy:'—'))}</span></div>${m.revocationReason?`<div class="muted small"><span>Причина отзыва</span>: <span data-user-content>${escapeHtml(m.revocationReason)}</span></div>`:''}</div></li>`).join('');
    const audit=(h.audit?.content||[]).map(a=>`<li class="listitem"><div><b>${escapeHtml(VIP_AUDIT_LABEL[a.action]||a.action)}</b><div class="muted small">${fmtDate(a.createdAt)} · ${a.performedBy?`<span>Администратор</span> #${Number(a.performedBy)}`:'Система'}${a.newExpiresAt?` · <span>до</span> ${fmtDay(a.newExpiresAt)}`:''}</div>${a.reason?`<div class="muted small" data-user-content>${escapeHtml(a.reason)}</div>`:''}</div></li>`).join('');
    const body=`<h3>Периоды</h3><ul class="plain-list">${periods||'<li class="empty">Нет записей.</li>'}</ul><h3>Журнал действий</h3><ul class="plain-list">${audit||'<li class="empty">Нет записей.</li>'}</ul><div class="row"><button class="btn ghost" data-on-click="closeModal();nav('user-${Number(userId)}')">Открыть профиль</button></div>`;
    const m=document.querySelector('#modal .modal'); if(m){ m.querySelector('.modalhead').insertAdjacentHTML('afterend',body); m.querySelector(':scope > .empty')?.remove(); window.TAJ_I18N.translateDom(m,state.language); }
  }catch(e){ closeModal(); toast(e.message); }
}
