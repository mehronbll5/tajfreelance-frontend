/* =====================================================================
   Stage 9: identity verification and the blue "verified identity" badge.
   Loaded after reports.js and before app.js. The backend decides everything (eligibility, status, who may see
   documents); this file only renders what GET /identity-verification/me and the admin endpoints return.
   The blue badge is NOT the Stage 5 contact badge (verifiedBadge) and is never derived from VIP.
     GET  /identity-verification/me                        own status + requirements + canSubmit
     GET  /identity-verification/me/applications           own history
     POST /identity-verification/applications              multipart application
     POST /identity-verification/applications/{id}/withdraw
     GET  /admin/identity-verifications?status&documentType&q   queue (PENDING oldest first)
     GET  /admin/identity-verifications/statistics
     GET  /admin/identity-verifications/{id}               detail (+ audit, previous applications)
     GET  /admin/identity-verifications/{id}/files/{fileId} document bytes (audited on the server)
     POST /admin/identity-verifications/{id}/approve|reject
     GET  /admin/identity-verifications/users/{userId}     account status, applications, audit
     POST /admin/identity-verifications/users/{userId}/suspend|reinstate
   ===================================================================== */

const IDENTITY_STATUS_LABEL={NOT_VERIFIED:'Не верифицирован',PENDING:'На проверке',VERIFIED:'Личность подтверждена',REJECTED:'Заявка отклонена',SUSPENDED:'Верификация приостановлена'};
const ID_APP_STATUS_LABEL={PENDING:'На проверке',APPROVED:'Одобрена',REJECTED:'Отклонена',WITHDRAWN:'Отозвана'};
const ID_DOC_LABEL={PASSPORT:'Паспорт',NATIONAL_ID:'ID-карта',DRIVER_LICENSE:'Водительское удостоверение',RESIDENCE_PERMIT:'Вид на жительство'};
const ID_REJECT_LABEL={DOCUMENT_UNREADABLE:'Документ плохо читается',DOCUMENT_EXPIRED:'Срок действия документа истёк',DOCUMENT_NOT_SUPPORTED:'Тип документа не поддерживается',NAME_MISMATCH:'Имя не совпадает с документом',SELFIE_MISMATCH:'Селфи не совпадает с документом',INCOMPLETE_SUBMISSION:'Не хватает фото или данных',SUSPECTED_FRAUD:'Подозрение на подделку',OTHER:'Другая причина'};
const ID_FILE_LABEL={DOCUMENT_FRONT:'Лицевая сторона',DOCUMENT_BACK:'Обратная сторона',SELFIE:'Селфи с документом'};
const ID_AUDIT_LABEL={SUBMITTED:'Заявка отправлена',WITHDRAWN:'Заявка отозвана',APPROVED:'Заявка одобрена',REJECTED:'Заявка отклонена',SUSPENDED:'Верификация приостановлена',REINSTATED:'Верификация восстановлена',DOCUMENT_VIEWED:'Документ просмотрен',DOCUMENTS_PURGED:'Файлы удалены по сроку хранения'};
const ID_BLOCK_TEXT={ALREADY_VERIFIED:'Ваша личность уже подтверждена.',PENDING_REVIEW:'Заявка уже на проверке. Мы пришлём уведомление о решении.',SUSPENDED:'Верификация приостановлена администратором. Новая заявка недоступна.',COOLDOWN:'Новую заявку можно отправить позже.',YEARLY_LIMIT:'Достигнут лимит заявок за год.',CONTACT_NOT_VERIFIED:'Сначала подтвердите email или телефон в настройках.',NOT_ELIGIBLE:'Верификация доступна только заказчикам и фрилансерам.',ACCOUNT_NOT_ACTIVE:'Аккаунт неактивен.',SUBMISSIONS_DISABLED:'Приём заявок временно приостановлен.'};
/** Countries offered in the form (ISO 3166-1 alpha-2); the backend accepts any valid code. */
const ID_COUNTRIES=[['TJ','Таджикистан'],['UZ','Узбекистан'],['KG','Кыргызстан'],['KZ','Казахстан'],['TM','Туркменистан'],['AF','Афганистан'],['RU','Россия'],['TR','Турция'],['AE','ОАЭ'],['CN','Китай'],['DE','Германия'],['GB','Великобритания'],['US','США']];

/* Backend English messages -> Russian (checked before the generic Stage 5 table). */
API_ERROR_TEXT.unshift(
  [/already verified/i,'Ваша личность уже подтверждена'],
  [/already under review/i,'Заявка уже находится на проверке'],
  [/at least \d+ years/i,'Верификация доступна с 18 лет'],
  [/already been decided/i,'По этой заявке уже принято решение'],
  [/confirm your e-mail or phone/i,'Сначала подтвердите email или телефон'],
  [/file type not allowed|must be an image/i,'Недопустимый тип файла: загрузите PNG, JPEG, WebP или PDF (селфи — только фото)'],
  [/deleted after the retention period/i,'Файл удалён по истечении срока хранения'],
  [/different file/i,'Для каждой стороны документа и селфи загрузите отдельный файл'],
  [/exceeds the maximum allowed size/i,'Файл слишком большой'],
  [/temporarily unavailable/i,'Верификация временно недоступна. Попробуйте позже'],
  [/please wait before submitting/i,'Новую заявку можно отправить позже'],
  [/too many verification applications/i,'Достигнут лимит заявок на верификацию за год'],
  [/document has expired/i,'Срок действия документа истёк'],
  [/cannot be verified|only an active account/i,'Этот аккаунт нельзя верифицировать'],
  [/already verifies another account/i,'Этот документ уже подтверждает другой аккаунт'],
  [/suspended for this account/i,'Верификация вашего аккаунта приостановлена'],
  [/review your own application/i,'Нельзя проверять собственную заявку'],
  [/comment is required for reason other/i,'Для причины «Другая причина» нужен комментарий'],
  [/countryCode/i,'Выберите страну, выдавшую документ'],
  [/dateOfBirth/i,'Укажите корректную дату рождения'],
  [/documentBack is required/i,'Для этого документа нужна обратная сторона'],
  [/documentFront is required/i,'Загрузите лицевую сторону документа'],
  [/documentNumber/i,'Номер документа: от 4 до 30 латинских букв или цифр'],
  [/documentType is required/i,'Выберите тип документа'],
  [/legalName/i,'Укажите имя как в документе (от 2 до 150 символов, только буквы)'],
  [/selfie is required/i,'Загрузите селфи с документом'],
  [/application not found|document not found/i,'Заявка или файл не найдены']
);
Object.assign(NOTIFICATION_TEXT,{
  IDENTITY_VERIFICATION_SUBMITTED:'Заявка на верификацию отправлена', IDENTITY_VERIFICATION_REQUESTED:'Новая заявка на верификацию личности',
  IDENTITY_VERIFIED:'Ваша личность подтверждена', IDENTITY_REJECTED:'Заявка на верификацию отклонена',
  IDENTITY_SUSPENDED:'Верификация аккаунта приостановлена', IDENTITY_REINSTATED:'Верификация аккаунта восстановлена'
});

/* ---------- the badge ---------- */
const ID_BADGE_SVG='<svg viewBox="0 0 24 24" aria-hidden="true" focusable="false"><path class="id-badge-seal" d="M12 1.8l2.4 1.8 3-.2.9 2.9 2.5 1.7-1 2.8 1 2.8-2.5 1.7-.9 2.9-3-.2L12 22.2l-2.4-1.8-3 .2-.9-2.9-2.5-1.7 1-2.8-1-2.8 2.5-1.7.9-2.9 3 .2z"/><path class="id-badge-check" d="M7.8 12.3l2.8 2.8 5.6-5.8"/></svg>';
/** Blue badge: only when the backend says identityVerified === true. `withLabel` adds the text (profile header). */
function identityBadge(verified, withLabel=false){
  if(verified!==true) return '';
  return withLabel
    ? `<span class="id-badge id-badge-labeled" title="Личность подтверждена администратором">${ID_BADGE_SVG}<span>Личность подтверждена</span></span>`
    : `<span class="id-badge" role="img" aria-label="Личность подтверждена" title="Личность подтверждена">${ID_BADGE_SVG}</span>`;
}
function identityStatusTag(s){
  const v=String(s||'NOT_VERIFIED').toUpperCase();
  const tone=v==='VERIFIED'?'id-tone':v==='PENDING'?'warn':['REJECTED','SUSPENDED'].includes(v)?'danger':'';
  return `<span class="tag ${tone}">${escapeHtml(IDENTITY_STATUS_LABEL[v]||v)}</span>`;
}
function idAppStatusTag(s){
  const v=String(s||'').toUpperCase();
  return `<span class="tag ${v==='APPROVED'?'id-tone':v==='PENDING'?'warn':v==='REJECTED'?'danger':''}">${escapeHtml(ID_APP_STATUS_LABEL[v]||v)}</span>`;
}
function idCountryName(code){ const c=ID_COUNTRIES.find(x=>x[0]===code); return c?c[1]:String(code||'—'); }
function idMegabytes(bytes){ return `${Math.round(Number(bytes||0)/1024/1024*10)/10} МБ`; }

/* ---------- applicant: Кабинет → Верификация личности ---------- */
async function identityPage(){
  let me, history={content:[]};
  try{ [me,history]=await Promise.all([api('/identity-verification/me'),api('/identity-verification/me/applications?page=0&size=10')]); }
  catch(e){ if(e.stale) return ''; return errorState(errText(e)); }
  state.identity=me;
  const status=String(me.status||'NOT_VERIFIED').toUpperCase(), app=me.currentApplication;
  const heroText={
    NOT_VERIFIED:'Подтвердите личность, чтобы получить синий значок. Его видят заказчики и фрилансеры в профиле, поиске, откликах и чатах.',
    PENDING:'Заявка на проверке. Администратор сверит документ и селфи — обычно это занимает до 2 рабочих дней.',
    VERIFIED:'Синий значок отображается рядом с вашим именем на всей платформе.',
    REJECTED:'Заявка отклонена. Исправьте замечание и отправьте новую заявку.',
    SUSPENDED:'Значок временно скрыт администратором.'
  }[status]||'';
  const details=[];
  if(status==='VERIFIED'&&me.verifiedAt) details.push(`<span>Дата подтверждения</span>: ${fmtDay(me.verifiedAt)}`);
  if(status==='SUSPENDED'&&me.suspensionReason) details.push(`<span>Причина</span>: <span data-user-content>${escapeHtml(me.suspensionReason)}</span>`);
  if(app?.status==='REJECTED'){
    details.push(`<span>Причина отказа</span>: ${escapeHtml(ID_REJECT_LABEL[app.rejectionReason]||app.rejectionReason||'—')}`);
    if(app.reviewComment) details.push(`<span>Комментарий</span>: <span data-user-content>${escapeHtml(app.reviewComment)}</span>`);
  }
  const hero=`<section class="card id-hero id-hero-${status.toLowerCase()}">
    <div class="id-hero-icon" aria-hidden="true">${status==='VERIFIED'?ID_BADGE_SVG:tfIcon('shield')}</div>
    <div><div class="row" style="justify-content:flex-start;gap:10px"><h2 style="margin:0">Верификация личности</h2>${identityStatusTag(status)}</div>
    <p class="muted" style="margin:8px 0 0">${heroText}</p>${details.length?`<ul class="id-details">${details.map(d=>`<li>${d}</li>`).join('')}</ul>`:''}
    ${app?.status==='PENDING'?`<div class="row" style="justify-content:flex-start;gap:8px;margin-top:12px"><span class="muted small"><span>Дата отправки</span>: ${fmtDate(app.submittedAt)} · ${escapeHtml(ID_DOC_LABEL[app.documentType]||app.documentType)} ···${escapeHtml(app.documentNumberLast4||'')}</span><button class="btn ghost" data-on-click="withdrawIdentityApplication(${Number(app.id)})">Отозвать заявку</button></div>`:''}</div>
  </section>`;
  let body;
  if(me.canSubmit) body=identityForm(me.requirements||{});
  else{
    const reason=me.submitBlockedReason;
    const when=reason==='COOLDOWN'&&me.nextSubmissionAt?` <span>Доступно с</span> ${fmtDate(me.nextSubmissionAt)}.`:'';
    body=['ALREADY_VERIFIED','PENDING_REVIEW'].includes(reason)?'':`<section class="card id-blocked" role="status"><b>${escapeHtml(ID_BLOCK_TEXT[reason]||'Новая заявка сейчас недоступна.')}</b>${when?`<p class="muted">${when}</p>`:''}${reason==='CONTACT_NOT_VERIFIED'?`<button class="btn" data-on-click="nav('settings')">Подтвердить контакты</button>`:''}</section>`;
  }
  const rows=(history?.content||[]).map(a=>`<div class="listitem"><div><b>${escapeHtml(ID_DOC_LABEL[a.documentType]||a.documentType)} ···${escapeHtml(a.documentNumberLast4||'')}</b>
      <div class="muted small">${fmtDate(a.submittedAt)}${a.reviewedAt?` · <span>Дата решения</span>: ${fmtDate(a.reviewedAt)}`:''}${a.rejectionReason?` · ${escapeHtml(ID_REJECT_LABEL[a.rejectionReason]||a.rejectionReason)}`:''}</div></div>${idAppStatusTag(a.status)}</div>`).join('');
  return `${hero}${body}
    <section class="card id-privacy"><h3>Как мы храним данные</h3><ul>
      <li>Фото документа и селфи видят только администраторы проверки; каждый просмотр записывается в журнал.</li>
      <li>Номер документа не хранится — только последние 4 символа и защищённый отпечаток, чтобы один документ не подтверждал несколько аккаунтов.</li>
      <li>Файлы автоматически удаляются после решения по истечении срока хранения.</li>
      <li>VIP-статус не даёт верификацию: синий значок выдаётся только после проверки документа.</li></ul></section>
    ${rows?`<section class="list card" style="margin-top:18px"><h2>История заявок</h2>${rows}</section>`:''}`;
}
function identityForm(req){
  const types=(req.documentTypes&&req.documentTypes.length?req.documentTypes:[{type:'PASSPORT',backSideRequired:false},{type:'NATIONAL_ID',backSideRequired:true}]);
  const docAccept=(req.documentContentTypes||['image/png','image/jpeg','image/webp','application/pdf']).join(',');
  const selfieAccept=(req.selfieContentTypes||['image/png','image/jpeg','image/webp']).join(',');
  const max=Number(req.maxFileBytes||0);
  const fileField=(id,label,hint,accept,required)=>`<div class="field id-file"><label for="${id}">${label}${required?'':' <span class="muted small">(если есть)</span>'}</label>
      <input id="${id}" type="file" accept="${accept}" ${required?'required':''} data-on-change="previewIdentityFile(this)"><small class="muted">${hint}</small><div class="id-preview" id="${id}Preview"></div></div>`;
  return `<form class="card id-form" id="identityForm" novalidate data-on-submit="submitIdentityApplication(event)" data-max="${max}">
    <h2>Новая заявка</h2>
    <p class="muted">Данные должны совпадать с документом. ${req.minAgeYears?`<span>Минимальный возраст:</span> ${Number(req.minAgeYears)}.`:''}</p>
    <div class="id-grid">
      <div class="field"><label for="idLegalName">Имя и фамилия как в документе</label><input id="idLegalName" maxlength="150" autocomplete="name" required></div>
      <div class="field"><label for="idBirth">Дата рождения</label><input id="idBirth" type="date" required max="${new Date().toISOString().slice(0,10)}"></div>
      <div class="field"><label for="idCountry">Страна выдачи</label><select id="idCountry">${ID_COUNTRIES.map(([c,n])=>`<option value="${c}">${n}</option>`).join('')}</select></div>
      <div class="field"><label for="idType">Тип документа</label><select id="idType" data-on-change="identityTypeChanged()">${types.map(x=>`<option value="${escapeHtml(x.type)}" data-back="${x.backSideRequired?'1':'0'}">${escapeHtml(ID_DOC_LABEL[x.type]||x.type)}</option>`).join('')}</select></div>
      <div class="field"><label for="idNumber">Номер документа</label><input id="idNumber" maxlength="40" autocomplete="off" spellcheck="false" placeholder="Например, A1234567" required></div>
      <div class="field"><label for="idExpires">Действителен до <span class="muted small">(если указано)</span></label><input id="idExpires" type="date"></div>
    </div>
    <div class="id-grid id-files">
      ${fileField('idFront','Лицевая сторона документа',`PNG, JPEG, WebP или PDF · до ${idMegabytes(max)}`,docAccept,true)}
      <div id="idBackWrap">${fileField('idBack','Обратная сторона документа',`PNG, JPEG, WebP или PDF · до ${idMegabytes(max)}`,docAccept,false)}</div>
      ${fileField('idSelfie','Селфи с документом в руке','Лицо и документ хорошо видны · только фото',selfieAccept,true)}
    </div>
    <label class="check-row"><input type="checkbox" id="idConsent" required> <span>Я подтверждаю, что документ принадлежит мне, и согласен на его проверку администрацией TajFreelance.</span></label>
    <div class="auth-alert error id-form-error" id="idFormError" role="alert" aria-live="polite"></div>
    <div class="row" style="justify-content:flex-start;gap:8px"><button class="btn primary" type="submit" id="idSubmit">Отправить на проверку</button></div>
  </form>`;
}
/** Back side is optional for passports and required for the other document types (requirements from the backend). */
function identityTypeChanged(){
  const sel=document.querySelector('#idType'); if(!sel) return;
  const needsBack=sel.selectedOptions?.[0]?.dataset.back==='1';
  const input=document.querySelector('#idBack'); if(input){ input.required=needsBack; }
  const label=document.querySelector('label[for="idBack"]');
  if(label) label.innerHTML=t('Обратная сторона документа')+(needsBack?'':` <span class="muted small">${t('(если есть)')}</span>`);
}
function previewIdentityFile(input){
  const box=document.querySelector('#'+input.id+'Preview'); if(!box) return;
  const f=input.files?.[0]; box.innerHTML='';
  if(!f) return;
  const max=Number(document.querySelector('#identityForm')?.dataset.max||0);
  if(max && f.size>max){ box.innerHTML=`<span class="field-error">${t('Файл слишком большой')}</span>`; return; }
  if(f.type.startsWith('image/')){
    const url=URL.createObjectURL(f);
    box.innerHTML=`<img src="${url}" alt="" data-on-load="URL.revokeObjectURL(this.src)">`;
  }else box.innerHTML=`<span class="muted small">📄 ${escapeHtml(f.name)} · ${escapeHtml(formatFileSize(f.size))}</span>`;
}
/** Client-side checks are only for a faster answer; the server re-validates every field and file. */
function identityFormData(){
  const v=id=>String(document.querySelector('#'+id)?.value||'').trim();
  const file=id=>document.querySelector('#'+id)?.files?.[0]||null;
  const errors=[];
  const legalName=v('idLegalName').replace(/\s+/g,' ');
  if(legalName.length<2) errors.push('Укажите имя как в документе (от 2 до 150 символов, только буквы)');
  if(!v('idBirth')) errors.push('Укажите корректную дату рождения');
  const number=v('idNumber').toUpperCase().replace(/[\s\-./]/g,'');
  if(!/^[A-Z0-9]{4,30}$/.test(number)) errors.push('Номер документа: от 4 до 30 латинских букв или цифр');
  const needsBack=document.querySelector('#idType')?.selectedOptions?.[0]?.dataset.back==='1';
  if(!file('idFront')) errors.push('Загрузите лицевую сторону документа');
  if(needsBack && !file('idBack')) errors.push('Для этого документа нужна обратная сторона');
  if(!file('idSelfie')) errors.push('Загрузите селфи с документом');
  else if(!file('idSelfie').type.startsWith('image/')) errors.push('Селфи должно быть фотографией');
  const max=Number(document.querySelector('#identityForm')?.dataset.max||0);
  if(max && ['idFront','idBack','idSelfie'].some(id=>file(id)&&file(id).size>max)) errors.push('Файл слишком большой');
  if(!document.querySelector('#idConsent')?.checked) errors.push('Подтвердите согласие на проверку документа');
  if(errors.length) return {errors};
  const fd=new FormData();
  fd.append('legalName',legalName); fd.append('dateOfBirth',v('idBirth')); fd.append('countryCode',v('idCountry'));
  fd.append('documentType',v('idType')); fd.append('documentNumber',number);
  if(v('idExpires')) fd.append('documentExpiresOn',v('idExpires'));
  fd.append('documentFront',file('idFront')); if(file('idBack')) fd.append('documentBack',file('idBack')); fd.append('selfie',file('idSelfie'));
  return {data:fd};
}
async function submitIdentityApplication(e){
  e.preventDefault();
  const box=document.querySelector('#idFormError'), btn=document.querySelector('#idSubmit');
  const {errors,data}=identityFormData();
  if(errors){ if(box) box.textContent=errors.map(x=>t(x)).join('. '); return; }
  if(btn){ btn.disabled=true; btn.textContent=t('Отправка...'); }
  try{
    await api('/identity-verification/applications',{method:'POST',body:data});
    toast(t('Заявка отправлена на проверку'));
    try{ state.me=await api('/users/me'); }catch(_){}
    render();
  }catch(err){
    if(box) box.textContent=t(errText(err));
    if(btn){ btn.disabled=false; btn.textContent=t('Отправить на проверку'); }
  }
}
async function withdrawIdentityApplication(id){
  if(!confirm(t('Отозвать заявку на верификацию?'))) return;
  try{ await api(`/identity-verification/applications/${Number(id)}/withdraw`,{method:'POST'}); toast(t('Заявка отозвана')); render(); }
  catch(e){ toast(errText(e)); }
}

/* ---------- admin: queue, application review, account actions ---------- */
function identityAdminFilters(){ return state.admin.identity||(state.admin.identity={status:'PENDING',documentType:'',q:'',page:0}); }
async function adminIdentityQueuePage(){
  const f=identityAdminFilters();
  let page={content:[],totalPages:0,totalElements:0,page:0}, stats=null;
  try{ [page,stats]=await Promise.all([api('/admin/identity-verifications'+qs({status:f.status,documentType:f.documentType,q:f.q,page:f.page,size:20})),api('/admin/identity-verifications/statistics')]); }
  catch(e){ if(e.stale) return ''; return errorState(errText(e)); }
  const cards=stats?[[stats.pendingApplications,'Ожидают проверки'],[stats.verifiedAccounts,'Верифицировано аккаунтов'],[stats.rejectedApplications,'Отклонено заявок'],[stats.suspendedAccounts,'Приостановлено аккаунтов']]:[];
  const rows=(page.content||[]).map(a=>`<tr><td><div class="id-user">${renderAvatar(a.userName||'?',a.userAvatar,'avatar')}<div><b data-user-content>${escapeHtml(a.userName||'—')}</b><div class="muted small">#${Number(a.userId)} · ${escapeHtml(roleLabel(a.userRole))}</div></div></div></td>
      <td>${escapeHtml(ID_DOC_LABEL[a.documentType]||a.documentType)}<div class="muted small">${escapeHtml(idCountryName(a.countryCode))}</div></td>
      <td>${fmtDate(a.submittedAt)}</td><td>${idAppStatusTag(a.status)}${Number(a.otherAccountsWithDocument)>0?`<div><span class="tag danger" title="Этот номер документа встречается в заявках других аккаунтов">⚠ ${t('Документ у другого аккаунта')}</span></div>`:''}</td>
      <td><button class="btn" data-on-click="nav('admin-identity-${Number(a.id)}')">Открыть</button></td></tr>`).join('');
  return `${cards.length?`<div class="dashcards">${cards.map(([v,l])=>`<div class="stat dashcard"><strong>${Number(v||0)}</strong><div class="muted">${l}</div></div>`).join('')}</div>`:''}
    <section class="card" style="padding:20px;margin-top:18px"><form class="admin-filters" data-on-submit="applyIdentityFilters(event)">
      <div class="field"><label for="idfStatus">Статус</label><select id="idfStatus">${Object.entries(ID_APP_STATUS_LABEL).map(([v,l])=>`<option value="${v}" ${f.status===v?'selected':''}>${l}</option>`).join('')}</select></div>
      <div class="field"><label for="idfType">Тип документа</label><select id="idfType"><option value="">Все</option>${Object.entries(ID_DOC_LABEL).map(([v,l])=>`<option value="${v}" ${f.documentType===v?'selected':''}>${l}</option>`).join('')}</select></div>
      <div class="field" style="grid-column:span 2"><label for="idfQ">Поиск</label><input id="idfQ" maxlength="100" value="${escapeHtml(f.q)}" placeholder="Имя в профиле или в документе"></div>
      <div class="field" style="align-self:end"><button class="btn primary" type="submit">Найти</button></div>
    </form></section>
    <section class="card" style="margin-top:18px;padding:0"><div class="table-wrap"><table class="admin-table"><thead><tr><th>Пользователь</th><th>Тип документа</th><th>Дата отправки</th><th>Статус</th><th></th></tr></thead>
      <tbody>${rows||`<tr><td colspan="5"><div class="empty">${f.status==='PENDING'?'Новых заявок нет.':'Заявок не найдено.'}</div></td></tr>`}</tbody></table></div>
      <div style="padding:0 16px 16px">${adminPager(Number(page.page??0),Number(page.totalPages||0),'identityQueueGo')}</div></section>`;
}
function applyIdentityFilters(e){
  e.preventDefault();
  const f=identityAdminFilters();
  f.status=document.querySelector('#idfStatus')?.value||'PENDING'; f.documentType=document.querySelector('#idfType')?.value||'';
  f.q=String(document.querySelector('#idfQ')?.value||'').trim().slice(0,100); f.page=0; render();
}
function identityQueueGo(p){ identityAdminFilters().page=Math.max(0,p); render(); }

/** Object URLs of documents shown on the current admin page; revoked whenever the admin navigates. */
const identityBlobUrls=[];
function revokeIdentityBlobs(){ while(identityBlobUrls.length) URL.revokeObjectURL(identityBlobUrls.pop()); }
async function identityAuthedBlob(path){
  let r=await fetch(`${API_BASE}${path}`,{headers:authHeaders()});
  if(r.status===401 && await refreshAccessToken()) r=await fetch(`${API_BASE}${path}`,{headers:authHeaders()});
  if(!r.ok){ if(r.status===401) handleSessionRevoked(); let m='Не удалось открыть файл'; try{ m=(await r.json()).message||m; }catch(_){} const e=new Error(m); e.status=r.status; throw e; }
  return r.blob();
}
/** Documents are loaded only when the admin asks (each view is audited by the backend). */
async function showIdentityDocument(appId,fileId,btn){
  const box=document.querySelector(`#idDoc-${Number(fileId)}`); if(!box) return;
  if(btn) btn.disabled=true;
  try{
    const blob=await identityAuthedBlob(`/admin/identity-verifications/${Number(appId)}/files/${Number(fileId)}`);
    const url=URL.createObjectURL(blob); identityBlobUrls.push(url);
    box.innerHTML=blob.type==='application/pdf'
      ? `<a class="btn" href="${url}" target="_blank" rel="noopener">${t('Открыть PDF')}</a>`
      : `<a href="${url}" target="_blank" rel="noopener"><img src="${url}" alt="${escapeHtml(t('Документ заявки'))}"></a>`;
  }catch(e){ box.innerHTML=`<span class="field-error">${escapeHtml(t(errText(e)))}</span>`; if(btn) btn.disabled=false; }
}
function idAuditList(list){
  return (list||[]).map(x=>`<div class="listitem"><div><b>${escapeHtml(ID_AUDIT_LABEL[x.action]||x.action)}</b>${x.previousStatus||x.newStatus?` <span class="muted small">${escapeHtml(IDENTITY_STATUS_LABEL[x.previousStatus]||x.previousStatus||'—')} → ${escapeHtml(IDENTITY_STATUS_LABEL[x.newStatus]||x.newStatus||'—')}</span>`:''}
    ${x.detail?`<div class="muted small" data-user-content>${escapeHtml(x.detail)}</div>`:''}<div><small class="muted">${x.performedBy?`<span>Пользователь</span> #${Number(x.performedBy)}`:t('Автоматически')}</small></div></div><small>${fmtDate(x.createdAt)}</small></div>`).join('')||'<div class="empty">Записей нет</div>';
}
function ageOn(dob){ if(!dob) return ''; const d=new Date(dob), n=new Date(); let a=n.getFullYear()-d.getFullYear(); if(n.getMonth()<d.getMonth()||(n.getMonth()===d.getMonth()&&n.getDate()<d.getDate())) a--; return a; }
async function adminIdentityDetailPage(id){
  revokeIdentityBlobs();
  let d;
  try{ d=await api(`/admin/identity-verifications/${Number(id)}`); }
  catch(e){ if(e.stale) return ''; return `<button class="btn" data-on-click="nav('admin-identity')">← Заявки</button>${errorState(errText(e))}`; }
  const u=d.applicant||{}, pending=d.status==='PENDING';
  const field=(l,v)=>`<div><dt>${l}</dt><dd>${v}</dd></div>`;
  const files=(d.files||[]).map(f=>`<figure class="id-doc"><figcaption><b>${escapeHtml(ID_FILE_LABEL[f.kind]||f.kind)}</b> <span class="muted small">${escapeHtml(formatFileSize(f.sizeBytes))}</span></figcaption>
      <div class="id-doc-body" id="idDoc-${Number(f.id)}">${f.purged?`<span class="muted">${t('Файл удалён по истечении срока хранения')}</span>`:`<button class="btn" data-on-click="showIdentityDocument(${Number(d.id)},${Number(f.id)},this)">${t('Показать документ')}</button>`}</div></figure>`).join('');
  const decision=pending?`<section class="card id-decision"><h2>Решение</h2>
      ${d.documentVerifiesAnotherAccount?`<div class="auth-alert error" role="alert">${t('Этот документ уже подтверждает другой аккаунт. Одобрение невозможно.')}</div>`:''}
      <div class="field"><label for="idApproveNote">Комментарий к одобрению <span class="muted small">(виден только администраторам)</span></label><input id="idApproveNote" maxlength="1000"></div>
      <button class="btn primary" ${d.documentVerifiesAnotherAccount?'disabled':''} data-on-click="decideIdentity(${Number(d.id)},'approve')">Одобрить и выдать значок</button>
      <hr>
      <div class="field"><label for="idRejectReason">Причина отказа</label><select id="idRejectReason">${Object.entries(ID_REJECT_LABEL).map(([v,l])=>`<option value="${v}">${l}</option>`).join('')}</select></div>
      <div class="field"><label for="idRejectComment">Комментарий для пользователя</label><textarea id="idRejectComment" maxlength="1000" placeholder="Что нужно исправить"></textarea></div>
      <button class="btn danger" data-on-click="decideIdentity(${Number(d.id)},'reject')">Отклонить</button></section>`:'';
  const prev=(d.previousApplications||[]).map(a=>`<div class="listitem"><div><button class="link-btn" data-on-click="nav('admin-identity-${Number(a.id)}')">#${Number(a.id)} · ${escapeHtml(ID_DOC_LABEL[a.documentType]||a.documentType)}</button><div class="muted small">${fmtDate(a.submittedAt)}</div></div>${idAppStatusTag(a.status)}</div>`).join('');
  return `<button class="btn" data-on-click="nav('admin-identity')">← Заявки</button>
  <div class="id-review">
    <section class="card id-applicant"><div class="profile-head">${renderAvatar(u.name||'?',u.avatar,'avatar avatar-xl')}<div><h2 data-user-content>${escapeHtml(u.name||'—')}</h2>
      <p class="muted">#${Number(u.id)} · ${escapeHtml(roleLabel(u.role))} · ${statusTag(u.accountStatus)}</p>
      <p class="muted small">Email ${u.emailVerified?'✓':'✗'} · <span>Телефон</span> ${u.phoneVerified?'✓':'✗'} · <span>На платформе с</span> ${fmtDay(u.memberSince)}</p></div></div>
      <div class="row" style="justify-content:flex-start;gap:8px"><span>Статус аккаунта</span>: ${identityStatusTag(d.accountIdentityStatus)}<button class="btn ghost" data-on-click="nav('admin-identity-user-${Number(u.id)}')">Верификация пользователя</button><button class="btn ghost" data-on-click="nav('admin-user-${Number(u.id)}')">Карточка пользователя</button></div></section>
    <section class="card"><div class="row"><h2 style="margin:0">Заявка #${Number(d.id)}</h2>${idAppStatusTag(d.status)}</div>
      ${Number(d.otherAccountsWithDocument)>0?`<div class="auth-alert error" role="alert">⚠ ${t('Этот номер документа указан в заявках других аккаунтов')}: ${Number(d.otherAccountsWithDocument)}</div>`:''}
      <dl class="id-facts">${field('Имя в документе',`<span data-user-content>${escapeHtml(d.legalName||'—')}</span>`)}${field('Дата рождения',`${fmtDay(d.dateOfBirth)} (${ageOn(d.dateOfBirth)})`)}${field('Страна выдачи',escapeHtml(idCountryName(d.countryCode)))}${field('Тип документа',escapeHtml(ID_DOC_LABEL[d.documentType]||d.documentType))}${field('Номер документа',`···${escapeHtml(d.documentNumberLast4||'')}`)}${field('Действителен до',d.documentExpiresOn?fmtDay(d.documentExpiresOn):'—')}${field('Дата отправки',fmtDate(d.submittedAt))}${d.reviewedAt?field('Дата решения',`${fmtDate(d.reviewedAt)} · <span>Администратор</span> #${Number(d.reviewedBy)}`):''}${d.rejectionReason?field('Причина отказа',escapeHtml(ID_REJECT_LABEL[d.rejectionReason]||d.rejectionReason)):''}${d.reviewComment?field('Комментарий',`<span data-user-content>${escapeHtml(d.reviewComment)}</span>`):''}</dl>
      <p class="muted small">Сравните имя и дату рождения с документом и лицо на селфи с фото в документе. Каждый просмотр файла записывается в журнал.</p>
      <div class="id-docs">${files||'<div class="empty">Файлов нет</div>'}</div></section>
    ${decision}
    ${prev?`<section class="list card"><h2>Другие заявки пользователя</h2>${prev}</section>`:''}
    <section class="list card"><h2>Журнал действий</h2>${idAuditList(d.audit)}</section>
  </div>`;
}
async function decideIdentity(id, action){
  let body;
  if(action==='approve'){
    if(!confirm(t('Одобрить заявку и выдать синий значок?'))) return;
    body={comment:String(document.querySelector('#idApproveNote')?.value||'').trim()||null};
  }else{
    const reason=document.querySelector('#idRejectReason')?.value, comment=String(document.querySelector('#idRejectComment')?.value||'').trim();
    if(reason==='OTHER' && !comment){ toast(t('Для причины «Другая причина» нужен комментарий')); return; }
    if(!confirm(t('Отклонить заявку?'))) return;
    body={reason,comment:comment||null};
  }
  try{ await api(`/admin/identity-verifications/${Number(id)}/${action}`,{method:'POST',body}); toast(t(action==='approve'?'Заявка одобрена':'Заявка отклонена')); render(); }
  catch(e){ toast(errText(e)); }
}
async function adminIdentityUserPage(userId){
  revokeIdentityBlobs();
  let d;
  try{ d=await api(`/admin/identity-verifications/users/${Number(userId)}`); }
  catch(e){ if(e.stale) return ''; return `<button class="btn" data-on-click="nav('admin-identity')">← Заявки</button>${errorState(errText(e))}`; }
  const s=String(d.status||'NOT_VERIFIED').toUpperCase();
  const apps=(d.applications||[]).map(a=>`<div class="listitem"><div><button class="link-btn" data-on-click="nav('admin-identity-${Number(a.id)}')">#${Number(a.id)} · ${escapeHtml(ID_DOC_LABEL[a.documentType]||a.documentType)}</button><div class="muted small">${fmtDate(a.submittedAt)}</div></div>${idAppStatusTag(a.status)}</div>`).join('');
  const action=s==='VERIFIED'?`<button class="btn danger" data-on-click="identityAccountAction(${Number(userId)},'suspend')">Приостановить верификацию</button>`
    :s==='SUSPENDED'?`<button class="btn primary" data-on-click="identityAccountAction(${Number(userId)},'reinstate')">Восстановить верификацию</button>`:'';
  return `<button class="btn" data-on-click="nav('admin-user-${Number(userId)}')">← Карточка пользователя</button>
    <section class="card" style="padding:22px;margin-top:18px"><div class="row"><h2 style="margin:0">Верификация пользователя #${Number(userId)}</h2>${identityStatusTag(s)}</div>
      <dl class="id-facts">${d.verifiedAt?`<div><dt>Дата подтверждения</dt><dd>${fmtDate(d.verifiedAt)}</dd></div>`:''}${d.suspendedAt?`<div><dt>Дата приостановки</dt><dd>${fmtDate(d.suspendedAt)}</dd></div>`:''}${d.suspensionReason?`<div><dt>Причина</dt><dd data-user-content>${escapeHtml(d.suspensionReason)}</dd></div>`:''}</dl>
      ${action?`<div class="field"><label for="idAccountReason">Причина (обязательно)</label><input id="idAccountReason" maxlength="500"></div>${action}`:''}</section>
    <section class="list card" style="margin-top:18px"><h2>Заявки пользователя</h2>${apps||'<div class="empty">Заявок нет</div>'}</section>
    <section class="list card" style="margin-top:18px"><h2>Журнал действий</h2>${idAuditList(d.audit)}</section>`;
}
async function identityAccountAction(userId, action){
  const reason=String(document.querySelector('#idAccountReason')?.value||'').trim();
  if(!reason){ toast(t('Укажите причину')); return; }
  if(!confirm(t(action==='suspend'?'Скрыть синий значок пользователя?':'Вернуть синий значок пользователю?'))) return;
  try{ await api(`/admin/identity-verifications/users/${Number(userId)}/${action}`,{method:'POST',body:{reason}}); toast(t(action==='suspend'?'Верификация приостановлена':'Верификация восстановлена')); render(); }
  catch(e){ toast(errText(e)); }
}
