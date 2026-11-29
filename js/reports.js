/* TajFreelance Stage 4 — Reports (complaints) and admin moderation.
   Wired to the real backend API (all authorisation is enforced server-side):
   Reporter:  POST /reports · GET /reports/my · GET /reports/{id} · GET /reports/{id}/history
              POST /reports/{id}/comments · POST /reports/{id}/evidence · GET /reports/{id}/evidence/{eid}
   Admin:     GET /admin/reports (q, status, priority, category, targetType, createdFrom/To, unassigned, sort, page)
              GET /admin/reports/stats · GET /admin/reports/sanctions
              GET /admin/reports/{id} (+ /comments, /history, /sanctions, /evidence/{eid})
              PATCH /admin/reports/{id}/status|priority|assign · POST /admin/reports/{id}/comments|resolve|close|sanctions
   Loaded after features.js and before app.js; uses helpers from both only at call time. */

const REPORT_STATUS={NEW:'Новая',IN_REVIEW:'Рассматривается',WAITING_FOR_INFORMATION:'Ожидает ответа',RESOLVED:'Удовлетворена',REJECTED:'Отклонена',CLOSED:'Закрыта'};
const REPORT_PRIORITY={LOW:'Низкий',MEDIUM:'Средний приоритет',HIGH:'Высокий',CRITICAL:'Критический'};
const REPORT_CATEGORY={SPAM:'Спам',FRAUD:'Мошенничество',SCAM:'Обман',HARASSMENT:'Оскорбления и травля',HATE_SPEECH:'Язык вражды',VIOLENCE_THREAT:'Угрозы насилием',CHILD_SAFETY:'Безопасность детей',INAPPROPRIATE_CONTENT:'Неприемлемый контент',IMPERSONATION:'Выдача себя за другого',COPYRIGHT:'Нарушение авторских прав',FAKE_REVIEW:'Фальшивый отзыв',OTHER:'Другое'};
const REPORT_TARGET={PROJECT:'Проект',PROFILE:'Профиль пользователя',MESSAGE:'Сообщение',REVIEW:'Отзыв'};
const REPORT_HISTORY={CREATED:'Жалоба создана',ASSIGNED:'Назначен модератор',UNASSIGNED:'Назначение снято',STATUS_CHANGED:'Статус изменён',PRIORITY_CHANGED:'Приоритет изменён',COMMENT_ADDED:'Добавлен комментарий',INFO_REQUESTED:'Запрошена информация',DECISION_MADE:'Принято решение',CLOSED:'Жалоба закрыта',EVIDENCE_ADDED:'Добавлено доказательство',SANCTION_APPLIED:'Применена санкция',SANCTION_LIFTED:'Санкция снята',SYSTEM_DEDUPLICATED:'Объединено системой'};
const SANCTION_TYPE={WARNING:'Предупреждение',HIDE_PROJECT:'Скрыть проект',HIDE_REVIEW:'Скрыть отзыв',TEMPORARY_BAN:'Временная блокировка',PERMANENT_BAN:'Постоянная блокировка'};
const EVIDENCE_ACCEPT='image/png,image/jpeg,image/webp,application/pdf,text/plain,.png,.jpg,.jpeg,.webp,.pdf,.txt,.log';
const EVIDENCE_MAX_BYTES=20*1024*1024;
const EVIDENCE_TYPES=['image/png','image/jpeg','image/webp','application/pdf','text/plain'];

function rState(){ if(!state.reports) state.reports={status:'',page:0}; return state.reports; }
function aState(){ const a=state.admin; if(!a.rf) a.rf={q:'',status:'',priority:'',category:'',targetType:'',from:'',to:'',unassigned:'',sort:'createdAt',direction:'desc'}; if(a.sanctionsPage==null) a.sanctionsPage=0; return a; }
function label(map,v){ return map[String(v||'').toUpperCase()]||String(v||'—'); }
function reportStatusTag(s){
  const v=String(s||'').toUpperCase();
  const cls={NEW:'rs-new',IN_REVIEW:'rs-review',WAITING_FOR_INFORMATION:'rs-waiting',RESOLVED:'success',REJECTED:'danger',CLOSED:'rs-closed'}[v]||'';
  return `<span class="tag ${cls}">${escapeHtml(label(REPORT_STATUS,v))}</span>`;
}
function priorityTag(p){ const v=String(p||'').toUpperCase(); return `<span class="tag rp-${escapeHtml(v.toLowerCase())}">${escapeHtml(label(REPORT_PRIORITY,v))}</span>`; }
function reportTargetLink(r){
  const id=Number(r.targetId), t=String(r.targetType||'');
  if(t==='PROJECT') return `<a href="#project-${id}">Проект #${id}</a>`;
  if(t==='PROFILE') return `<a href="#user-${id}">Профиль #${id}</a>`;
  return `${escapeHtml(label(REPORT_TARGET,t))} #${id}`;
}
function optionList(map,selected,emptyLabel){ return (emptyLabel!=null?`<option value="">${emptyLabel}</option>`:'')+Object.entries(map).map(([k,l])=>`<option value="${k}" ${k===selected?'selected':''}>${l}</option>`).join(''); }
function validateEvidenceFile(f){
  if(!f) return 'Файл не выбран';
  if(f.size>EVIDENCE_MAX_BYTES) return `Файл слишком большой (максимум 20 МБ): ${f.name}`;
  const type=(f.type||'').toLowerCase()==='image/jpg'?'image/jpeg':(f.type||'').toLowerCase();
  if(!EVIDENCE_TYPES.includes(type)) return `Недопустимый тип файла: ${f.name}. Разрешены PNG, JPEG, WEBP, PDF, TXT`;
  return null;
}
function busy(btn,on){ if(!btn) return; btn.disabled=on; if(on){btn.dataset.label=btn.innerHTML; btn.innerHTML='<span class="spinner"></span> '+t('Отправка...');} else if(btn.dataset.label){btn.innerHTML=btn.dataset.label;} }
function t(s){ return window.TAJ_I18N.translate(s,state.language); }
function rConfirm(title,body,confirmLabel,onConfirm,danger=true){
  openModal(title,`<p>${body}</p><div class="row" style="justify-content:flex-end;gap:8px;margin-top:16px"><button class="btn" data-on-click="closeModal()">Отмена</button><button class="btn ${danger?'danger':'primary'}" id="rConfirmBtn">${confirmLabel}</button></div>`);
  document.querySelector('#rConfirmBtn').onclick=async e=>{ busy(e.currentTarget,true); try{ await onConfirm(); }finally{ busy(document.querySelector('#rConfirmBtn'),false); } };
}

/* ---------------------------------------------------------------- report creation */
function openReportModal(targetType,targetId){
  if(!state.accessToken){ nav('login'); return; }
  const fixed=!!(targetType&&targetId);
  openModal('Пожаловаться',`<form id="reportForm" data-on-submit="event.preventDefault();submitReport()">
    <p class="muted">Жалоба будет рассмотрена модератором. Ложные жалобы могут привести к ограничениям.</p>
    <div class="admin-filters" style="grid-template-columns:1fr 1fr">
      <div class="field"><label>На что жалоба</label><select id="reportTargetType" ${fixed?'disabled':''}>${optionList(REPORT_TARGET,targetType||'PROFILE')}</select></div>
      <div class="field"><label>ID объекта</label><input id="reportTargetId" type="number" min="1" required value="${fixed?Number(targetId):''}" ${fixed?'readonly':''} placeholder="Например: 42"></div>
    </div>
    <div class="field"><label>Категория нарушения</label><select id="reportCategory" required>${optionList(REPORT_CATEGORY,'',`— ${t('Выберите категорию')} —`)}</select></div>
    <div class="field"><label>Краткое описание</label><textarea id="reportReason" rows="3" minlength="10" maxlength="2000" required placeholder="Опишите проблему (минимум 10 символов)"></textarea></div>
    <div class="field"><label>Подробности (необязательно)</label><textarea id="reportDetails" rows="4" maxlength="4000" placeholder="Даты, ссылки, что произошло"></textarea></div>
    <div class="field"><label>Доказательства (PNG, JPEG, WEBP, PDF, TXT · до 20 МБ)</label><input id="reportFiles" type="file" multiple accept="${EVIDENCE_ACCEPT}"></div>
    <div id="reportFormError" class="form-error" role="alert"></div>
    <button class="btn primary" style="width:100%" id="reportSubmitBtn">Отправить жалобу</button></form>`);
}
async function submitReport(){
  const err=document.querySelector('#reportFormError'); err.textContent='';
  const targetType=document.querySelector('#reportTargetType').value, targetId=Number(document.querySelector('#reportTargetId').value);
  const category=document.querySelector('#reportCategory').value, reason=document.querySelector('#reportReason').value.trim(), details=document.querySelector('#reportDetails').value.trim();
  const files=[...(document.querySelector('#reportFiles').files||[])];
  if(!targetId||targetId<1){ err.textContent=t('Укажите ID объекта'); return; }
  if(!category){ err.textContent=t('Выберите категорию'); return; }
  if(reason.length<10){ err.textContent=t('Описание должно быть не короче 10 символов'); return; }
  for(const f of files){ const m=validateEvidenceFile(f); if(m){ err.textContent=t(m); return; } }
  const btn=document.querySelector('#reportSubmitBtn'); busy(btn,true);
  let report;
  try{ report=await api('/reports',{method:'POST',body:{targetType,targetId,category,reason,details:details||null}}); }
  catch(e){ busy(btn,false); err.textContent=e.message; return; }
  const failed=[];
  for(const f of files){ try{ await uploadEvidence(report.id,f); }catch(e){ failed.push(`${f.name}: ${e.message}`); } }
  closeModal();
  toast(failed.length?`${t('Жалоба отправлена')}. ${t('Не все файлы загружены')}: ${failed.join('; ')}`:t('Жалоба отправлена'));
  if(state.page==='reports'||/^report-\d+$/.test(state.page)) nav(`report-${Number(report.id)}`);
}
async function uploadEvidence(reportId,file){
  const fd=new FormData(); fd.append('file',file);
  return api(`/reports/${Number(reportId)}/evidence`,{method:'POST',body:fd});
}

/* ---------------------------------------------------------------- reporter pages */
async function myReportsPage(){
  const s=rState();
  let page={content:[],totalPages:0,page:0}, error='';
  try{ page=await api('/reports/my'+qs({status:s.status,page:s.page,size:10}))||page; }catch(e){ if(e.stale) return ''; error=e.message; }
  const rows=(page.content||[]).map(r=>`<button class="report-row" data-on-click="nav('report-${Number(r.id)}')">
      <div class="report-row-main"><div class="report-row-top"><b>#${Number(r.id)} · ${escapeHtml(label(REPORT_CATEGORY,r.category))}</b>${reportStatusTag(r.status)}</div>
      <div class="report-row-reason" data-user-content>${escapeHtml(r.reason)}</div>
      <small class="muted">${escapeHtml(label(REPORT_TARGET,r.targetType))} #${Number(r.targetId)} · ${fmtDate(r.createdAt)}</small></div><span class="report-row-arrow">→</span></button>`).join('');
  return `<section class="list card"><div class="row report-toolbar"><h2>Мои жалобы</h2><div class="row" style="gap:8px">
      <select aria-label="Статус" data-on-change="rState().status=this.value;rState().page=0;render()">${optionList(REPORT_STATUS,s.status,t('Все статусы'))}</select>
      <button class="btn primary" data-on-click="openReportModal()">+ Новая жалоба</button></div></div>
    ${error?`<div class="empty error-state">${escapeHtml(error)}<br><button class="btn" style="margin-top:12px" data-on-click="render()">Повторить</button></div>`:(rows||`<div class="empty">Вы ещё не отправляли жалоб.<br><small>Пожаловаться можно на странице проекта, профиля, в отзывах или чате.</small></div>`)}
    ${adminPager(Number(page.page||0),Number(page.totalPages||0),'myReportsGo')}</section>`;
}
function myReportsGo(p){ rState().page=Math.max(0,p); render(); }

const HISTORY_VALUE={PUBLIC:'Публичный',INTERNAL:'Внутренний'};
function historyItem(h,admin){
  const a=String(h.action||'');
  const val=v=>{
    if(v==null||v==='') return '';
    if(a==='ASSIGNED'||a==='UNASSIGNED') return admin?`#${escapeHtml(v)}`:'';
    if(a==='EVIDENCE_ADDED') return '';
    return escapeHtml(label({...REPORT_STATUS,...REPORT_PRIORITY,...SANCTION_TYPE,...HISTORY_VALUE},v));
  };
  const o=val(h.oldValue), n=val(h.newValue);
  const change=o||n?`<span class="muted">${o}${o&&n?' → ':''}${n}</span>`:'';
  // Technical references (comment #id, evidence metadata) are not shown as free text.
  const showComment=h.comment && !['COMMENT_ADDED','EVIDENCE_ADDED'].includes(a) && (admin || ['INFO_REQUESTED','DECISION_MADE','CLOSED'].includes(a));
  const actor=admin&&h.actorId?` · <a href="#admin-user-${Number(h.actorId)}">#${Number(h.actorId)}</a>`:'';
  return `<li class="timeline-item"><div class="timeline-dot"></div><div><b>${escapeHtml(label(REPORT_HISTORY,a))}</b> ${change}
    ${showComment?`<div class="timeline-comment" data-user-content>${escapeHtml(h.comment)}</div>`:''}<small class="muted">${fmtDate(h.createdAt)}${actor}</small></div></li>`;
}
function commentItem(c,meId,admin){
  const mine=Number(c.authorId)===Number(meId), internal=c.visibility==='INTERNAL';
  const who=admin?(internal?t('Внутренний комментарий'):t('Публичный ответ'))+(c.authorId?` · #${Number(c.authorId)}`:''):(mine?t('Ваше сообщение'):t('Администратор'));
  return `<div class="comment ${mine?'mine':''} ${internal?'internal':''} ${!mine&&!admin?'admin-response':''}"><div class="comment-head"><b>${escapeHtml(who)}</b><small class="muted">${fmtDate(c.createdAt)}</small></div><div class="comment-body" data-user-content>${escapeHtml(c.body)}</div></div>`;
}
function evidenceList(list,downloadFn,reportId){
  if(!(list||[]).length) return `<div class="muted" style="padding:6px 0">Доказательства не приложены.</div>`;
  return `<div class="evidence-grid">${list.map(e=>`<a href="#" class="attachment" data-on-click="${downloadFn}(event,${Number(reportId)},${Number(e.id)},decodeURIComponent('${encodeURIComponent(e.fileName||'file').replace(/'/g,'%27')}'))"><span class="file-icon">${String(e.contentType||'').startsWith('image/')?'🖼️':'📄'}</span><span class="attachment-info"><b>${escapeHtml(e.fileName||'Файл')}</b><small>${escapeHtml(formatFileSize(e.sizeBytes))} · Скачать</small></span></a>`).join('')}</div>`;
}
async function downloadMyEvidence(ev,reportId,eid,name){ ev.preventDefault(); try{ await apiDownload(`/reports/${reportId}/evidence/${eid}`,name); }catch(e){ toast(e.message); } }

async function reportDetailsPage(id){
  let d, hist=[];
  try{ [d,hist]=await Promise.all([api(`/reports/${Number(id)}`),api(`/reports/${Number(id)}/history`).catch(()=>[])]); }
  catch(e){ if(e.stale) return ''; return `<section class="card empty">${e.status===404?'Жалоба не найдена или недоступна.':escapeHtml(e.message)}<br><button class="btn" style="margin-top:12px" data-on-click="nav('reports')">← К моим жалобам</button></section>`; }
  const r=d.report||{}, open=['NEW','IN_REVIEW','WAITING_FOR_INFORMATION'].includes(r.status), waiting=r.status==='WAITING_FOR_INFORMATION';
  const decision=r.decision?`<div class="decision-box ${r.decision==='RESOLVED'?'ok':'no'}"><b>${r.decision==='RESOLVED'?t('Решение: жалоба удовлетворена'):t('Решение: жалоба отклонена')}</b>${r.decisionNote?`<p data-user-content>${escapeHtml(r.decisionNote)}</p>`:''}</div>`:'';
  return `<button class="btn" data-on-click="nav('reports')">← К моим жалобам</button>
  <div class="report-layout">
    <section class="card report-main">
      <div class="row" style="flex-wrap:wrap;gap:8px"><h2 style="margin:0">Жалоба #${Number(r.id)}</h2>${reportStatusTag(r.status)}</div>
      ${statusSteps(r.status)}
      ${waiting?`<div class="notice warn">Модератор запросил дополнительную информацию. Ответьте ниже.</div>`:''}
      ${decision}
      <dl class="kv"><dt>Категория</dt><dd>${escapeHtml(label(REPORT_CATEGORY,r.category))}</dd><dt>Объект</dt><dd>${reportTargetLink(r)}</dd><dt>Создана</dt><dd>${fmtDate(r.createdAt)}</dd><dt>Обновлена</dt><dd>${fmtDate(r.updatedAt)}</dd></dl>
      <h3>Описание</h3><p class="prewrap" data-user-content>${escapeHtml(r.reason)}</p>
      ${r.details?`<h3>Подробности</h3><p class="prewrap" data-user-content>${escapeHtml(r.details)}</p>`:''}
      <h3>Доказательства</h3>${evidenceList(d.evidence,'downloadMyEvidence',r.id)}
      ${open?`<label class="btn ghost upload-btn">📎 Добавить файл<input type="file" hidden accept="${EVIDENCE_ACCEPT}" data-on-change="addMyEvidence(${Number(r.id)},this)"></label>`:''}
      <h3 style="margin-top:22px">Переписка с администрацией</h3>
      <div class="comments">${(d.publicComments||[]).map(c=>commentItem(c,state.me?.id,false)).join('')||'<div class="muted">Ответов администрации пока нет.</div>'}</div>
      ${waiting?`<form class="comment-form" data-on-submit="event.preventDefault();replyToReport(${Number(r.id)})"><textarea id="reportReply" rows="3" maxlength="4000" required placeholder="Ваш ответ модератору"></textarea><button class="btn primary" id="reportReplyBtn">Отправить ответ</button></form>`:(open?`<p class="muted small">Комментарий можно добавить, когда модератор запросит информацию.</p>`:'')}
    </section>
    <aside class="card report-side"><h3>История</h3><ul class="timeline">${(hist||[]).map(h=>historyItem(h,false)).join('')||'<li class="muted">Нет событий</li>'}</ul></aside>
  </div>`;
}
function statusSteps(status){
  const steps=['NEW','IN_REVIEW','RESOLVED','CLOSED'];
  let idx={NEW:0,IN_REVIEW:1,WAITING_FOR_INFORMATION:1,RESOLVED:2,REJECTED:2,CLOSED:3}[status]??0;
  return `<ol class="steps">${steps.map((s,i)=>`<li class="${i<idx?'done':''} ${i===idx?'current':''}">${escapeHtml(i===2&&status==='REJECTED'?label(REPORT_STATUS,'REJECTED'):i===1&&status==='WAITING_FOR_INFORMATION'?label(REPORT_STATUS,status):label(REPORT_STATUS,s))}</li>`).join('')}</ol>`;
}
async function addMyEvidence(id,input){
  const f=input.files?.[0]; if(!f) return;
  const m=validateEvidenceFile(f); if(m){ toast(t(m)); input.value=''; return; }
  try{ await uploadEvidence(id,f); toast(t('Файл загружен')); render(); }catch(e){ toast(e.message); input.value=''; }
}
async function replyToReport(id){
  const el=document.querySelector('#reportReply'), body=el.value.trim(); if(!body){ toast(t('Введите текст')); return; }
  const btn=document.querySelector('#reportReplyBtn'); busy(btn,true);
  try{ await api(`/reports/${Number(id)}/comments`,{method:'POST',body:{body}}); toast(t('Ответ отправлен')); render(); }
  catch(e){ busy(btn,false); toast(e.message); }
}

/* ---------------------------------------------------------------- admin dashboard */
async function adminOverviewPage(){
  let s=null, error='';
  try{ s=await api('/admin/reports/stats?recent=10'); }catch(e){ if(e.stale) return ''; error=e.message; }
  if(!s) return `<section class="card empty error-state">${escapeHtml(error||'Нет данных')}<br><button class="btn" style="margin-top:12px" data-on-click="render()">Повторить</button></section>`;
  const card=(v,l,cls='',go='')=>`<div class="stat dashcard ${cls}" ${go?`role="button" tabindex="0" data-on-click="${go}"`:''}><strong>${Number(v)}</strong><div class="muted">${l}</div></div>`;
  const maxP=Math.max(1,...Object.values(s.openReportsByPriority||{}).map(Number));
  return `<h3 class="section-title">Пользователи и проекты</h3><div class="dashcards">
      ${card(s.totalUsers,'Всего пользователей','',"nav('admin-users')")}${card(s.activeUsers,'Активные','ok')}${card(s.suspendedUsers,'Заблокированные','bad',"adminUsersWithStatus('BLOCKED')")}${card(s.totalProjects,'Всего проектов')}</div>
    <h3 class="section-title">Жалобы</h3><div class="dashcards">
      ${card(s.openReports,'Открытые жалобы','warn',"adminReportsWith({status:''})")}${card(s.newReports,'Новые','',"adminReportsWith({status:'NEW'})")}${card(s.reportsInReview,'Рассматриваются','',"adminReportsWith({status:'IN_REVIEW'})")}${card(s.reportsWaitingForInformation,'Ожидает ответа','',"adminReportsWith({status:'WAITING_FOR_INFORMATION'})")}
      ${card(s.resolvedReports,'Удовлетворены','ok',"adminReportsWith({status:'RESOLVED'})")}${card(s.rejectedReports,'Отклонены','',"adminReportsWith({status:'REJECTED'})")}${card(s.closedReports,'Закрыты','',"adminReportsWith({status:'CLOSED'})")}${card(s.activeSanctions,'Действующие санкции','bad',"nav('admin-sanctions')")}</div>
    <div class="report-layout" style="margin-top:18px">
      <section class="card report-main"><h3>Открытые жалобы по приоритету</h3>${Object.entries(s.openReportsByPriority||{}).map(([k,v])=>`<div class="bar-row" role="button" tabindex="0" data-on-click="adminReportsWith({priority:'${k}'})"><span>${escapeHtml(label(REPORT_PRIORITY,k))}</span><div class="bar"><i class="rp-bar-${k.toLowerCase()}" style="width:${Math.round(Number(v)/maxP*100)}%"></i></div><b>${Number(v)}</b></div>`).join('')}</section>
      <section class="card report-side"><h3>Последние действия модерации</h3><ul class="timeline">${(s.recentModerationActions||[]).map(h=>`<li class="timeline-item"><div class="timeline-dot"></div><div><a href="#admin-report-${Number(h.reportId)}"><b>${escapeHtml(label(REPORT_HISTORY,h.action))}</b> · ${t('Жалоба')} #${Number(h.reportId)}</a> <span class="muted">${escapeHtml(label({...REPORT_STATUS,...REPORT_PRIORITY,...SANCTION_TYPE},h.newValue||''))}</span><br><small class="muted">${fmtDate(h.createdAt)}${h.actorId?` · #${Number(h.actorId)}`:''}</small></div></li>`).join('')||'<li class="muted">Действий пока нет.</li>'}</ul></section>
    </div>
    <div class="row" style="justify-content:flex-start;gap:8px;margin-top:18px;flex-wrap:wrap"><button class="btn primary" data-on-click="nav('admin-reports')">Жалобы</button><button class="btn" data-on-click="nav('admin-sanctions')">Санкции</button><button class="btn" data-on-click="nav('admin-users')">Пользователи</button><button class="btn" data-on-click="nav('admin-skills')">Навыки</button><button class="btn" data-on-click="nav('admin-categories')">Категории</button></div>`;
}
function adminReportsWith(f){ const a=aState(); Object.assign(a.rf,{status:'',priority:''},f); a.reportsPage=0; nav('admin-reports'); }
function adminUsersWithStatus(status){ state.admin.filters={...(state.admin.filters||{}),status}; state.admin.page=0; nav('admin-users'); }

/* ---------------------------------------------------------------- admin report list */
async function adminReportsPage(){
  const a=aState(), f=a.rf;
  const toIso=(d,end)=>d?new Date(d+(end?'T23:59:59.999':'T00:00:00')).toISOString():'';
  let page={content:[],totalPages:0,page:0,totalElements:0}, error='';
  try{ page=await api('/admin/reports'+qs({q:f.q,status:f.status,priority:f.priority,category:f.category,targetType:f.targetType,createdFrom:toIso(f.from),createdTo:toIso(f.to,true),unassigned:f.unassigned,sort:f.sort,direction:f.direction,page:a.reportsPage,size:20}))||page; }
  catch(e){ if(e.stale) return ''; error=e.message; }
  const rows=(page.content||[]).map(r=>`<tr data-on-click="nav('admin-report-${Number(r.id)}')" tabindex="0">
      <td data-label="ID"><b>#${Number(r.id)}</b></td><td data-label="${t('Статус')}">${reportStatusTag(r.status)}</td><td data-label="${t('Приоритет')}">${priorityTag(r.priority)}</td>
      <td data-label="${t('Категория')}">${escapeHtml(label(REPORT_CATEGORY,r.category))}</td><td data-label="${t('Объект')}">${escapeHtml(label(REPORT_TARGET,r.targetType))} #${Number(r.targetId)}</td>
      <td data-label="${t('Описание')}" class="cell-reason" data-user-content>${escapeHtml(r.reason)}</td><td data-label="${t('Модератор')}">${r.assignedModeratorId?`#${Number(r.assignedModeratorId)}`:'<span class="muted">—</span>'}</td><td data-label="${t('Создана')}">${fmtDate(r.createdAt)}</td></tr>`).join('');
  return `<section class="card" style="padding:18px"><form class="admin-filters" data-on-submit="event.preventDefault();adminReportsApply()">
      <div class="field" style="grid-column:span 2"><label>Поиск</label><input id="rfQ" maxlength="200" value="${escapeHtml(f.q)}" placeholder="Текст жалобы, ID жалобы или объекта"></div>
      <div class="field"><label>Статус</label><select id="rfStatus">${optionList(REPORT_STATUS,f.status,t('— Все —'))}</select></div>
      <div class="field"><label>Приоритет</label><select id="rfPriority">${optionList(REPORT_PRIORITY,f.priority,t('— Все —'))}</select></div>
      <div class="field"><label>Категория</label><select id="rfCategory">${optionList(REPORT_CATEGORY,f.category,t('— Все —'))}</select></div>
      <div class="field"><label>Объект</label><select id="rfTarget">${optionList(REPORT_TARGET,f.targetType,t('— Все —'))}</select></div>
      <div class="field"><label>Дата с</label><input id="rfFrom" type="date" value="${escapeHtml(f.from)}"></div>
      <div class="field"><label>Дата по</label><input id="rfTo" type="date" value="${escapeHtml(f.to)}"></div>
      <div class="field"><label>Назначение</label><select id="rfUnassigned"><option value="">${t('— Все —')}</option><option value="true" ${f.unassigned==='true'?'selected':''}>Без модератора</option></select></div>
      <div class="field"><label>Сортировка</label><select id="rfSort">${[['createdAt:desc','Сначала новые'],['createdAt:asc','Сначала старые'],['priority:desc','Сначала важные'],['updatedAt:desc','Недавно обновлённые'],['status:asc','По статусу']].map(([v,l])=>`<option value="${v}" ${v===f.sort+':'+f.direction?'selected':''}>${l}</option>`).join('')}</select></div>
      <div class="row" style="align-items:flex-end;justify-content:flex-start;gap:8px"><button class="btn primary">Применить</button><button type="button" class="btn" data-on-click="adminReportsReset()">Сбросить</button></div></form></section>
    <section class="card" style="margin-top:14px;padding:6px 0"><div class="row" style="padding:12px 18px"><h2 style="margin:0">Жалобы</h2><span class="muted">${t('Найдено')}: ${Number(page.totalElements||0)}</span></div>
      ${error?`<div class="empty error-state">${escapeHtml(error)}<br><button class="btn" style="margin-top:12px" data-on-click="render()">Повторить</button></div>`:rows?`<div class="table-wrap"><table class="rtable"><thead><tr><th>ID</th><th>Статус</th><th>Приоритет</th><th>Категория</th><th>Объект</th><th>Описание</th><th>Модератор</th><th>Создана</th></tr></thead><tbody>${rows}</tbody></table></div>`:'<div class="empty">Жалоб не найдено.</div>'}
      ${adminPager(Number(page.page||0),Number(page.totalPages||0),'adminReportsGo')}</section>
    <section class="card" style="padding:20px;margin-top:18px"><h3>Отмена сделки</h3><p class="muted">Используйте при споре или нарушении правил. Причина сохраняется.</p><form class="admin-filters" data-on-submit="event.preventDefault();adminCancelContract()"><div class="field"><label>ID сделки</label><input id="cancelContractId" type="number" min="1"></div><div class="field" style="grid-column:span 2"><label>Причина</label><input id="cancelContractReason" maxlength="2000"></div><div class="row" style="align-items:flex-end;justify-content:flex-start"><button class="btn danger">Отменить сделку</button></div></form></section>`;
}
function adminReportsApply(){
  const a=aState(), v=id=>document.querySelector(id)?.value||'';
  const [sort,direction]=v('#rfSort').split(':');
  if(v('#rfFrom')&&v('#rfTo')&&v('#rfFrom')>v('#rfTo')){ toast(t('Дата «с» не может быть позже даты «по»')); return; }
  a.rf={q:v('#rfQ').trim(),status:v('#rfStatus'),priority:v('#rfPriority'),category:v('#rfCategory'),targetType:v('#rfTarget'),from:v('#rfFrom'),to:v('#rfTo'),unassigned:v('#rfUnassigned'),sort:sort||'createdAt',direction:direction||'desc'};
  a.reportsPage=0; render();
}
function adminReportsReset(){ state.admin.rf=null; state.admin.reportsPage=0; render(); }
function adminReportsGo(p){ state.admin.reportsPage=Math.max(0,p); render(); }

/* ---------------------------------------------------------------- admin report details */
async function adminAdmins(){
  if(state.admin.adminsCache && Date.now()-state.admin.adminsCache.at<60000) return state.admin.adminsCache.list;
  const p=await api('/admin/users'+qs({role:'ADMIN',status:'ACTIVE',size:100}));
  const list=(p?.content||[]); state.admin.adminsCache={at:Date.now(),list}; return list;
}
async function adminReportDetailsPage(id){
  let d,comments,hist,admins=[];
  try{ [d,comments,hist]=await Promise.all([api(`/admin/reports/${id}`),api(`/admin/reports/${id}/comments?size=100`),api(`/admin/reports/${id}/history?size=100`)]); }
  catch(e){ if(e.stale) return ''; return `<section class="card empty">${e.status===404?'Жалоба не найдена.':escapeHtml(e.message)}<br><button class="btn" style="margin-top:12px" data-on-click="nav('admin-reports')">← К списку жалоб</button></section>`; }
  try{ admins=await adminAdmins(); }catch(_){ admins=[]; }
  const r=d.report, allowed=d.allowedTransitions||[], closed=r.status==='CLOSED';
  const canSanction=r.decision==='RESOLVED'&&['RESOLVED','CLOSED'].includes(r.status);
  const transitions=allowed.filter(s=>['IN_REVIEW','WAITING_FOR_INFORMATION'].includes(s));
  const meId=Number(state.me?.id);
  return `<button class="btn" data-on-click="nav('admin-reports')">← К списку жалоб</button>
  <div class="report-layout">
    <section class="card report-main">
      <div class="row" style="flex-wrap:wrap;gap:8px"><h2 style="margin:0">Жалоба #${Number(r.id)}</h2><div class="row" style="gap:6px">${reportStatusTag(r.status)}${priorityTag(r.priority)}</div></div>
      ${statusSteps(r.status)}
      <dl class="kv"><dt>Категория</dt><dd>${escapeHtml(label(REPORT_CATEGORY,r.category))}</dd><dt>Объект</dt><dd>${reportTargetLink(r)}</dd>
        <dt>Заявитель</dt><dd><a href="#admin-user-${Number(r.reporterId)}">#${Number(r.reporterId)}</a></dd>
        <dt>Владелец объекта</dt><dd>${r.targetOwnerId?`<a href="#admin-user-${Number(r.targetOwnerId)}">#${Number(r.targetOwnerId)}</a>`:'—'}</dd>
        <dt>Создана</dt><dd>${fmtDate(r.createdAt)}</dd><dt>Обновлена</dt><dd>${fmtDate(r.updatedAt)}</dd>${r.resolvedAt?`<dt>Решение принято</dt><dd>${fmtDate(r.resolvedAt)}</dd>`:''}${r.closedAt?`<dt>Закрыта</dt><dd>${fmtDate(r.closedAt)}</dd>`:''}</dl>
      <h3>Описание</h3><p class="prewrap" data-user-content>${escapeHtml(r.reason)}</p>
      ${r.details?`<h3>Подробности</h3><p class="prewrap" data-user-content>${escapeHtml(r.details)}</p>`:''}
      ${r.decision?`<div class="decision-box ${r.decision==='RESOLVED'?'ok':'no'}"><b>${escapeHtml(label(REPORT_STATUS,r.decision))}</b>${r.decisionNote?`<p data-user-content>${escapeHtml(r.decisionNote)}</p>`:''}</div>`:''}
      <h3>Доказательства (${(d.evidence||[]).length})</h3>${evidenceList(d.evidence,'downloadAdminEvidence',r.id)}
      <h3 style="margin-top:22px">Комментарии</h3>
      <div class="comments">${(comments?.content||[]).map(c=>commentItem(c,meId,true)).join('')||'<div class="muted">Комментариев нет.</div>'}</div>
      ${closed?'<p class="muted small">Закрытая жалоба доступна только для чтения.</p>':`<form class="comment-form" data-on-submit="event.preventDefault();adminAddComment(${Number(r.id)})">
        <textarea id="adminComment" rows="3" maxlength="4000" required placeholder="Текст комментария"></textarea>
        <div class="row" style="gap:8px;flex-wrap:wrap"><label class="radio"><input type="radio" name="cvis" value="INTERNAL" checked> Внутренний (виден только администраторам)</label><label class="radio"><input type="radio" name="cvis" value="PUBLIC"> Публичный ответ заявителю</label><button class="btn primary" id="adminCommentBtn">Добавить</button></div></form>`}
      <h3 style="margin-top:22px">Санкции по жалобе</h3>${sanctionsTable(d.sanctions)}
    </section>
    <aside class="report-side">
      <section class="card side-block"><h3>Управление</h3>
        <div class="field"><label>Модератор</label><select id="assignSel" ${closed?'disabled':''} data-on-change="adminAssign(${Number(r.id)},this.value)"><option value="">— ${t('Не назначен')} —</option>${admins.map(u=>`<option value="${Number(u.id)}" ${Number(u.id)===Number(r.assignedModeratorId)?'selected':''}>#${Number(u.id)} ${escapeHtml(u.name||u.email||'')}${Number(u.id)===meId?` (${t('это вы')})`:''}</option>`).join('')}${r.assignedModeratorId&&!admins.some(u=>Number(u.id)===Number(r.assignedModeratorId))?`<option selected value="${Number(r.assignedModeratorId)}">#${Number(r.assignedModeratorId)}</option>`:''}</select></div>
        ${!closed&&Number(r.assignedModeratorId)!==meId?`<button class="btn" style="width:100%;margin:-6px 0 14px" data-on-click="adminAssign(${Number(r.id)},${meId})">Назначить на себя</button>`:''}
        <div class="field"><label>Приоритет</label><select id="prioritySel" ${closed?'disabled':''} data-on-change="adminPriority(${Number(r.id)},this.value,this)">${optionList(REPORT_PRIORITY,r.priority)}</select></div>
        ${transitions.map(s=>`<button class="btn" style="width:100%;margin-bottom:8px" data-on-click="adminStatus(${Number(r.id)},'${s}')">${s==='IN_REVIEW'?t('Взять в работу'):t('Запросить информацию')}</button>`).join('')}
        ${allowed.includes('RESOLVED')?`<button class="btn primary" style="width:100%;margin-bottom:8px" data-on-click="adminResolveModal(${Number(r.id)})">Вынести решение</button>`:''}
        ${allowed.includes('CLOSED')?`<button class="btn danger" style="width:100%;margin-bottom:8px" data-on-click="adminCloseModal(${Number(r.id)})">Закрыть жалобу</button>`:''}
        ${canSanction?`<button class="btn danger" style="width:100%" data-on-click="adminSanctionModal(${Number(r.id)},'${escapeHtml(r.targetType)}',${Number(r.targetOwnerId)||0})">Применить санкцию</button>`:`<p class="muted small">${closed&&r.decision!=='RESOLVED'?t('Санкции недоступны: жалоба не была удовлетворена.'):t('Санкции доступны после решения «Удовлетворена».')}</p>`}
      </section>
      <section class="card side-block"><h3>История (${Number(d.historyCount||0)})</h3><ul class="timeline">${(hist?.content||[]).map(h=>historyItem(h,true)).join('')||'<li class="muted">Нет событий</li>'}</ul></section>
    </aside>
  </div>`;
}
function sanctionsTable(list,withReport){
  if(!(list||[]).length) return `<div class="muted" style="padding:6px 0">Санкций нет.</div>`;
  const now=Date.now();
  return `<div class="table-wrap"><table class="rtable"><thead><tr><th>${t('Тип меры')}</th>${withReport?`<th>${t('Жалоба')}</th>`:''}<th>${t('Пользователь')}</th><th>${t('Причина')}</th><th>${t('Начало')}</th><th>${t('Окончание')}</th><th>${t('Состояние')}</th></tr></thead><tbody>${list.map(s=>{
    const active=!s.liftedAt&&(!s.expiresAt||new Date(s.expiresAt).getTime()>now);
    const kind=s.type==='WARNING'||s.type.startsWith('HIDE_')?'':(active?'danger':'');
    return `<tr><td data-label="${t('Тип меры')}"><span class="tag ${kind}">${escapeHtml(label(SANCTION_TYPE,s.type))}</span></td>${withReport?`<td data-label="${t('Жалоба')}"><a href="#admin-report-${Number(s.reportId)}">#${Number(s.reportId)}</a></td>`:''}<td data-label="${t('Пользователь')}"><a href="#admin-user-${Number(s.targetUserId)}">#${Number(s.targetUserId)}</a></td><td data-label="${t('Причина')}" class="cell-reason" data-user-content>${escapeHtml(s.reason)}</td><td data-label="${t('Начало')}">${fmtDate(s.createdAt)}</td><td data-label="${t('Окончание')}">${s.type==='PERMANENT_BAN'?t('Бессрочно'):s.expiresAt?fmtDate(s.expiresAt):'—'}</td><td data-label="${t('Состояние')}">${s.liftedAt?`${t('Снята')} ${fmtDate(s.liftedAt)}`:(s.type==='TEMPORARY_BAN'||s.type==='PERMANENT_BAN')?(active?t('Действует'):t('Истекла')):t('Применена')}</td></tr>`;}).join('')}</tbody></table></div>`;
}
async function downloadAdminEvidence(ev,reportId,eid,name){ ev.preventDefault(); try{ await apiDownload(`/admin/reports/${reportId}/evidence/${eid}`,name); }catch(e){ toast(e.message); } }
async function adminAssign(id,moderatorId){
  try{ await api(`/admin/reports/${id}/assign`,{method:'PATCH',body:{moderatorId:moderatorId?Number(moderatorId):null}}); toast(moderatorId?t('Модератор назначен'):t('Назначение снято')); }
  catch(e){ toast(e.message); }
  render();
}
async function adminPriority(id,priority,sel){
  if(sel) sel.disabled=true;
  try{ await api(`/admin/reports/${id}/priority`,{method:'PATCH',body:{priority}}); toast(t('Приоритет обновлён')); }catch(e){ toast(e.message); }
  render();
}
function adminStatus(id,status){
  if(status==='WAITING_FOR_INFORMATION'){
    openModal('Запросить информацию',`<form data-on-submit="event.preventDefault();adminStatusSubmit(${id},'WAITING_FOR_INFORMATION')"><div class="field"><label>Вопрос заявителю (будет отправлен ему)</label><textarea id="statusComment" rows="4" maxlength="4000" required></textarea></div><button class="btn primary" style="width:100%" id="statusBtn">Отправить запрос</button></form>`);
    return;
  }
  adminStatusSubmit(id,status);
}
async function adminStatusSubmit(id,status){
  const comment=document.querySelector('#statusComment')?.value.trim()||null;
  if(status==='WAITING_FOR_INFORMATION'&&!comment){ toast(t('Введите текст')); return; }
  const btn=document.querySelector('#statusBtn'); busy(btn,true);
  try{ await api(`/admin/reports/${id}/status`,{method:'PATCH',body:{status,comment}}); closeModal(); toast(t('Статус жалобы обновлён')); render(); }
  catch(e){ busy(btn,false); toast(e.message); }
}
async function adminAddComment(id){
  const body=document.querySelector('#adminComment').value.trim(); const visibility=document.querySelector('input[name="cvis"]:checked')?.value||'INTERNAL';
  if(!body){ toast(t('Введите текст')); return; }
  const go=async()=>{ const btn=document.querySelector('#adminCommentBtn'); busy(btn,true);
    try{ await api(`/admin/reports/${id}/comments`,{method:'POST',body:{visibility,body}}); closeModal(); toast(visibility==='PUBLIC'?t('Ответ отправлен заявителю'):t('Внутренний комментарий добавлен')); render(); }
    catch(e){ busy(btn,false); closeModal(); toast(e.message); } };
  if(visibility==='PUBLIC') rConfirm('Публичный ответ','Этот текст увидит заявитель и получит уведомление. Отправить?','Отправить',go,false); else go();
}
function adminResolveModal(id){
  openModal('Решение по жалобе',`<form data-on-submit="event.preventDefault();adminResolve(${id})">
    <div class="field"><label>Решение</label><select id="resDecision"><option value="RESOLVED">Удовлетворить (нарушение подтверждено)</option><option value="REJECTED">Отклонить</option></select></div>
    <div class="field"><label>Ответ заявителю (публичный)</label><textarea id="resPublic" rows="3" maxlength="4000" required></textarea></div>
    <div class="field"><label>Внутренняя заметка (необязательно)</label><textarea id="resInternal" rows="2" maxlength="4000"></textarea></div>
    <button class="btn primary" style="width:100%" id="resBtn">Сохранить решение</button></form>`);
}
async function adminResolve(id){
  const decision=document.querySelector('#resDecision').value, publicNote=document.querySelector('#resPublic').value.trim(), internalNote=document.querySelector('#resInternal').value.trim()||null;
  if(!publicNote){ toast(t('Введите ответ заявителю')); return; }
  const btn=document.querySelector('#resBtn'); busy(btn,true);
  try{ await api(`/admin/reports/${id}/resolve`,{method:'POST',body:{decision,publicNote,internalNote}}); closeModal(); toast(decision==='RESOLVED'?t('Жалоба удовлетворена'):t('Жалоба отклонена')); render(); }
  catch(e){ busy(btn,false); toast(e.message); }
}
function adminCloseModal(id){
  openModal('Закрыть жалобу',`<form data-on-submit="event.preventDefault();adminClose(${id})"><p class="muted">После закрытия жалобу нельзя изменить или комментировать. Санкции по удовлетворённой жалобе останутся доступны.</p><div class="field"><label>Комментарий для заявителя (необязательно)</label><textarea id="closeComment" rows="3" maxlength="4000"></textarea></div><div class="row" style="justify-content:flex-end;gap:8px"><button type="button" class="btn" data-on-click="closeModal()">Отмена</button><button class="btn danger" id="closeBtn">Закрыть жалобу</button></div></form>`);
}
async function adminClose(id){
  const comment=document.querySelector('#closeComment').value.trim()||null; const btn=document.querySelector('#closeBtn'); busy(btn,true);
  try{ await api(`/admin/reports/${id}/close`,{method:'POST',body:comment?{comment}:{}}); closeModal(); toast(t('Жалоба закрыта')); render(); }
  catch(e){ busy(btn,false); toast(e.message); }
}
function adminSanctionModal(id,targetType,ownerId){
  const types=Object.keys(SANCTION_TYPE).filter(k=>(k!=='HIDE_PROJECT'||targetType==='PROJECT')&&(k!=='HIDE_REVIEW'||targetType==='REVIEW'));
  openModal('Применить санкцию',`<form data-on-submit="event.preventDefault();adminSanction(${id})">
    <p class="muted">Санкция применяется к владельцу объекта ${ownerId?`<a href="#admin-user-${ownerId}">#${ownerId}</a>`:''}. Пользователь получит уведомление; действие записывается в журнал.</p>
    <div class="field"><label>Тип санкции</label><select id="sanType" data-on-change="sanctionTypeChanged()">${types.map(k=>`<option value="${k}">${SANCTION_TYPE[k]}</option>`).join('')}</select></div>
    <div class="field" id="sanDurationWrap" hidden><label>Срок блокировки</label><div class="row" style="gap:8px"><input id="sanDuration" type="number" min="1" max="365" value="7" style="flex:1"><select id="sanUnit" style="flex:1"><option value="24">в днях</option><option value="1">в часах</option></select></div><small class="muted" id="sanUntil"></small></div>
    <div class="field"><label>Причина (обязательно)</label><textarea id="sanReason" rows="3" maxlength="2000" required></textarea></div>
    <label class="radio" id="sanConfirmWrap" hidden><input type="checkbox" id="sanConfirm"> Я подтверждаю постоянную блокировку аккаунта. Это действие нельзя отменить автоматически.</label>
    <button class="btn danger" style="width:100%;margin-top:12px" id="sanBtn">Применить</button></form>`);
  sanctionTypeChanged();
  ['#sanDuration','#sanUnit'].forEach(s=>document.querySelector(s).addEventListener('input',sanctionTypeChanged));
}
function sanctionHours(){ return Math.round(Number(document.querySelector('#sanDuration')?.value||0)*Number(document.querySelector('#sanUnit')?.value||24)); }
function sanctionTypeChanged(){
  const type=document.querySelector('#sanType')?.value; const temp=type==='TEMPORARY_BAN', perm=type==='PERMANENT_BAN';
  document.querySelector('#sanDurationWrap').hidden=!temp; document.querySelector('#sanConfirmWrap').hidden=!perm;
  if(temp){ const h=sanctionHours(); const start=new Date(); document.querySelector('#sanUntil').textContent=h>0?`${t('Начало')}: ${start.toLocaleString(locale())} · ${t('Окончание')}: ${new Date(start.getTime()+h*3600000).toLocaleString(locale())}`:''; }
}
async function adminSanction(id){
  const type=document.querySelector('#sanType').value, reason=document.querySelector('#sanReason').value.trim();
  if(!reason){ toast(t('Укажите причину')); return; }
  const body={type,reason};
  if(type==='TEMPORARY_BAN'){ const h=sanctionHours(); if(!(h>=1&&h<=8760)){ toast(t('Срок: от 1 часа до 365 дней')); return; } body.durationHours=h; }
  if(type==='PERMANENT_BAN'){ if(!document.querySelector('#sanConfirm').checked){ toast(t('Подтвердите постоянную блокировку')); return; } body.confirmPermanent=true; }
  const btn=document.querySelector('#sanBtn'); busy(btn,true);
  try{ await api(`/admin/reports/${id}/sanctions`,{method:'POST',body}); closeModal(); toast(t('Санкция применена')); state.admin.adminsCache=null; render(); }
  catch(e){ busy(btn,false); toast(e.message); }
}

/* ---------------------------------------------------------------- admin sanctions register */
async function adminSanctionsPage(){
  const a=aState(); if(!a.sf) a.sf={userId:'',type:'',active:''};
  let page={content:[],totalPages:0,page:0,totalElements:0}, error='';
  try{ page=await api('/admin/reports/sanctions'+qs({targetUserId:a.sf.userId,type:a.sf.type,active:a.sf.active,page:a.sanctionsPage,size:20}))||page; }
  catch(e){ if(e.stale) return ''; error=e.message; }
  return `<section class="card" style="padding:18px"><form class="admin-filters" data-on-submit="event.preventDefault();adminSanctionsApply()">
      <div class="field"><label>ID пользователя</label><input id="sfUser" type="number" min="1" value="${escapeHtml(a.sf.userId)}"></div>
      <div class="field"><label>Тип санкции</label><select id="sfType">${optionList(SANCTION_TYPE,a.sf.type,t('— Все —'))}</select></div>
      <div class="field"><label>Состояние</label><select id="sfActive"><option value="">${t('— Все —')}</option><option value="true" ${a.sf.active==='true'?'selected':''}>Действующие</option><option value="false" ${a.sf.active==='false'?'selected':''}>Истёкшие и снятые</option></select></div>
      <div class="row" style="align-items:flex-end;justify-content:flex-start;gap:8px"><button class="btn primary">Применить</button><button type="button" class="btn" data-on-click="state.admin.sf=null;state.admin.sanctionsPage=0;render()">Сбросить</button></div></form></section>
    <section class="card" style="margin-top:14px;padding:6px 0"><div class="row" style="padding:12px 18px"><h2 style="margin:0">Журнал санкций</h2><span class="muted">${t('Найдено')}: ${Number(page.totalElements||0)}</span></div>
    ${error?`<div class="empty error-state">${escapeHtml(error)}<br><button class="btn" style="margin-top:12px" data-on-click="render()">Повторить</button></div>`:(page.content||[]).length?sanctionsTable(page.content,true):'<div class="empty">Санкций не найдено.</div>'}
    ${adminPager(Number(page.page||0),Number(page.totalPages||0),'adminSanctionsGo')}</section>`;
}
function adminSanctionsApply(){ const a=aState(); a.sf={userId:document.querySelector('#sfUser').value.trim(),type:document.querySelector('#sfType').value,active:document.querySelector('#sfActive').value}; a.sanctionsPage=0; render(); }
function adminSanctionsGo(p){ state.admin.sanctionsPage=Math.max(0,p); render(); }
