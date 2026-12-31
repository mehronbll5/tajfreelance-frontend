const API_BASE = (window.TAJ_API_BASE || 'http://localhost:8080/api/v1').replace(/\/$/, '');
const WS_BASE = (window.TAJ_WS_BASE || API_BASE.replace(/^http/, 'ws').replace(/\/api\/v1$/, '/ws-chat'));

/** "#freelancers?q=x&skills=1,2" -> ['freelancers','q=x&skills=1,2']; pages with filters keep them in the query. */
function splitHash(h){ const s=String(h||''); const i=s.indexOf('?'); return i<0?[s||'home','']:[s.slice(0,i)||'home',s.slice(i+1)]; }
/* Names readable by data-on-* actions (js/events.js); top-level const bindings are not window properties. */
window.TAJ_SCOPE = { get state(){ return state; } };
const state = {
  page: splitHash(location.hash.slice(1))[0],
  language: ['ru','tg','en'].includes(localStorage.getItem('tj_language')) ? localStorage.getItem('tj_language') : 'ru',
  role: localStorage.getItem('tj_role') || 'freelancer',
  accessToken: localStorage.getItem('tj_access_token') || '',
  refreshToken: localStorage.getItem('tj_refresh_token') || '',
  me: null,
  projects: [],
  projectsTotal: 0,
  categories: [],
  dashboardProposalCount: null,
  proposals: [],
  contracts: [],
  conversations: [],
  messages: [],
  notifications: [],
  unreadCount: 0,
  wsNotificationSubscriptionId: null,
  wsReconnectAttempts: 0,
  wsEverConnected: false,
  freelancerSearch: {sort:'rating',skillIds:[],page:0},
  proposalsView: {status:'',page:0},
  reviewsView: {userId:null,sort:'newest',page:0},
  // Stage 5: GET /reviews/eligibility results per contract id, skill id -> name cache, category directory filter
  reviewEligibility: {},
  skillNameCache: {},
  categoryView: {q:'',filter:'all'},
  activeConversationId: null,
  ws: null,
  wsConnected: false,
  wsReconnectTimer: null,
  wsManualClose: false,
  wsSubscriptionId: 0,
  wsChatConversationId: null,
  wsErrorSubscriptionId: null,
  loading: false,
  // BUGFIX: backend now allows each side of a COMPLETED contract to leave
  // exactly one review of the other (see /api/v1/reviews). The frontend had
  // no UI for this at all. reviewedContracts tracks contracts the current
  // session already knows are reviewed (either just submitted, or the
  // server told us so via 409), so the button can hide without needing a
  // dedicated GET endpoint (the backend doesn't expose one).
  reviewedContracts: new Set(),
  openReviewFormId: null,
  // Auth hardening: verification state from GET /auth/verification-status and one-time link tokens.
  verification: null,
  linkToken: '',
  phoneOtpSentTo: '',
  // v4: backend v2 features
  skills: [],
  myProjects: [],
  userCache: {},
  admin: {filters:{}, page:0, historyPage:0, reportsPage:0, skillQuery:''}
};

function t(value){
  return window.TAJ_I18N.translate(value,state.language);
}
function locale(){
  return window.TAJ_I18N.languages[state.language].locale;
}
function languageControl(){
  return `<label class="language-control"><span class="sr-only">Язык</span><select aria-label="Язык" data-on-change="setLanguage(this.value)">${Object.entries(window.TAJ_I18N.languages).map(([code,language])=>`<option value="${code}" ${state.language===code?'selected':''}>${language.label}</option>`).join('')}</select></label>`;
}
function setLanguage(language){
  if(!window.TAJ_I18N.languages[language] || state.language===language)return;
  // Re-render translated labels without discarding in-progress form work or the user's scroll position.
  const roots=[document.querySelector('#app'),document.querySelector('#modal')].filter(Boolean);
  const controlSelector='input,textarea,select';
  const signature=el=>[el.tagName,el.type||'',el.name||'',el.getAttribute?.('aria-label')||'',el.getAttribute?.('placeholder')||''].join('|');
  const fields=roots.flatMap((root,rootIndex)=>{
    const controls=Array.from(root.querySelectorAll?.(controlSelector)||[]);
    return controls.map((el,index)=>({
      rootIndex,tag:el.tagName.toLowerCase(),id:el.id||'',signature:signature(el),
      signatureIndex:controls.slice(0,index).filter(x=>signature(x)===signature(el)).length,
      tagIndex:controls.slice(0,index).filter(x=>x.tagName===el.tagName).length,
      type:el.type||'',value:el.type==='file'?'':el.value,
      files:el.type==='file'?Array.from(el.files||[]):[],
      selectedValues:el.tagName==='SELECT'&&el.multiple?Array.from(el.selectedOptions||[]).map(option=>option.value):null,
      checked:!!el.checked,
      selectionStart:typeof el.selectionStart==='number'?el.selectionStart:null,
      selectionEnd:typeof el.selectionEnd==='number'?el.selectionEnd:null
    }));
  });
  const focusedId=document.activeElement?.id||'';
  const focusedSignature=document.activeElement&&['INPUT','TEXTAREA','SELECT'].includes(document.activeElement.tagName)?signature(document.activeElement):'';
  const focusedRoot=document.activeElement?.closest?.('#modal')?1:0;
  const scrollX=window.scrollX||0,scrollY=window.scrollY||0;
  state.language=language;
  localStorage.setItem('tj_language',language);
  const finish=()=>{
    fields.forEach(saved=>{
      let el=saved.id?document.getElementById(saved.id):null;
      if(!el){
        const root=saved.rootIndex===1?document.querySelector('#modal'):document.querySelector('#app');
        const candidates=Array.from(root?.querySelectorAll?.(controlSelector)||[]);
        const matches=candidates.filter(candidate=>signature(candidate)===saved.signature);
        el=matches[saved.signatureIndex]||candidates.filter(candidate=>candidate.tagName.toLowerCase()===saved.tag)[saved.tagIndex]||null;
      }
      if(!el)return;
      if(saved.type==='file') {
        if(saved.files.length && typeof DataTransfer==='function') {
          try{const transfer=new DataTransfer();saved.files.forEach(file=>transfer.items.add(file));el.files=transfer.files;if(el.id==='chatFile')previewChatFile(el);}catch(_){}
        }
      } else if(saved.selectedValues){
        Array.from(el.options||[]).forEach(option=>{option.selected=saved.selectedValues.includes(option.value);});
      } else el.value=saved.value;
      if(el.type==='checkbox'||el.type==='radio')el.checked=saved.checked;
      if(saved.selectionStart!==null && typeof el.setSelectionRange==='function'){
        try{el.setSelectionRange(saved.selectionStart,saved.selectionEnd)}catch(_){}
      }
    });
    window.TAJ_I18N.translateDom(document.querySelector('#modal'),state.language);
    const focused=focusedId?document.getElementById(focusedId):null;
    if(focused)focused.focus?.({preventScroll:true});
    else if(focusedSignature){
      const root=focusedRoot?document.querySelector('#modal'):document.querySelector('#app');
      const match=Array.from(root?.querySelectorAll?.(controlSelector)||[]).filter(el=>signature(el)===focusedSignature)[0];
      match?.focus?.({preventScroll:true});
    }
    window.scrollTo?.(scrollX,scrollY);
  };
  const result=render();
  Promise.resolve(result).then(finish).catch(()=>{});
  return result;
}
function updateDocumentLanguage(){
  document.documentElement.lang=state.language;
  document.title=t('TajFreelance — Фриланс в Таджикистане');
}

function escapeHtml(value=''){
  return String(value).replace(/[&<>"']/g, c => ({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#039;'}[c]));
}
function money(a,b){
  const x = Number(a || 0).toLocaleString(locale());
  const y = b == null ? '' : ` – ${Number(b).toLocaleString(locale())}`;
  return `${x}${y} ${t('Сомони')}`;
}
function saveAuth(){
  localStorage.setItem('tj_access_token', state.accessToken || '');
  localStorage.setItem('tj_refresh_token', state.refreshToken || '');
  localStorage.setItem('tj_role', state.role || 'freelancer');
}
function clearAuth(keepStorage=false){
  bumpSessionEpoch();
  state.accessToken=''; state.refreshToken=''; state.me=null;
  if(keepStorage) return;
  localStorage.removeItem('tj_access_token');
  localStorage.removeItem('tj_refresh_token');
  localStorage.removeItem('tj_role');
}
function toast(text){
  const el=document.querySelector('#toast');
  if(!el||!text)return;
  el.textContent=t(text); el.classList.add('show');
  setTimeout(()=>el.classList.remove('show'),2500);
}
function nav(p){
  const [page,query]=splitHash(p);
  if(/^admin-user-\d+$/.test(page) && page!==state.page) state.admin.historyPage=0;
  state.page=page; if(typeof applyHashQuery==='function') applyHashQuery(page,query);
  if(location.hash.slice(1)!==p) location.hash=p; else render();
}
function authHeaders(){
  return state.accessToken ? {'Authorization':`Bearer ${state.accessToken}`} : {};
}


/* ---------- STOMP/WebSocket chat ----------
   The backend exposes a native STOMP endpoint at /ws-chat.
   We use the browser WebSocket API directly, so the frontend has no extra
   dependency and works with the existing Spring Boot backend. */
function stompEscape(value=''){
  return String(value)
    .replace(/\\/g,'\\\\')
    .replace(/\r/g,'\\r')
    .replace(/\n/g,'\\n')
    .replace(/:/g,'\\c');
}
function stompFrame(command, headers={}, body=''){
  const lines=[command];
  Object.entries(headers).forEach(([k,v])=>lines.push(`${stompEscape(k)}:${stompEscape(v)}`));
  lines.push('', body);
  return lines.join('\n')+'\0';
}
function parseStompFrame(frame){
  frame=String(frame).replace(/^\n+/, '');
  const split=frame.indexOf('\n\n');
  if(split<0)return null;
  const head=frame.slice(0,split).split('\n');
  const command=head.shift()?.trim();
  const headers={};
  head.forEach(line=>{
    const i=line.indexOf(':');
    if(i>0)headers[line.slice(0,i)]=line.slice(i+1);
  });
  let body=frame.slice(split+2);
  const length=Number(headers['content-length']);
  if(Number.isFinite(length))body=body.slice(0,length);
  return {command,headers,body};
}
function handleStompFrame(frame){
  if(!frame)return;
  if(frame.command==='CONNECTED'){
    state.wsConnected=true;
    const wasReconnect=state.wsEverConnected;
    state.wsEverConnected=true; state.wsReconnectAttempts=0;
    subscribeActiveConversation();
    subscribeChatErrors();
    subscribeNotifications();
    updateChatConnectionUI();
    // Stage 3: after a network interruption fetch what was missed while offline (messages are merged by id).
    if(wasReconnect) resyncAfterReconnect();
    return;
  }
  if(frame.command==='MESSAGE'){
    const destination=frame.headers.destination || '';
    if(destination==='/user/queue/errors'){
      toast(frame.body || 'Ошибка WebSocket-чата');
      return;
    }
    let msg=null;
    try{msg=JSON.parse(frame.body)}catch(_){return;}
    if(destination==='/user/queue/notifications'){ onRealtimeNotification(msg); return; }
    const cid=Number(msg?.conversationId || destination.split('/').pop());
    if(!cid)return;
    onChatMessageArrived(cid,msg);
    return;
  }
  if(frame.command==='ERROR'){
    console.warn('STOMP ERROR:',frame.headers.message||frame.body);
    toast(frame.headers.message||'Ошибка WebSocket-чата');
  }
}
function connectWebSocket(){
  if(!state.accessToken || state.ws || state.wsManualClose)return;
  let socket;
  try{socket=new WebSocket(WS_BASE)}catch(e){scheduleWsReconnect();return;}
  state.ws=socket;
  state.wsChatConversationId=null;
  state.wsErrorSubscriptionId=null;
  state.wsNotificationSubscriptionId=null;
  socket.onopen=()=>{
    socket.send(stompFrame('CONNECT',{
      'accept-version':'1.2',
      'Authorization':`Bearer ${state.accessToken}`,
      'heart-beat':'0,0'
    }));
  };
  socket.onmessage=event=>{
    // STOMP frames are normally text. A WebSocket packet may contain more
    // than one frame, so keep a small buffer on the socket instance.
    socket.__stompBuffer=(socket.__stompBuffer||'')+String(event.data||'');
    const parts=socket.__stompBuffer.split('\0');
    socket.__stompBuffer=parts.pop()||'';
    parts.forEach(raw=>handleStompFrame(parseStompFrame(raw)));
  };
  socket.onerror=()=>{};
  socket.onclose=async()=>{
    if(state.ws===socket)state.ws=null;
    state.wsConnected=false;
    updateChatConnectionUI();
    if(!state.wsManualClose && state.accessToken){
      // A reconnect after an expired access token gets one refresh attempt.
      if(state.refreshToken)await refreshAccessToken();
      scheduleWsReconnect();
    }
  };
}
function scheduleWsReconnect(){
  if(state.wsReconnectTimer || state.wsManualClose || !state.accessToken)return;
  // Exponential back-off (1s, 2s, 4s ... max 30s) with jitter, so a backend restart is not hammered by every tab.
  const delay=wsReconnectDelay(state.wsReconnectAttempts++);
  state.wsReconnectTimer=setTimeout(()=>{
    state.wsReconnectTimer=null;
    connectWebSocket();
  },delay);
}
function disconnectWebSocket(){
  state.wsManualClose=true;
  if(state.wsReconnectTimer){clearTimeout(state.wsReconnectTimer);state.wsReconnectTimer=null;}
  const socket=state.ws;
  state.ws=null; state.wsConnected=false; state.wsChatConversationId=null; state.wsErrorSubscriptionId=null;
  state.wsNotificationSubscriptionId=null; state.wsEverConnected=false; state.wsReconnectAttempts=0;
  if(socket){try{socket.close()}catch(_){} }
}
function subscribeChatErrors(){
  const socket=state.ws;
  if(!socket || socket.readyState!==WebSocket.OPEN || !state.wsConnected || state.wsErrorSubscriptionId)return;
  state.wsSubscriptionId+=1;
  state.wsErrorSubscriptionId=`errors-${state.wsSubscriptionId}`;
  socket.send(stompFrame('SUBSCRIBE',{
    id:state.wsErrorSubscriptionId,
    destination:'/user/queue/errors',
    ack:'auto'
  }));
}
function subscribeNotifications(){
  const socket=state.ws;
  if(!socket || socket.readyState!==WebSocket.OPEN || !state.wsConnected || state.wsNotificationSubscriptionId)return;
  state.wsSubscriptionId+=1;
  state.wsNotificationSubscriptionId=`notifications-${state.wsSubscriptionId}`;
  socket.send(stompFrame('SUBSCRIBE',{
    id:state.wsNotificationSubscriptionId,
    destination:'/user/queue/notifications',
    ack:'auto'
  }));
}
function subscribeActiveConversation(){
  const socket=state.ws;
  const cid=Number(state.activeConversationId);
  if(!socket || socket.readyState!==WebSocket.OPEN || !state.wsConnected || !cid || state.wsChatConversationId===cid)return;
  if(state.wsChatConversationId!==null) unsubscribeActiveConversation();
  state.wsSubscriptionId+=1;
  state.wsChatConversationId=cid;
  const subscriptionId=`chat-${cid}-${state.wsSubscriptionId}`;
  socket.__chatSubscriptions=socket.__chatSubscriptions||{};
  socket.__chatSubscriptions[cid]=subscriptionId;
  socket.send(stompFrame('SUBSCRIBE',{
    id:subscriptionId,
    destination:`/topic/chat/${cid}`,
    ack:'auto'
  }));
}
function unsubscribeActiveConversation(){
  const socket=state.ws;
  if(!socket || socket.readyState!==WebSocket.OPEN || state.wsChatConversationId===null)return;
  const subscriptions=socket.__chatSubscriptions||{};
  const id=subscriptions[state.wsChatConversationId];
  if(id) socket.send(stompFrame('UNSUBSCRIBE',{id}));
  delete subscriptions[state.wsChatConversationId];
  socket.__chatSubscriptions=subscriptions;
  state.wsChatConversationId=null;
}
function sendStompMessage(conversationId,payload){
  const socket=state.ws;
  if(!socket || socket.readyState!==WebSocket.OPEN || !state.wsConnected)return false;
  socket.send(stompFrame('SEND',{
    destination:'/app/chat.sendMessage',
    'content-type':'application/json'
  },JSON.stringify(payload)));
  return true;
}
function updateChatConnectionUI(){
  const el=document.querySelector('#chatConnectionStatus');
  if(!el)return;
  el.textContent=state.wsConnected?`● ${t('Онлайн')}`:`○ ${t('Подключение...')}`;
  el.className=`chat-status ${state.wsConnected?'online':'connecting'}`;
}
let refreshPromise=null;
/* Session epoch: bumped on every logout / revocation / account switch. Responses and token refreshes that
   started under an older epoch are discarded, so data of a previous user never lands in the new session. */
let sessionEpoch=0;
function bumpSessionEpoch(){ sessionEpoch++; refreshPromise=null; }
function refreshAccessToken(){
  if(!refreshPromise){
    const p=performRefreshLocked().finally(()=>{ if(refreshPromise===p) refreshPromise=null; });
    refreshPromise=p;
  }
  return refreshPromise;
}
/* Refresh tokens rotate and the backend revokes the whole family on reuse. Two tabs refreshing with the same token
   would therefore log the user out everywhere. Web Locks serialise the refresh across tabs; after acquiring the lock
   the tab re-reads storage and adopts a rotation another tab already performed instead of reusing the old token. */
function performRefreshLocked(){
  const staleRefresh=state.refreshToken;
  const run=()=>{
    const stored=localStorage.getItem('tj_refresh_token')||'';
    if(stored && stored!==staleRefresh){
      state.refreshToken=stored; state.accessToken=localStorage.getItem('tj_access_token')||'';
      return Promise.resolve(!!state.accessToken);
    }
    return performRefresh();
  };
  const locks=typeof navigator!=='undefined' && navigator.locks;
  return locks && locks.request ? locks.request('tj_token_refresh',run) : run();
}
async function performRefresh(){
  if(!state.refreshToken) return false;
  const epoch=sessionEpoch;
  try{
    const r=await fetch(`${API_BASE}/auth/refresh`,{
      method:'POST', headers:{'Content-Type':'application/json'},
      body:JSON.stringify({refreshToken:state.refreshToken})
    });
    if(epoch!==sessionEpoch) return false;
    if(r.status===401 || r.status===403 || r.status===400){ handleSessionRevoked(); return false; }
    if(!r.ok) return false;
    const data=await r.json();
    if(epoch!==sessionEpoch) return false;
    state.accessToken=data.accessToken || '';
    state.refreshToken=data.refreshToken || state.refreshToken;
    saveAuth();
    return !!state.accessToken;
  }catch(e){ return false; }
}
function staleSessionError(){ const e=new Error(''); e.status=0; e.stale=true; return e; }
async function api(path, options={}, retry=true){
  const epoch=sessionEpoch, usedToken=state.accessToken;
  const opts={...options, headers:{...authHeaders(),...(options.headers||{})}};
  if(opts.body && typeof opts.body !== 'string' && !(opts.body instanceof FormData)){
    opts.headers['Content-Type']='application/json';
    opts.body=JSON.stringify(opts.body);
  }
  let response;
  try{ response=await fetch(`${API_BASE}${path}`,opts); }
  catch(e){ throw new Error('Не удалось подключиться к серверу. Проверьте, что backend запущен на '+API_BASE); }
  if(epoch!==sessionEpoch) throw staleSessionError();
  if(response.status===401 && retry && usedToken){
    // Another request already rotated the tokens while this one was in flight: just retry with the new token.
    if(state.accessToken && state.accessToken!==usedToken) return api(path,options,false);
    if(state.refreshToken && await refreshAccessToken()){
      if(epoch!==sessionEpoch) throw staleSessionError();
      return api(path,options,false);
    }
  }
  if(response.status===401 && usedToken && state.accessToken===usedToken && !path.startsWith('/auth/')) handleSessionRevoked();
  if(!response.ok){
    let message=`Ошибка API: ${response.status}`;
    if(response.status===429){
      const wait=Number(response.headers.get('Retry-After')||0);
      message=wait?`Слишком много попыток. Повторите через ${wait} сек.`:'Слишком много попыток. Попробуйте позже.';
      const err=new Error(message); err.status=429; throw err;
    }
    try{
      const data=await response.json();
      message=data.message || data.error || data.detail || message;
      if(data.errors) message=Object.values(data.errors).join(', ');
    }catch(_){}
    const err=new Error(message); err.status=response.status; throw err;
  }
  if(response.status===204) return null;
  const text=await response.text();
  if(epoch!==sessionEpoch) throw staleSessionError();
  return text ? JSON.parse(text) : null;
}
async function loadPublicData(){
  try{
    const [cats, projects] = await Promise.all([
      api('/categories'),
      api('/projects?page=0&size=20')
    ]);
    state.categories = Array.isArray(cats) ? cats : [];
    state.projects = projects?.content || [];
    state.projectsTotal = Number(projects?.totalElements ?? state.projects.length) || 0;
    return true;
  }catch(e){
    console.warn(e);
    state.projects=[];
    return false;
  }
}
async function loadPrivateData(){
  if(!state.accessToken) return;
  try{
    state.me=await api('/users/me');
    state.role=(state.me?.role || state.role).toLowerCase();
    await Promise.all([loadSkillCatalog(), loadMyProjects()]);
    const [contracts, conversations, notifications] = await Promise.all([
      api('/contracts?page=0&size=50'),
      api('/conversations'),
      api('/notifications?page=0&size=50')
    ]);
    state.contracts=contracts?.content || [];
    state.conversations=conversations || [];
    state.notifications=notifications?.content || [];
    await refreshUnreadCount();
    // Stage 3: one authenticated STOMP connection for the whole session (notifications arrive on every page).
    state.wsManualClose=false; connectWebSocket();
    try{ state.verification=await api('/auth/verification-status'); }catch(_){ state.verification=null; }
    saveAuth();
  }catch(e){ if(!e.stale) console.warn('Private data load:',e.message); }
}
/* E-mail links from the backend: FRONTEND_URL + path + ?token=...
   Supports both path style (/verify-email?token=) and hash style (/?token=...#verify-email). */
const LINK_PAGES=['verify-email','reset-password','forgot-password','login'];
function consumeEmailLink(){
  const params=new URLSearchParams(location.search);
  const token=params.get('token')||'';
  const fromPath=location.pathname.replace(/\/+$/,'').split('/').pop();
  const page=LINK_PAGES.includes(state.page)?state.page:(LINK_PAGES.includes(fromPath)?fromPath:null);
  if(!page && !token) return;
  if(token) state.linkToken=token;
  if(page) state.page=page;
  // Remove the one-time token from the address bar / history immediately.
  let base=location.pathname;
  if(LINK_PAGES.includes(fromPath)) base=base.replace(/\/+$/,'').slice(0,-fromPath.length);
  history.replaceState(null,'',base+'#'+(state.page||'home'));
}
/* A production page talking to a localhost API can never work: say so instead of failing silently. */
function isLocalHost(host){ return /^(localhost|127\.0\.0\.1|\[?::1\]?|0\.0\.0\.0)$/i.test(String(host||'')); }
function apiConfigProblem(){
  let apiHost=''; try{ apiHost=new URL(API_BASE).hostname; }catch(_){ return 'Адрес API указан неверно. Проверьте config.js.'; }
  const pageHost=location.hostname||'';
  if(isLocalHost(apiHost) && pageHost && !isLocalHost(pageHost)) return 'Ошибка конфигурации: сайт открыт не с localhost, а адрес API указывает на localhost. Укажите адрес API в config.js (window.TAJ_API_BASE).';
  if(location.protocol==='https:' && /^http:/i.test(API_BASE)) return 'Ошибка конфигурации: сайт открыт по HTTPS, а адрес API использует HTTP. Укажите https-адрес в config.js.';
  return '';
}
function showConfigBanner(){
  const msg=apiConfigProblem(); if(!msg||document.querySelector('#config-banner')) return;
  document.body.insertAdjacentHTML('afterbegin',`<div id="config-banner" class="config-banner" role="alert">${escapeHtml(t(msg))}</div>`);
}
async function init(){
  showConfigBanner();
  consumeEmailLink();
  if(typeof applyHashQuery==='function') applyHashQuery(state.page,splitHash(location.hash.slice(1))[1]);
  await loadPublicData();
  await loadPrivateData();
  render();
}
function categoryName(id, fallback){
  const c=flattenCategories(state.categories).find(x=>Number(x.id)===Number(id));
  return c ? (typeof catName==='function'?catName(c):c.name) : (fallback || 'Без категории');
}
function normalizedProject(p){
  return {
    ...p,
    category:p.category || categoryName(p.categoryId, p.categoryName),
    desc:p.description || p.desc || '',
    min:p.budgetMin ?? p.min ?? 0,
    max:p.budgetMax ?? p.max ?? 0,
    proposals:p.proposals ?? 0,
    days:p.deadline ? Math.max(1,Math.ceil((new Date(p.deadline)-Date.now())/86400000)) : 30,
    level:p.level || 'Средний'
  };
}
/* ---- Stage 7 UI helpers ---- */
const TF_ICONS={
  star:'<path d="M3 8.5l4.2 3.3L12 5l4.8 6.8L21 8.5l-1.8 9.5H4.8z"/>',
  code:'<path d="m8 8-4 4 4 4M16 8l4 4-4 4M13.5 5l-3 14"/>',
  phone:'<rect x="7" y="3" width="10" height="18" rx="2"/><path d="M11 18h2"/>',
  design:'<path d="M12 3a9 9 0 1 0 0 18c1.2 0 2-.8 2-1.8 0-1.4-1-1.7-1-2.7 0-.9.7-1.5 1.7-1.5H17a4 4 0 0 0 4-4C21 6.5 17 3 12 3Z"/><circle cx="7.5" cy="11" r="1"/><circle cx="10" cy="7" r="1"/><circle cx="15" cy="7.5" r="1"/>',
  text:'<path d="M5 5h14M5 10h14M5 15h9M5 20h6"/>',
  chart:'<path d="M4 20V4M4 20h16M8 16v-4M12 16V8M16 16v-6"/>',
  video:'<rect x="3" y="6" width="13" height="12" rx="2"/><path d="m16 10 5-3v10l-5-3"/>',
  grid:'<rect x="4" y="4" width="7" height="7" rx="1.5"/><rect x="13" y="4" width="7" height="7" rx="1.5"/><rect x="4" y="13" width="7" height="7" rx="1.5"/><rect x="13" y="13" width="7" height="7" rx="1.5"/>',
  chev:'<path d="m9 6 6 6-6 6"/>',
  list:'<path d="M8 6h12M8 12h12M8 18h12M4 6h.01M4 12h.01M4 18h.01"/>',
  users:'<circle cx="9" cy="8" r="3.2"/><path d="M3 20c0-3.3 2.7-6 6-6s6 2.7 6 6M16 5.2a3.2 3.2 0 0 1 0 5.6M18 14.3c1.8.8 3 2.6 3 4.7"/>',
  bell:'<path d="M6 9a6 6 0 1 1 12 0c0 6 2.5 7.5 2.5 7.5h-17S6 15 6 9ZM10 20a2 2 0 0 0 4 0"/>',
  home:'<path d="M4 11 12 4l8 7v9h-5v-6H9v6H4Z"/>',
  login:'<path d="M14 4h5v16h-5M10 8l4 4-4 4M14 12H4"/>',
  plus:'<path d="M12 5v14M5 12h14"/>',
  folder:'<path d="M3 7a2 2 0 0 1 2-2h4l2 2h8a2 2 0 0 1 2 2v8a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2Z"/>',
  file:'<path d="M7 3h7l5 5v13H7ZM14 3v5h5M10 13h6M10 17h6"/>',
  chat:'<path d="M4 5h16v11H9l-5 4Z"/>',
  flag:'<path d="M5 21V4M5 4h11l-2 4 2 4H5"/>',
  user:'<circle cx="12" cy="8" r="4"/><path d="M4 21c0-4.4 3.6-8 8-8s8 3.6 8 8"/>',
  cog:'<circle cx="12" cy="12" r="3"/><path d="M12 3v3M12 18v3M3 12h3M18 12h3M5.6 5.6l2.1 2.1M16.3 16.3l2.1 2.1M18.4 5.6l-2.1 2.1M7.7 16.3l-2.1 2.1"/>',
  shield:'<path d="M12 3 5 6v6c0 4.4 3 7.5 7 9 4-1.5 7-4.6 7-9V6Z"/>',
  tag:'<path d="M3 12V4h8l10 10-8 8Z"/><circle cx="7.5" cy="8.5" r="1"/>'
};
function tfIcon(name){ return `<svg viewBox="0 0 24 24" aria-hidden="true" focusable="false">${TF_ICONS[name]||TF_ICONS.grid}</svg>`; }
const TF_CAT_ICON_ORDER=['code','phone','design','text','chart','video'];
function formatDate(value){ if(!value) return ''; const d=new Date(value); return isNaN(d)?'':d.toLocaleDateString(locale(),{day:'numeric',month:'short',year:'numeric'}); }
function togglePw(id,btn){
  const i=document.getElementById(id); if(!i) return;
  const show=i.type==='password'; i.type=show?'text':'password';
  btn.textContent=t(show?'Скрыть':'Показать'); btn.setAttribute('aria-pressed',String(show));
}
function pwField(id,label,placeholder,autocomplete,extra=''){
  return `<div class="field"><label for="${id}">${label}</label><div class="pw-wrap"><input id="${id}" type="password" placeholder="${placeholder}" autocomplete="${autocomplete}" maxlength="72" ${extra}><button type="button" class="pw-toggle" aria-pressed="false" data-on-click="togglePw('${id}',this)">Показать</button></div></div>`;
}
/** Inline form feedback: marks the field, writes an announced message under it; empty message clears it. */
function fieldError(id,message){
  const input=document.getElementById(id); if(!input) return;
  const wrap=input.closest('.field'); if(!wrap) return;
  let err=wrap.querySelector('.field-error');
  if(!message){ input.removeAttribute('aria-invalid'); input.removeAttribute('aria-describedby'); if(err) err.remove(); return; }
  if(!err){ err=document.createElement('span'); err.className='field-error'; err.id=id+'Err'; err.setAttribute('role','alert'); wrap.appendChild(err); }
  err.textContent=t(message); input.setAttribute('aria-invalid','true'); input.setAttribute('aria-describedby',err.id);
}
function authAlert(message,kind='error'){
  const box=document.getElementById('authAlert'); if(!box) return;
  if(!message){ box.innerHTML=''; return; }
  box.innerHTML=`<div class="auth-alert ${kind}" role="${kind==='error'?'alert':'status'}">${escapeHtml(t(message))}</div>`;
}
function checkAuthField(kind){
  const v=(document.getElementById(kind)?.value||'');
  if(kind==='authEmail') fieldError(kind,v.trim()?'':'Введите email или телефон');
  if(kind==='authPassword'&&document.getElementById('authRole')) fieldError(kind,!v||validPassword(v)?'':'Пароль: 8–72 символа, минимум одна буква и одна цифра');
  if(kind==='authName') fieldError(kind,v.trim()?'':'Введите имя');
}
function setAuthBusy(on){
  const b=document.querySelector('.auth-card .btn.primary'); if(!b) return;
  b.classList.toggle('is-loading',!!on); b.setAttribute('aria-busy',String(!!on));
}
function projectCard(raw){
  const p=normalizedProject(raw);
  const meta=[p.deadline?`${t('Дедлайн:')} ${formatDate(p.deadline)}`:t('Срок не указан'), p.createdAt?`${t('Опубликован')} ${formatDate(p.createdAt)}`:''].filter(Boolean);
  const vip=isVipActive(p.clientVip);
  return `<article class="project card ${vip?'vip-project':''}">
    <div class="row"><span class="tag" data-user-content>${escapeHtml(p.category)}</span>${vip?'<span class="vip-project-tag">'+vipBadge(true)+' <span>VIP-заказчик</span></span>':''}<span class="price">${money(p.min,p.max)}</span></div>
    <h3 data-user-content>${escapeHtml(p.title)}</h3>
    <p data-user-content>${escapeHtml(p.desc)}</p>
    <div class="pmeta">${meta.map(x=>`<span>${escapeHtml(x)}</span>`).join('')}<span>${p.proposals||0} откликов</span></div>
    <div class="project-actions">
      <button class="btn" data-on-click="nav('project-${p.id}')">Подробнее</button>
      <button class="btn primary" data-on-click="openProposal(${p.id})">Откликнуться</button>
    </div>
  </article>`;
}
function mobileNav(){
  const logged=!!state.accessToken, dashboardTarget=isAdmin()?'admin':'dashboard';
  const isCurrent=page=>state.page===page||(page==='categories'&&state.page.startsWith('category-'))||(page==='admin'&&isAdminPage(state.page))||(page==='dashboard'&&['proposals','orders','chat','profile','settings','reports','notifications','identity'].includes(state.page));
  const active=page=>isCurrent(page)?'active':'';
  const current=page=>isCurrent(page)?'aria-current="page"':'';
  return `<nav class="mobile-nav" aria-label="Мобильная навигация">
    <button class="mobile-nav-item ${active('projects')}" ${current('projects')} title="Проекты" data-on-click="nav('projects')"><span class="mn-ico" aria-hidden="true">${tfIcon('list')}</span><small>Проекты</small></button>
    <button class="mobile-nav-item ${active('freelancers')}" ${current('freelancers')} title="Фрилансеры" data-on-click="nav('freelancers')"><span class="mn-ico" aria-hidden="true">${tfIcon('users')}</span><small>Фрилансеры</small></button>
    <button class="mobile-nav-item ${active('categories')}" ${current('categories')} title="Категории" data-on-click="nav('categories')"><span class="mn-ico" aria-hidden="true">${tfIcon('grid')}</span><small>Категории</small></button>
    ${logged?`<button class="mobile-nav-item ${active('notifications')}" ${current('notifications')} title="Уведомления" data-on-click="nav('notifications')"><span class="mn-ico" aria-hidden="true">${tfIcon('bell')}</span><small>Уведомления ${unreadBadge()}</small></button><button class="mobile-nav-item ${active(dashboardTarget)}" ${current(dashboardTarget)} title="Кабинет" data-on-click="nav('${dashboardTarget}')"><span class="mn-ico" aria-hidden="true">${tfIcon('home')}</span><small>Кабинет</small></button>`:`<button class="mobile-nav-item ${active('login')}" ${current('login')} title="Войти" data-on-click="nav('login')"><span class="mn-ico" aria-hidden="true">${tfIcon('login')}</span><small>Войти</small></button><button class="mobile-nav-item ${active('register')}" ${current('register')} title="Регистрация" data-on-click="nav('register')"><span class="mn-ico" aria-hidden="true">${tfIcon('plus')}</span><small>Регистрация</small></button>`}
  </nav>`;
}
function header(){
  const logged=!!state.accessToken;
  const active=(page)=>state.page===page?'active':'';
  const accountButtons=logged ? `${isAdmin()?`<button class="btn ghost" data-on-click="nav('admin')">Админ-панель</button>`:''}<button class="btn" data-on-click="nav('dashboard')">Кабинет</button><button class="btn ghost notif-bell" title="Уведомления" aria-label="Уведомления" data-on-click="nav('notifications')">🔔${unreadBadge()}</button><button class="btn primary" data-on-click="logout()">Выйти</button>` :
      `<button class="btn" data-on-click="nav('login')">Войти</button><button class="btn primary" data-on-click="nav('register')">Регистрация</button>`;
  const menuAccount=logged ? `${isAdmin()?`<button data-on-click="nav('admin')">Админ-панель</button>`:''}<button data-on-click="nav('dashboard')">Кабинет</button><button data-on-click="logout()">Выйти</button>` : `<button data-on-click="nav('login')">Войти</button><button data-on-click="nav('register')">Регистрация</button>`;
  return `<a class="skip-link" href="#main-content">Перейти к содержимому</a><header class="topbar"><div class="container nav">
    <button class="brand" type="button" aria-label="На главную" data-on-click="nav('home')"><img class="brand-logo" src="assets/logo.png" alt="Taj Freelance"></button>
    <button class="nav-burger" type="button" aria-label="Открыть меню" aria-expanded="false" aria-controls="main-links" data-on-click="toggleNavMenu()"><svg viewBox="0 0 24 24" aria-hidden="true" focusable="false"><path d="M4 7h16M4 12h16M4 17h16"/></svg></button>
    <nav class="links" id="main-links" aria-label="Основная навигация">
      <button class="${active('projects')}" ${state.page==='projects'?'aria-current="page"':''} data-on-click="nav('projects')">Проекты</button>
      <button class="${active('freelancers')}" ${state.page==='freelancers'?'aria-current="page"':''} data-on-click="nav('freelancers')">Фрилансеры</button>
      <button class="${state.page==='categories'||state.page.startsWith('category-')?'active':''}" ${(state.page==='categories'||state.page.startsWith('category-'))?'aria-current="page"':''} data-on-click="nav('categories')">Категории</button>
      <button class="${active('how')}" ${state.page==='how'?'aria-current="page"':''} data-on-click="nav('how')">Как это работает</button>
      <div class="links-account">${menuAccount}</div>
    </nav>
    <div class="navright">
      ${languageControl()}
      <input class="searchmini" aria-label="Поиск проектов" placeholder="Поиск проектов..." data-on-keydown="if(event.key==='Enter')searchHeaderProjects(this.value)">
      ${accountButtons}
    </div>
  </div></header>${mobileNav()}`;
}
/* Header collapse is decided by the real content width (long ru/tg labels), not only by the device width. */
function fitHeader(){
  const bar=document.querySelector('.topbar'), nav=bar?.querySelector('.nav'), links=bar?.querySelector('.links'); if(!bar||!nav||!links) return;
  const open=bar.classList.contains('menu-open'); bar.classList.remove('is-collapsed','menu-open');
  const items=[...links.children].filter(el=>!el.classList.contains('links-account')); const first=items[0], last=items[items.length-1];
  const wrapped=first&&last&&Math.abs(first.offsetTop-last.offsetTop)>4;
  if(nav.scrollWidth>nav.clientWidth+1||links.scrollWidth>links.clientWidth+1||wrapped||links.offsetWidth===0&&getComputedStyle(links).display==='none'){ bar.classList.add('is-collapsed'); if(open) bar.classList.add('menu-open'); }
  bar.querySelector('.nav-burger')?.setAttribute('aria-expanded',String(bar.classList.contains('menu-open')));
  // Late web-font loads change label widths: re-check once the buttons are actually resized.
  if(typeof ResizeObserver==='function' && !links.__fitObserved){ links.__fitObserved=true; let pending=0; const ro=new ResizeObserver(()=>{ if(pending) return; pending=requestAnimationFrame(()=>{ pending=0; if(document.body.contains(links)) fitHeader(); else ro.disconnect(); }); }); items.forEach(el=>ro.observe(el)); }
}
function toggleNavMenu(force){
  const bar=document.querySelector('.topbar'); if(!bar) return;
  const open=typeof force==='boolean'?force:!bar.classList.contains('menu-open');
  bar.classList.toggle('menu-open',open);
  const burger=bar.querySelector('.nav-burger'); burger?.setAttribute('aria-expanded',String(open));
  if(open) bar.querySelector('.links button')?.focus?.();
}
window.addEventListener('resize',()=>fitHeader());
document.fonts?.ready?.then?.(()=>fitHeader());
document.addEventListener?.('keydown',e=>{ if(e.key==='Escape'&&document.querySelector('.topbar.menu-open')){ toggleNavMenu(false); document.querySelector('.nav-burger')?.focus?.(); } });
function footer(){
  const logged=!!state.accessToken;
  const link=(label,action)=>`<button type="button" data-on-click="${action}">${label}</button>`;
  return `<footer class="site-footer"><div class="container"><div class="footer-cols">
    <div class="footer-about"><img src="assets/logo.png" alt="Taj Freelance"><p>Платформа, где заказчики и фрилансеры Таджикистана находят друг друга и работают вместе.</p></div>
    <nav class="footer-col" aria-label="О платформе"><h4>О платформе</h4>${link('Как это работает',"nav('how')")}${link('Категории',"nav('categories')")}</nav>
    <nav class="footer-col" aria-label="Фрилансерам"><h4>Фрилансерам</h4>${link('Проекты',"nav('projects')")}${logged?link('Профиль',"nav('profile')"):link('Регистрация',"nav('register')")}</nav>
    <nav class="footer-col" aria-label="Заказчикам"><h4>Заказчикам</h4>${link('Фрилансеры',"nav('freelancers')")}${logged?link('Кабинет',"nav('dashboard')"):link('Создать аккаунт',"nav('register')")}</nav>
    <nav class="footer-col" aria-label="Аккаунт"><h4>Аккаунт</h4>${logged?link('Кабинет',"nav('dashboard')"):link('Войти',"nav('login')")}${logged?'':link('Забыли пароль?',"nav('forgot-password')")}</nav>
  </div><div class="footer-base"><span>© ${new Date().getFullYear()} TajFreelance</span><span>Таджикистан</span></div></div></footer>`;
}
function home(){
  const ordered=state.categories.map(c=>({id:Number(c.id),name:catName(c),desc:catText(c).description,open:c.openProjectCount}));
  const cats=ordered.slice(0,6);
  const latest=state.projects.slice(0,3).map(normalizedProject);
  const total=state.projectsTotal||state.projects.length;
  const facts=[[total,'Открытых проектов'],[state.categories.length,'Категорий']].filter(x=>Number(x[0])>0);
  const board=latest.length?latest.map(p=>`<button type="button" class="board-item" data-on-click="nav('project-${p.id}')"><b data-user-content>${escapeHtml(p.title)}</b><span class="board-meta"><span class="price">${money(p.min,p.max)}</span><span data-user-content>${escapeHtml(p.category)}</span>${p.deadline?`<span>${t('Дедлайн:')} ${formatDate(p.deadline)}</span>`:''}</span></button>`).join('')
    :`<div class="board-empty">Проекты появятся здесь сразу после публикации.<ol><li>Опубликуйте проект</li><li>Получите отклики</li><li>Выберите фрилансера</li><li>Завершите проект</li></ol></div>`;
  const ctaClient=state.accessToken&&roleOf()==='CLIENT'?"openProjectModal()":"nav('register')";
  return `<section class="hero"><div class="container hero-grid"><div>
    <h1>Бизнесу — сильные исполнители. Специалистам — достойные проекты.</h1>
    <p class="lead">TajFreelance соединяет заказчиков и фрилансеров Таджикистана: публикуйте проекты, получайте отклики и ведите работу в одном месте.</p>
    <div class="hero-cta"><button class="btn primary lg" data-on-click="${ctaClient}">Опубликовать проект</button><button class="btn lg" data-on-click="nav('projects')">Найти проекты</button></div>
    <div class="searchbox" role="search"><label class="sr-only" for="homeSearch">Поиск проектов</label><input id="homeSearch" placeholder="Поиск проектов" data-on-keydown="if(event.key==='Enter')searchHome()">
      <label class="sr-only" for="homeCat">Категория</label><select id="homeCat">${categoryOptions('')}</select>
      <button class="btn primary" data-on-click="searchHome()">Найти</button></div>
    ${facts.length?`<ul class="hero-facts">${facts.map(f=>`<li><b>${Number(f[0]).toLocaleString(locale())}</b><span>${f[1]}</span></li>`).join('')}</ul>`:''}
  </div><aside class="board" aria-label="Новые проекты"><div class="board-head"><span><i></i>Новые проекты</span><button class="btn ghost" style="min-height:32px;padding:0 8px" data-on-click="nav('projects')">Все проекты</button></div>${board}</aside></div></section>
  ${cats.length?`<section class="section"><div class="container"><h2>Категории</h2><p class="section-sub">Выберите направление и посмотрите открытые проекты.</p><div class="categories">${cats.map((x,i)=>`<button class="cat" data-on-click="filterCat(${x.id})"><span class="ico">${tfIcon(TF_CAT_ICON_ORDER[i])}</span><b data-user-content>${escapeHtml(x.name)}</b><small class="muted" data-user-content>${x.desc?escapeHtml(x.desc.length>70?x.desc.slice(0,67)+'…':x.desc):(Number(x.open)>0?`${Number(x.open)} ${t('открытых проектов')}`:t('Смотреть проекты'))}</small><span class="chev">${tfIcon('chev')}</span></button>`).join('')}</div><div style="margin-top:16px"><button class="btn ghost" data-on-click="nav('categories')">Все категории</button></div></div></section>`:''}
  <section class="section alt"><div class="container"><h2>Как это работает</h2><p class="section-sub">Четыре шага от задачи до результата.</p><ol class="steps"><li><h3>Опубликуйте проект</h3><p>Опишите задачу, бюджет и срок.</p></li><li><h3>Получите отклики</h3><p>Фрилансеры предложат цену, срок и подход.</p></li><li><h3>Выберите исполнителя</h3><p>Сравните профили, рейтинг и отзывы.</p></li><li><h3>Завершите проект</h3><p>Принимайте работу по этапам и оставьте отзыв.</p></li></ol></div></section>
  <section class="section"><div class="container"><div class="page-head" style="align-items:center"><h2 style="margin:0">Последние проекты</h2><button class="btn ghost" data-on-click="nav('projects')">Смотреть все</button></div><div class="projects">${state.projects.slice(0,4).map(projectCard).join('') || '<div class="empty card">Пока нет опубликованных проектов.</div>'}</div></div></section>
  <section class="section" style="padding-top:0"><div class="container"><div class="cta-band"><div><h2>Начните работу на TajFreelance</h2><p>Создайте аккаунт заказчика или фрилансера.</p></div><div class="hero-cta" style="margin:0"><button class="btn primary lg" data-on-click="nav('register')">Создать аккаунт</button><button class="btn lg" data-on-click="nav('how')">Как это работает</button></div></div></div></section>${footer()}`;
}
/* ---------- Project feed: server-side search + pagination (GET /projects?q&categoryId&budgetMin&budgetMax&sort&page&size) ---------- */
const PROJECT_PAGE_SIZE=20;
const PROJECT_SORTS=[['newest','Сначала новые'],['budget_desc','Бюджет: по убыванию'],['budget_asc','Бюджет: по возрастанию'],['deadline','Ближайший дедлайн']];
function defaultProjectFilters(){ return {q:'',categoryId:'',budgetMin:'',budgetMax:'',sort:'newest'}; }
function cleanBudget(v){ const s=String(v??'').trim(); if(s==='') return ''; const n=Number(s); return Number.isFinite(n)&&n>=0?String(Math.floor(n)):''; }
function projectFiltersFromQuery(query){
  const p=new URLSearchParams(query||''); const sort=p.get('sort')||'newest'; const cat=Number(p.get('categoryId'));
  return {q:(p.get('q')||'').trim().slice(0,100),categoryId:Number.isInteger(cat)&&cat>0?String(cat):'',budgetMin:cleanBudget(p.get('budgetMin')),budgetMax:cleanBudget(p.get('budgetMax')),sort:PROJECT_SORTS.some(([v])=>v===sort)?sort:'newest'};
}
function projectFiltersToQuery(f){
  const u=new URLSearchParams();
  if(f.q) u.set('q',f.q); if(f.categoryId) u.set('categoryId',f.categoryId);
  if(f.budgetMin!=='') u.set('budgetMin',f.budgetMin); if(f.budgetMax!=='') u.set('budgetMax',f.budgetMax);
  if(f.sort&&f.sort!=='newest') u.set('sort',f.sort);
  return u.toString();
}
function projectSearchPath(f,page){
  return '/projects'+qs({q:f.q,categoryId:f.categoryId,budgetMin:f.budgetMin,budgetMax:f.budgetMax,sort:f.sort||'newest',page:Math.max(0,Number(page)||0),size:PROJECT_PAGE_SIZE});
}
function projectFeedState(){
  return state.projectFeed||(state.projectFeed={filters:defaultProjectFilters(),items:[],page:0,totalPages:0,total:0,loading:false,error:'',key:null,seq:0});
}
function projects(){
  const f=projectFeedState().filters;
  return `<div class="page"><div class="container"><div class="page-head"><div><div class="eyebrow">Рынок проектов</div><h1>Проекты</h1></div>${roleOf()==='CLIENT'&&state.accessToken?'<button class="btn primary" data-on-click="openProjectModal()">+ Создать проект</button>':''}</div>
  <div class="layout"><aside class="filters card"><h3>Фильтры</h3><div class="field"><label for="projectSearch">Поиск</label><input id="projectSearch" type="search" maxlength="100" placeholder="Название проекта" value="${escapeHtml(f.q)}" data-on-input="onProjectFilterInput()"></div>
  <div class="field"><label for="catFilter">Категория</label><select id="catFilter" data-on-change="onProjectFilterInput(true)">${categoryOptions(f.categoryId)}</select></div>
  <div class="field-pair"><div class="field"><label for="budgetMinFilter">Бюджет от</label><input id="budgetMinFilter" type="number" min="0" inputmode="numeric" placeholder="0" value="${escapeHtml(f.budgetMin)}" data-on-input="onProjectFilterInput()"></div>
  <div class="field"><label for="budgetFilter">Бюджет до</label><input id="budgetFilter" type="number" min="0" inputmode="numeric" placeholder="50 000" value="${escapeHtml(f.budgetMax)}" data-on-input="onProjectFilterInput()"></div></div>
  <div class="field"><label for="sortFilter">Сортировка</label><select id="sortFilter" data-on-change="onProjectFilterInput(true)">${PROJECT_SORTS.map(([v,l])=>`<option value="${v}" ${f.sort===v?'selected':''}>${l}</option>`).join('')}</select></div>
  <button class="btn" data-on-click="clearFilters()">Очистить</button></aside><main><div id="projectFeed" class="feed" aria-live="polite" aria-busy="false"></div></main></div></div></div>`;
}
function readProjectFilterInputs(){
  const v=id=>document.querySelector('#'+id)?.value??'';
  let budgetMin=cleanBudget(v('budgetMinFilter')), budgetMax=cleanBudget(v('budgetFilter'));
  if(budgetMin!==''&&budgetMax!==''&&Number(budgetMin)>Number(budgetMax)) [budgetMin,budgetMax]=[budgetMax,budgetMin];
  const sort=v('sortFilter')||'newest';
  return {q:String(v('projectSearch')).trim().slice(0,100),categoryId:v('catFilter')?String(Number(v('catFilter'))||''):'',budgetMin,budgetMax,sort:PROJECT_SORTS.some(([x])=>x===sort)?sort:'newest'};
}
let projectFilterTimer=null;
/* Text and budget inputs are debounced (300 ms); selects apply immediately. */
function onProjectFilterInput(immediate){
  clearTimeout(projectFilterTimer);
  const apply=()=>{ projectFeedState().filters=readProjectFilterInputs(); syncProjectHash(); loadProjectFeed(false); };
  if(immediate) apply(); else projectFilterTimer=setTimeout(apply,300);
}
function syncProjectHash(){
  if(state.page!=='projects') return;
  const q=projectFiltersToQuery(projectFeedState().filters), target='projects'+(q?'?'+q:'');
  if(location.hash.slice(1)!==target) history.replaceState(null,'','#'+target);
}
async function loadProjectFeed(append){
  const feed=projectFeedState(); const seq=++feed.seq; const page=append?feed.page+1:0;
  feed.loading=true; feed.error=''; if(!append){ feed.items=[]; feed.key=projectFiltersToQuery(feed.filters); }
  paintProjectFeed();
  try{
    const r=await api(projectSearchPath(feed.filters,page));
    if(seq!==feed.seq) return;
    const content=Array.isArray(r?.content)?r.content:[];
    feed.items=append?feed.items.concat(content):content;
    feed.page=Number.isFinite(Number(r?.page))?Number(r.page):page;
    feed.totalPages=Number(r?.totalPages??(content.length?page+1:0))||0;
    feed.total=Number(r?.totalElements??feed.items.length)||0;
  }catch(e){
    if(seq!==feed.seq||e?.stale) return;
    feed.error=errText(e); if(!append) feed.key=null;
  }
  feed.loading=false; paintProjectFeed();
}
function projectFeedRow(p){
  return `<article class="project-row ${isVipActive(p.clientVip)?'vip-project':''}"><div class="row"><span class="tag" data-user-content>${escapeHtml(p.category)}</span>${isVipActive(p.clientVip)?'<span class="vip-project-tag">'+vipBadge(true)+' <span>VIP-заказчик</span></span>':''}<span class="price">${money(p.min,p.max)}</span></div><h3 data-user-content>${escapeHtml(p.title)}</h3><p class="muted" data-user-content>${escapeHtml(p.desc)}</p><div class="pmeta"><span>${p.deadline?t('Дедлайн:')+' '+formatDate(p.deadline):t('Срок не указан')}</span>${p.createdAt?`<span>${t('Опубликован')} ${formatDate(p.createdAt)}</span>`:''}<span>${p.proposals||0} откликов</span></div><div class="project-actions"><button class="btn" data-on-click="nav('project-${p.id}')">Открыть</button><button class="btn primary" data-on-click="openProposal(${p.id})">Откликнуться</button></div></article>`;
}
function paintProjectFeed(){
  const el=document.querySelector('#projectFeed'); if(!el) return;
  const feed=projectFeedState(); const rows=feed.items.map(normalizedProject);
  const more=!feed.loading&&!feed.error&&feed.page+1<feed.totalPages;
  let html=rows.length||feed.loading?(rows.length?`<p class="muted feed-count">Найдено проектов: ${Number(feed.total)}</p>`:'')+rows.map(projectFeedRow).join(''):'';
  if(feed.loading) html+=`<div class="feed-loading card" role="status"><span class="spinner" aria-hidden="true"></span><span>Загрузка проектов…</span></div>`;
  else if(feed.error) html+=`<div class="empty card feed-error" role="alert"><p>Не удалось загрузить проекты.</p><p class="muted">${escapeHtml(feed.error)}</p><button class="btn" data-on-click="loadProjectFeed(${rows.length?'true':'false'})">Повторить</button></div>`;
  else if(!rows.length) html=`<div class="empty card">По заданным фильтрам проекты не найдены.</div>`;
  if(more) html+=`<div class="feed-more"><button class="btn" data-on-click="loadProjectFeed(true)">Показать ещё</button></div>`;
  el.innerHTML=html; el.setAttribute('aria-busy',String(!!feed.loading));
  window.TAJ_I18N.translateDom(el,state.language);
}
function renderProjectFeed(){
  const feed=projectFeedState();
  // Filters requested from another page (home search, header search, category cards) replace the current ones.
  const pending=state.pendingProjectFilter; state.pendingProjectFilter=null;
  if(pending){
    feed.filters={...defaultProjectFilters(),q:String(pending.q??'').trim().slice(0,100),categoryId:pending.categoryId?String(Number(pending.categoryId)||''):''};
    const s=document.querySelector('#projectSearch'); if(s) s.value=feed.filters.q;
    const c=document.querySelector('#catFilter'); if(c) c.value=feed.filters.categoryId;
    ['budgetMinFilter','budgetFilter'].forEach(id=>{const e=document.querySelector('#'+id); if(e) e.value='';});
    const so=document.querySelector('#sortFilter'); if(so) so.value='newest';
  }
  syncProjectHash();
  if(feed.key!==projectFiltersToQuery(feed.filters)||(!feed.items.length&&!feed.loading&&!feed.error)) loadProjectFeed(false);
  else paintProjectFeed();
}
function clearFilters(){
  clearTimeout(projectFilterTimer);
  ['projectSearch','budgetMinFilter','budgetFilter'].forEach(id=>{const e=document.querySelector('#'+id);if(e)e.value=''});
  const c=document.querySelector('#catFilter');if(c)c.value=''; const so=document.querySelector('#sortFilter'); if(so) so.value='newest';
  projectFeedState().filters=defaultProjectFilters(); syncProjectHash(); loadProjectFeed(false);
}
async function detail(id){
  let p=state.projects.find(x=>Number(x.id)===Number(id));
  if(!p){try{p=await api(`/projects/${id}`)}catch(e){}}
  if(!p)return `<div class="page"><div class="container empty card">Проект не найден</div></div>`;
  p=normalizedProject(p);
  await getPublicUser(p.clientId);
  // BUGFIX: the backend exposes GET /projects/{id}/proposals + POST
  // /proposals/{id}/accept for the project owner (role=CLIENT), but the
  // frontend never called either — there was no way for a client to see
  // who applied to their project or accept anyone, so a contract could
  // never be created through the UI. Load proposals only for the owner.
  const isOwner = state.accessToken && String(state.me?.role).toUpperCase()==='CLIENT' && Number(p.clientId)===Number(state.me?.id);
  let proposalsHtml='';
  if(isOwner){
    let proposals=[];
    try{ proposals = await api(`/projects/${p.id}/proposals`); }catch(e){ /* not fatal for the rest of the page */ }
    await Promise.all(proposals.map(pr=>getPublicUser(pr.freelancerId)));
    proposalsHtml = `<section class="card" style="margin-top:18px;padding:22px"><h3>Отклики на проект (${proposals.length})</h3>${proposals.length?proposals.map(pr=>`<div class="listitem"><div><b>${userLink(pr.freelancerId,`Фрилансер #${pr.freelancerId}`)}</b><div class="muted">${money(pr.price)} · ${pr.deliveryDays} дней</div>${pr.coverLetter?`<p class="muted" style="margin-top:6px">${escapeHtml(pr.coverLetter)}</p>`:''}</div><div style="display:flex;align-items:center;gap:10px"><span class="tag ${statusTone(pr.status)}">${escapeHtml(PROPOSAL_STATUS_LABEL[pr.status]||pr.status)}</span>${pr.status==='PENDING'?`<button class="btn primary" data-on-click="acceptProposal(${pr.id},${p.id})">Принять</button>`:''}</div></div>`).join(''):'<div class="empty">Пока никто не откликнулся.</div>'}</section>`;
  }
  return `<div class="page"><div class="container"><button class="btn" data-on-click="nav('projects')">← Назад к проектам</button><div class="detail" style="margin-top:18px"><main class="detail-main card ${isVipActive(p.clientVip)?'vip-project':''}"><span class="tag" data-user-content>${escapeHtml(p.category)}</span>${isVipActive(p.clientVip)?' <span class="vip-project-tag">'+vipBadge(true)+' <span>VIP-заказчик</span></span>':''}<h1 data-user-content>${escapeHtml(p.title)}</h1><p class="muted">Статус: ${escapeHtml(PROJECT_STATUS[p.status]||p.status||'—')}</p><div class="divider"></div><h3>Описание проекта</h3><p data-user-content>${escapeHtml(p.desc)}</p></main><aside class="detail-side card"><div class="muted">Бюджет</div><h2>${money(p.min,p.max)}</h2><div class="divider"></div>${isOwner?(p.status==='CREATED'?`<button class="btn" style="width:100%" data-on-click="openEditProject(${p.id})">Изменить проект</button><button class="btn ghost" style="width:100%;margin-top:8px" data-on-click="cancelProject(${p.id})">Отменить проект</button><div class="divider"></div>`:''):(roleOf()==='FREELANCER'||!state.accessToken)&&p.status==='CREATED'?`<button class="btn primary" style="width:100%" data-on-click="openProposal(${p.id})">Откликнуться на проект</button><div class="divider"></div>`:''}<b>Информация</b><p class="muted">Дедлайн: ${p.deadline?new Date(p.deadline).toLocaleDateString(locale()):'не указан'}<br>Статус: ${escapeHtml(PROJECT_STATUS[p.status]||p.status||'—')}<br>Заказчик: ${userLink(p.clientId,`#${p.clientId}`)}</p>${state.accessToken&&!isOwner?`<button class="btn ghost" style="width:100%" data-on-click="openReportModal('PROJECT',${p.id})">Пожаловаться</button>`:''}</aside></div>${proposalsHtml}</div></div>`;
}
async function acceptProposal(proposalId, projectId){
  try{
    await api(`/proposals/${proposalId}/accept`,{method:'POST'});
    toast('Отклик принят, сделка создана');
    await Promise.all([loadPrivateData(),loadPublicData()]);
    nav(`project-${projectId}`);
  }catch(e){ toast(e.message); }
}
function how(){
  const steps=[['Создайте аккаунт','Выберите роль: заказчик или фрилансер.'],['Создайте проект','Заказчик публикует задачу с бюджетом и сроком.'],['Отправьте отклик','Фрилансер предлагает цену, срок и сопроводительное письмо.'],['Общайтесь и работайте','Сделка, этапы, уведомления и чат — в одном месте.']];
  return `<div class="page"><div class="container"><div class="page-head"><h1>Как это работает</h1></div><ol class="steps">${steps.map(x=>`<li><h3>${x[0]}</h3><p>${x[1]}</p></li>`).join('')}</ol><div style="margin-top:24px" class="hero-cta"><button class="btn primary lg" data-on-click="nav('register')">Создать аккаунт</button><button class="btn lg" data-on-click="nav('projects')">Смотреть проекты</button></div></div></div>${footer()}`;
}
async function dashboard(){
  if(!state.accessToken)return auth('login');
  // Keep contracts/notifications fresh when the user opens a dashboard page (the other side may have acted).
  if(!isAdminPage(state.page) && ['dashboard','orders','notifications','projects'].includes(state.page) && Date.now()-(state.lastPrivateLoad||0)>3000){
    state.lastPrivateLoad=Date.now(); await loadPrivateData();
  }
  const body=isAdminPage(state.page)?await adminPage():await dashboardBody();
  const me=state.me||{};
  return `<a class="skip-link" href="#main-content">Перейти к содержимому</a><div class="dashboard"><aside class="sidebar"><button class="brand side-brand" type="button" aria-label="На главную" data-on-click="nav('home')"><img class="brand-logo" src="assets/logo.png" alt="Taj Freelance"></button><nav aria-label="Кабинет" class="side-nav">${sidebarItems().map(x=>`<button class="sidebtn ${state.page===x[0]?'active':''}" ${state.page===x[0]?'aria-current="page"':''} data-on-click="nav('${x[0]}')"><span class="si" aria-hidden="true">${tfIcon(TF_SIDE_ICON[x[0]]||'grid')}</span><span class="sl">${x[1]}</span>${x[0]==='notifications'?unreadBadge():''}</button>`).join('')}</nav><div style="margin-top:auto"><button class="sidebtn" data-on-click="logout()">Выйти</button></div></aside><main class="dashmain ${state.page==='chat'?'dashmain-chat':''}" id="main-content" tabindex="-1"><div class="page-head"><div><h1>${pageTitle()}</h1></div><div class="dashboard-tools">${languageControl()}<span class="tag">${escapeHtml(roleLabel(me.role||state.role))}</span></div></div>${body}</main></div>${mobileNav()}`;
}
const TF_SIDE_ICON={dashboard:'grid',admin:'grid',projects:'folder',proposals:'file',orders:'file',chat:'chat',reports:'flag',notifications:'bell',profile:'user',settings:'cog','admin-users':'users','admin-skills':'tag','admin-categories':'folder','admin-reports':'flag','admin-sanctions':'shield',identity:'shield','admin-identity':'shield','admin-vip':'star'};
const PROPOSAL_STATUS_LABEL={PENDING:'На рассмотрении',ACCEPTED:'Принят',REJECTED:'Отклонён',WITHDRAWN:'Отозван'};
/** Semantic tone for status badges: success / warn / danger / info. */
function statusTone(v){v=String(v||'').toUpperCase();return ['COMPLETED','ACCEPTED','ACTIVE','CREATED','RESOLVED'].includes(v)?'success':['PENDING','UNDER_REVIEW','PENDING_REVIEW','CHANGES_REQUESTED','WAITING_FOR_INFORMATION'].includes(v)?'warn':['CANCELLED','REJECTED','WITHDRAWN','BLOCKED'].includes(v)?'danger':'';}
function roleLabel(r){ const k=String(r||'').toUpperCase(); return t(k==='CLIENT'?'Заказчик':k==='FREELANCER'?'Фрилансер':k==='ADMIN'?'Администратор':k); }
function sidebarItems(){
  if(isAdmin()) return [['admin','Обзор'],['admin-users','Пользователи'],['admin-identity','Верификация'],['admin-vip','VIP'],['admin-skills','Навыки'],['admin-categories','Категории'],['admin-reports','Жалобы и сделки'],['admin-sanctions','Санкции'],['notifications','Уведомления'],['profile','Профиль'],['settings','Настройки']];
  const items=[['dashboard','Панель управления'],['projects',roleOf()==='CLIENT'?'Мои проекты':'Проекты']];
  if(roleOf()==='FREELANCER') items.push(['proposals','Отклики']);
  return items.concat([['orders','Сделки'],['chat','Сообщения'],['reports','Мои жалобы'],['notifications','Уведомления'],['profile','Профиль'],['identity','Верификация личности'],['settings','Настройки']]);
}
function pageTitle(){
  if(/^admin-user-\d+$/.test(state.page)) return 'Карточка пользователя';
  if(/^admin-identity-(user-)?\d+$/.test(state.page)) return 'Верификация личности';
  if(/^admin-report-\d+$/.test(state.page)||/^report-\d+$/.test(state.page)) return 'Жалоба';
  return ({chat:'Сообщения','admin-vip':'Управление VIP',dashboard:'Панель управления',projects:roleOf()==='CLIENT'?'Мои проекты':'Проекты',proposals:'Отклики',orders:'Сделки',notifications:'Уведомления',profile:'Профиль',settings:'Настройки',admin:'Админ-панель','admin-skills':'Навыки','admin-users':'Пользователи','admin-categories':'Категории','admin-reports':'Жалобы и сделки','admin-sanctions':'Санкции',reports:'Мои жалобы',identity:'Верификация личности','admin-identity':'Верификация личности'}[state.page]||'Кабинет');
}
async function dashboardBody(){
  if(state.page==='chat') return await chat();
  if(state.page==='profile') return await profilePage();
  if(state.page==='identity') return await identityPage();
  if(state.page==='reports') return await myReportsPage();
  if(/^report-\d+$/.test(state.page)) return await reportDetailsPage(Number(state.page.slice(7)));
  if(state.page==='proposals') return await myProposalsPage();
  if(state.page==='orders') await loadReviewEligibility();
  if(state.page==='orders') return `<section class="list card"><h2>Сделки</h2>${state.contracts.length?state.contracts.map(x=>{
    const id=Number(x.id);
    const eligibility=state.reviewEligibility[id];
    const done=String(x.status).toUpperCase()==='COMPLETED' && (!eligibility || eligibility==='CAN_REVIEW' || eligibility==='ALREADY_REVIEWED');
    const reviewed=state.reviewedContracts.has(id) || eligibility==='ALREADY_REVIEWED';
    const formOpen=state.openReviewFormId===id;
    return `<div class="listitem contract-item">
      <div class="contract-row">
        <div><b data-user-content>${escapeHtml(findProject(x.projectId)?.title||`Проект #${x.projectId}`)}</b><div class="muted">${money(x.amount)} · ${escapeHtml(CONTRACT_STATUS[x.status]||x.status)}</div></div>
        ${statusTag(x.status)}
        <button class="btn" data-on-click="nav('contract-${id}')">${Number(x.freelancerId)===Number(state.me?.id)&&x.status==='IN_PROGRESS'?'Сдать работу':'Открыть'}</button>
        ${done && !reviewed?`<button class="btn ${formOpen?'':'ghost'}" data-on-click="toggleReviewForm(${id})">${formOpen?'Отмена':'Оставить отзыв'}</button>`:''}
        ${done && reviewed?`<span class="tag success">✓ Отзыв оставлен</span>`:''}
      </div>
      ${formOpen?`<form class="review-form" id="reviewForm-${id}" data-rating="0" data-on-submit="submitReview(event, ${id})">
        <div class="review-rating" id="reviewStars-${id}" role="group" aria-label="Оценка от 1 до 5">${[1,2,3,4,5].map(n=>`<button type="button" class="star-btn" data-value="${n}" aria-pressed="false" data-on-click="setReviewRating(${id},${n})" title="${n} из 5" aria-label="${n} из 5">★</button>`).join('')}</div>
        <label class="sr-only" for="reviewText-${id}">Комментарий</label><textarea id="reviewText-${id}" maxlength="2000" placeholder="Расскажите, как прошла работа (необязательно)"></textarea>
        <small class="muted">Отзыв появится в публичном профиле и не может быть изменён после отправки.</small>
        <div class="row" style="gap:8px;justify-content:flex-start">
          <button type="submit" class="btn primary">Отправить отзыв</button>
          <button type="button" class="btn ghost" data-on-click="toggleReviewForm(${id})">Отмена</button>
        </div>
      </form>`:''}
    </div>`;
  }).join(''):'<div class="empty">Сделок пока нет.</div>'}</section>`;
  if(state.page==='notifications') return notificationsSection();
  if(state.page==='projects') return myProjectsSection();
  if(state.page==='settings') return `<section class="card" style="padding:25px"><h2>Настройки</h2><p class="muted">Адрес API: ${escapeHtml(API_BASE)}</p><button class="btn" data-on-click="loadPrivateData().then(render)">Обновить данные</button></section>${verificationSection()}${securitySection()}`;
  if(isAdmin()) return adminOverviewPage();
  return await userDashboardHome();
}
async function userDashboardHome(){
  const client=roleOf()==='CLIENT';
  const activeContracts=state.contracts.filter(c=>['IN_PROGRESS','UNDER_REVIEW'].includes(String(c.status).toUpperCase()));
  const completedContracts=state.contracts.filter(c=>String(c.status).toUpperCase()==='COMPLETED');
  let firstValue,firstLabel,secondValue,secondLabel,thirdValue,thirdLabel;
  let projectsForList=[];
  if(client){
    projectsForList=state.myProjects.slice(0,4);
    const activeProjects=state.myProjects.filter(p=>String(p.status).toUpperCase()==='CREATED');
    firstValue=activeProjects.length; firstLabel='Активные проекты';
    secondValue='—'; secondLabel='Отклики по 3 последним проектам';
    if(activeProjects.length){
      try{
        const recent=activeProjects.slice(0,3);
        const proposalPages=await Promise.all(recent.map(p=>api(`/projects/${Number(p.id)}/proposals`)));
        secondValue=proposalPages.reduce((sum,list)=>sum+(Array.isArray(list)?list.length:0),0);
      }catch(_){secondValue='—';}
    }else secondValue=0;
    thirdValue=activeContracts.length; thirdLabel='Активные контракты';
  }else{
    projectsForList=state.projects.filter(p=>String(p.status).toUpperCase()==='CREATED').slice(0,4);
    firstValue=state.projectsTotal; firstLabel='Доступные проекты';
    secondLabel='Отправленные отклики'; secondValue='—';
    try{
      const proposals=await api('/proposals/my?page=0&size=1');
      secondValue=Number(proposals?.totalElements ?? proposals?.content?.length ?? 0);
    }catch(_){secondValue='—';}
    thirdValue=activeContracts.length; thirdLabel='Активные контракты';
  }
  const rating=Number(state.me?.rating||0);
  const reviewCount=Number(state.me?.reviewCount||0);
  const profileFields=[state.me?.name,state.me?.bio,state.me?.city,state.me?.avatarUrl||state.me?.avatar,state.me?.specialization,(state.me?.skills||[]).length>0];
  const profileCompletion=Math.round(profileFields.filter(Boolean).length/profileFields.length*100);
  const projectList=projectsForList.map(p=>`<div class="listitem"><div><b data-user-content>${escapeHtml(p.title||`Проект #${p.id}`)}</b><div class="muted">${escapeHtml(categoryName(p.categoryId,p.categoryName))}</div></div><span class="tag ${statusTone(p.status)}">${escapeHtml(PROJECT_STATUS[p.status]||p.status||'—')}</span></div>`).join('');
  const conversations=state.conversations.slice(0,4).map(c=>`<div class="listitem"><div><b>💬 ${escapeHtml(c.projectTitle||`Проект #${c.projectId}`)}</b><div class="muted">${escapeHtml(c.lastMessagePreview||c.lastMessage||'Открыть переписку')}</div></div><button class="btn small-btn" data-on-click="nav('chat?c=${Number(c.id)}')">Открыть</button></div>`).join('');
  const notifications=state.notifications.slice(0,4).map(n=>`<div class="listitem"><div><b>${escapeHtml(notificationTitle(n))}</b><small class="muted">${n.createdAt?new Date(n.createdAt).toLocaleString(locale()):''}</small></div>${n.read?'':'<span class="tag">Новое</span>'}</div>`).join('');
  const vipCard=await vipMembershipCard();
  return `${verificationBanner()}${vipCard}<section class="dashcards" aria-label="Ключевые показатели">
    <div class="stat dashcard"><strong>${firstValue}</strong><div class="muted">${firstLabel}</div></div>
    <div class="stat dashcard"><strong>${secondValue}</strong><div class="muted">${secondLabel}</div></div>
    <div class="stat dashcard"><strong>${thirdValue}</strong><div class="muted">${thirdLabel}</div></div>
    <div class="stat dashcard"><strong>${Number(state.unreadCount)||0}</strong><div class="muted">Непрочитанные уведомления</div></div>
  </section>
  <div class="dashgrid"><section class="list card"><div class="row"><h2>${client?'Мои последние проекты':'Подходящие проекты'}</h2><button class="btn" data-on-click="nav('projects')">Все</button></div>${projectList||'<div class="empty">Нет проектов.</div>'}</section>
    <section class="list card"><h2>Последние сообщения</h2>${conversations||'<div class="empty">Диалогов нет.</div>'}<button class="btn ghost" data-on-click="nav('chat')">Открыть чат →</button></section></div>
  <div class="dashgrid"><section class="list card"><div class="row"><h2>Уведомления</h2><button class="btn ghost" data-on-click="nav('notifications')">Все</button></div>${notifications||'<div class="empty">Уведомлений нет.</div>'}</section>
    <section class="list card"><h2>${client?'Активность аккаунта':'Профиль и репутация'}</h2>${client?`<div class="listitem"><span>Всего проектов</span><b>${state.myProjects.length}</b></div><div class="listitem"><span>Завершённые сделки</span><b>${completedContracts.length}</b></div>`:`<div class="profile-progress"><div class="row"><b>Заполнение профиля</b><strong>${profileCompletion}%</strong></div><div class="progress-track"><i style="width:${profileCompletion}%"></i></div></div><div class="listitem"><span>Рейтинг</span><b>${rating>0?rating.toFixed(2):'—'} / 5</b></div><div class="listitem"><span>Отзывы</span><b>${reviewCount}</b></div><div class="listitem"><span>Завершённые сделки</span><b>${completedContracts.length}</b></div>`}</section></div>`;
}
async function loadProposals(){
  if(!state.accessToken)return;
  // The backend v1.1 exposes proposals by project for CLIENT, but no "my proposals" list.
  // We intentionally don't invent an endpoint here.
}
function initials(name=''){return name.trim().split(/\s+/).slice(0,2).map(x=>x[0]).join('').toUpperCase()||'?';}
function formatFileSize(n){n=Number(n||0);if(!n)return '';if(n<1024)return `${n} Б`;if(n<1024*1024)return `${(n/1024).toFixed(1)} КБ`;return `${(n/1024/1024).toFixed(1)} МБ`;}
function renderAvatar(name,avatar,cls='avatar'){avatar=resolveMediaUrl(avatar);return avatar?`<img class="${cls}" src="${escapeHtml(avatar)}" alt="">`:`<div class="${cls} avatar-fallback" data-user-content>${escapeHtml(initials(name))}</div>`;}
function attachmentCard(m){if(!m?.attachmentUrl)return '';const name=m.attachmentName||'Файл';const type=m.attachmentContentType||'';const image=type.startsWith('image/');return `<a class="attachment ${image?'attachment-image':''}" href="#" data-on-click="openAttachment(event,${Number(m.conversationId)},${Number(m.id)},decodeURIComponent('${encodeURIComponent(name).replace(/'/g,'%27')}'))">${image?`<span class="file-icon">🖼️</span>`:`<span class="file-icon">📄</span>`}<span class="attachment-info"><b>${escapeHtml(name)}</b><small>${escapeHtml(formatFileSize(m.attachmentSizeBytes)||type||'Файл')} · Скачать</small></span><span>↗</span></a>`;}
async function apiDownload(path,name){
  let response=await fetch(`${API_BASE}${path}`,{headers:authHeaders()});
  if(response.status===401 && await refreshAccessToken()) response=await fetch(`${API_BASE}${path}`,{headers:authHeaders()});
  if(!response.ok){
    if(response.status===401) handleSessionRevoked();
    let message='Не удалось скачать файл';
    try{const d=await response.json();message=d.message||message;}catch(_){}
    throw new Error(message);
  }
  const url=URL.createObjectURL(await response.blob());
  const a=document.createElement('a');a.href=url;a.download=name||'file';document.body.appendChild(a);a.click();a.remove();setTimeout(()=>URL.revokeObjectURL(url),60000);
}
async function openAttachment(event,conversationId,messageId,name){
  event.preventDefault();try{await apiDownload(`/conversations/${conversationId}/messages/${messageId}/attachment`,name);}catch(e){toast(e.message);}
}
/* ---------- Stage 9.2 messenger ----------
   Lives inside the dashboard layout (global sidebar + mobile nav stay mounted). Reuses GET/POST /conversations,
   GET/POST /conversations/{id}/messages, the STOMP topic /topic/chat/{id} and the authenticated attachment download.
   Not simulated (backend has no support): read receipts, delivery status, typing indicators, online presence. */
function chatPersonMeta(c){
  const me=Number(state.me?.id);
  const isClient=Number(c.clientId)===me;
  return {id:Number(isClient?c.freelancerId:c.clientId),name:isClient?(c.freelancerName||`Фрилансер #${c.freelancerId}`):(c.clientName||`Заказчик #${c.clientId}`),avatar:isClient?c.freelancerAvatar:c.clientAvatar,role:isClient?'FREELANCER':'CLIENT',verified:(isClient?c.freelancerIdentityVerified:c.clientIdentityVerified)===true,vip:(isClient?c.freelancerVip:c.clientVip)===true};
}
function chatSeenKey(){ return `tj_chat_seen_${Number(state.me?.id)||0}`; }
function chatSeenMap(){ try{ return JSON.parse(localStorage.getItem(chatSeenKey())||'{}')||{}; }catch(_){ return {}; } }
function markConversationSeen(cid){
  const c=state.conversations.find(x=>Number(x.id)===Number(cid)); const last=Math.max(Number(c?.lastMessageId||0),...state.messages.filter(m=>Number(m.conversationId)===Number(cid)).map(m=>Number(m.id)||0));
  const map=chatSeenMap(); if(last>Number(map[cid]||0)){ map[cid]=last; try{localStorage.setItem(chatSeenKey(),JSON.stringify(map));}catch(_){} }
  if(state.chatUnread) delete state.chatUnread[cid];
}
/** Unread = messages from the other side newer than what this device last showed. Counter is exact for messages
 *  received live; for older activity only "has unread" is known (the backend keeps no read markers). */
function conversationUnread(c){
  const live=Number(state.chatUnread?.[c.id]||0); if(live) return live;
  const seen=Number(chatSeenMap()[c.id]||0);
  return c.lastMessageId && Number(c.lastMessageId)>seen && Number(c.lastMessageSenderId)!==Number(state.me?.id) ? -1 : 0;
}
function chatTime(v){ if(!v) return ''; const d=new Date(v), now=new Date(); if(d.toDateString()===now.toDateString()) return d.toLocaleTimeString(locale(),{hour:'2-digit',minute:'2-digit'}); const y=new Date(now); y.setDate(now.getDate()-1); if(d.toDateString()===y.toDateString()) return t('Вчера'); return d.toLocaleDateString(locale(),{day:'2-digit',month:'2-digit'}); }
function chatDayLabel(v){ const d=new Date(v), now=new Date(); if(d.toDateString()===now.toDateString()) return t('Сегодня'); const y=new Date(now); y.setDate(now.getDate()-1); if(d.toDateString()===y.toDateString()) return t('Вчера'); return d.toLocaleDateString(locale(),{day:'numeric',month:'long',year:d.getFullYear()===now.getFullYear()?undefined:'numeric'}); }
function chatQueryId(){ const q=splitHash(location.hash.slice(1))[1]; const id=Number(new URLSearchParams(q).get('c')); return id||null; }
function chatSetHash(cid){ const target=cid?`chat?c=${Number(cid)}`:'chat'; if(location.hash.slice(1)!==target) history.replaceState(null,'',`#${target}`); }
function sortConversations(){ state.conversations.sort((a,b)=>new Date(b.lastMessageAt||b.createdAt||0)-new Date(a.lastMessageAt||a.createdAt||0)); }

/* ---------- Stage 9.2 messenger ----------
   Lives inside the dashboard layout (global sidebar + mobile nav stay mounted). Reuses GET/POST /conversations,
   GET/POST /conversations/{id}/messages, the STOMP topic /topic/chat/{id} and the authenticated attachment download.
   Not simulated (backend has no support): read receipts, delivery status, typing indicators, online presence. */
function chatPersonMeta(c){
  const me=Number(state.me?.id);
  const isClient=Number(c.clientId)===me;
  return {id:Number(isClient?c.freelancerId:c.clientId),name:isClient?(c.freelancerName||`Фрилансер #${c.freelancerId}`):(c.clientName||`Заказчик #${c.clientId}`),avatar:isClient?c.freelancerAvatar:c.clientAvatar,role:isClient?'FREELANCER':'CLIENT',verified:(isClient?c.freelancerIdentityVerified:c.clientIdentityVerified)===true,vip:(isClient?c.freelancerVip:c.clientVip)===true};
}
function chatSeenKey(){ return `tj_chat_seen_${Number(state.me?.id)||0}`; }
function chatSeenMap(){ try{ return JSON.parse(localStorage.getItem(chatSeenKey())||'{}')||{}; }catch(_){ return {}; } }
function markConversationSeen(cid){
  const c=state.conversations.find(x=>Number(x.id)===Number(cid)); const last=Math.max(Number(c?.lastMessageId||0),...state.messages.filter(m=>Number(m.conversationId)===Number(cid)).map(m=>Number(m.id)||0));
  const map=chatSeenMap(); if(last>Number(map[cid]||0)){ map[cid]=last; try{localStorage.setItem(chatSeenKey(),JSON.stringify(map));}catch(_){} }
  if(state.chatUnread) delete state.chatUnread[cid];
}
/** Unread = messages from the other side newer than what this device last showed. Counter is exact for messages
 *  received live; for older activity only "has unread" is known (the backend keeps no read markers). */
function conversationUnread(c){
  const live=Number(state.chatUnread?.[c.id]||0); if(live) return live;
  const seen=Number(chatSeenMap()[c.id]||0);
  return c.lastMessageId && Number(c.lastMessageId)>seen && Number(c.lastMessageSenderId)!==Number(state.me?.id) ? -1 : 0;
}
function chatTime(v){ if(!v) return ''; const d=new Date(v), now=new Date(); if(d.toDateString()===now.toDateString()) return d.toLocaleTimeString(locale(),{hour:'2-digit',minute:'2-digit'}); const y=new Date(now); y.setDate(now.getDate()-1); if(d.toDateString()===y.toDateString()) return t('Вчера'); return d.toLocaleDateString(locale(),{day:'2-digit',month:'2-digit'}); }
function chatDayLabel(v){ const d=new Date(v), now=new Date(); if(d.toDateString()===now.toDateString()) return t('Сегодня'); const y=new Date(now); y.setDate(now.getDate()-1); if(d.toDateString()===y.toDateString()) return t('Вчера'); return d.toLocaleDateString(locale(),{day:'numeric',month:'long',year:d.getFullYear()===now.getFullYear()?undefined:'numeric'}); }
function chatQueryId(){ const q=splitHash(location.hash.slice(1))[1]; const id=Number(new URLSearchParams(q).get('c')); return id||null; }
function chatSetHash(cid){ const target=cid?`chat?c=${Number(cid)}`:'chat'; if(location.hash.slice(1)!==target) history.replaceState(null,'',`#${target}`); }
function sortConversations(){ state.conversations.sort((a,b)=>new Date(b.lastMessageAt||b.createdAt||0)-new Date(a.lastMessageAt||a.createdAt||0)); }

async function chat(){
  if(!state.accessToken)return auth('login');
  if(!state.conversations.length) await loadPrivateData();
  sortConversations();
  const fromHash=chatQueryId();
  if(fromHash && state.conversations.some(c=>Number(c.id)===fromHash)){ if(Number(state.activeConversationId)!==fromHash){state.activeConversationId=fromHash;state.messages=[];} state.chatMobileView='chat'; }
  let active=state.conversations.find(c=>Number(c.id)===Number(state.activeConversationId));
  if(!active && !fromHash && window.matchMedia?.('(min-width: 761px)').matches) active=state.conversations[0];
  if(!active){ state.activeConversationId=null; state.chatMobileView='list'; }
  else{
    state.activeConversationId=Number(active.id);
    if(!state.messages.length || Number(state.messages[0]?.conversationId)!==Number(active.id)) await loadConversationMessages(active.id);
    state.wsManualClose=false; connectWebSocket(); if(state.wsConnected) subscribeActiveConversation();
    markConversationSeen(active.id); chatSetHash(active.id);
  }
  setTimeout(afterChatPaint,0);
  return `<div class="msgr ${state.chatMobileView==='chat'&&active?'show-chat':'show-list'}" id="messenger">${chatListHtml()}${chatWindowHtml(active)}${chatProfilePanelHtml()}</div>`;
}
async function loadConversationMessages(cid){
  state.chatLoadError=''; state.chatPage=0; state.chatHasMore=false;
  try{ const r=await api(`/conversations/${cid}/messages?page=0&size=50`); state.messages=(r?.content||[]).reverse(); state.chatHasMore=Number(r?.totalPages||0)>1; }
  catch(e){ if(e.stale) throw e; state.messages=[]; state.chatLoadError=e.message||'Не удалось загрузить сообщения'; }
}
function chatListHtml(){
  const items=state.conversations.map(c=>{const m=chatPersonMeta(c);const unread=conversationUnread(c);const mine=Number(c.lastMessageSenderId)===Number(state.me?.id);
    const preview=c.lastMessagePreview||c.lastMessage||(c.lastMessageHasAttachment?'📎 '+t('Файл'):'');
    return `<div class="msgr-item ${Number(c.id)===Number(state.activeConversationId)?'active':''} ${unread?'unread':''}" data-chat-search="${escapeHtml((m.name+' '+(c.projectTitle||'')).toLowerCase())}" role="button" tabindex="0" data-on-click="selectConversation(${Number(c.id)})" data-on-keydown="if(event.key==='Enter')selectConversation(${Number(c.id)})">
      <button type="button" class="msgr-avatar-btn" aria-label="Профиль собеседника" data-on-click="event.stopPropagation();openChatProfile(${m.id},${Number(c.id)})">${renderAvatar(m.name,m.avatar,'avatar')}</button>
      <div class="msgr-item-main"><div class="msgr-item-top"><button type="button" class="msgr-name" data-on-click="event.stopPropagation();openChatProfile(${m.id},${Number(c.id)})"><span data-user-content>${escapeHtml(m.name)}</span></button>${vipBadge(m.vip)}${identityBadge(m.verified)}<time>${escapeHtml(chatTime(c.lastMessageAt||c.createdAt))}</time></div>
        <div class="msgr-item-sub"><span class="msgr-role">${escapeHtml(roleLabel(m.role))}</span><span class="msgr-project" data-user-content>${escapeHtml(c.projectTitle||'')}</span></div>
        <div class="msgr-item-bottom"><span class="msgr-preview" data-user-content>${preview?`${mine?`<em>${t('Вы:')}</em> `:''}${escapeHtml(preview)}`:`<i>${t('Нет сообщений')}</i>`}</span>${unread>0?`<span class="msgr-unread">${unread}</span>`:unread<0?'<span class="msgr-unread dot" aria-label="Есть непрочитанные"></span>':''}</div></div></div>`;}).join('');
  return `<aside class="msgr-list" aria-label="Диалоги"><div class="msgr-list-head"><h2>Сообщения</h2><span id="chatConnectionStatus" class="chat-status connecting">○ Подключение...</span></div>
    <label class="msgr-search"><span aria-hidden="true">⌕</span><input aria-label="Поиск по чатам" placeholder="Поиск по чатам..." data-on-input="filterChats(this.value)"></label>
    <div class="msgr-items">${items||'<div class="msgr-empty-list">Диалогов пока нет. Диалог появляется после отклика на проект.</div>'}</div></aside>`;
}
function chatMessagesHtml(){
  if(state.chatLoadError) return `<div class="msgr-error"><p>${escapeHtml(t(state.chatLoadError))}</p><button class="btn" data-on-click="retryChatLoad()">Повторить</button></div>`;
  if(!state.messages.length) return `<div class="msgr-empty"><div aria-hidden="true">👋</div><b>Начните общение</b><p>Отправьте первое сообщение или файл.</p></div>`;
  const me=Number(state.me?.id); let out=state.chatHasMore?`<div class="msgr-older"><button class="btn small-btn ghost" data-on-click="loadOlderMessages()">Загрузить ранее</button></div>`:''; let lastDay='', prev=null;
  state.messages.forEach((m,i)=>{
    const day=m.createdAt?new Date(m.createdAt).toDateString():''; if(day&&day!==lastDay){ out+=`<div class="msgr-day"><span>${escapeHtml(chatDayLabel(m.createdAt))}</span></div>`; lastDay=day; prev=null; }
    const mine=Number(m.senderId)===me; const next=state.messages[i+1];
    const sameAsPrev=prev&&Number(prev.senderId)===Number(m.senderId)&&(new Date(m.createdAt)-new Date(prev.createdAt))<5*60000;
    const sameAsNext=next&&Number(next.senderId)===Number(m.senderId)&&(new Date(next.createdAt)-new Date(m.createdAt))<5*60000&&new Date(next.createdAt).toDateString()===day;
    out+=`<div class="msgr-row ${mine?'mine':'theirs'} ${sameAsPrev?'grouped':''} ${sameAsNext?'has-next':''}"><div class="msgr-bubble message-content">${m.body?`<div class="msgr-text">${escapeHtml(m.body).replace(/\n/g,'<br>')}</div>`:''}${chatAttachment(m)}<span class="msgr-meta">${m.createdAt?new Date(m.createdAt).toLocaleTimeString(locale(),{hour:'2-digit',minute:'2-digit'}):''}</span></div>${!mine&&m.id?`<button class="msgr-report" title="Пожаловаться" aria-label="Пожаловаться" data-on-click="openReportModal('MESSAGE',${Number(m.id)})">⚑</button>`:''}</div>`;
    prev=m;
  });
  return out;
}
function chatAttachment(m){
  if(!m?.attachmentUrl) return '';
  if(String(m.attachmentContentType||'').startsWith('image/')) return `<a href="#" class="msgr-image" data-on-click="openAttachment(event,${Number(m.conversationId)},${Number(m.id)},decodeURIComponent('${encodeURIComponent(m.attachmentName||'image').replace(/'/g,'%27')}'))"><img alt="${escapeHtml(m.attachmentName||'')}" data-att-src="/conversations/${Number(m.conversationId)}/messages/${Number(m.id)}/attachment"></a>`;
  return attachmentCard(m);
}
const chatImageCache={};
async function loadChatImages(){
  for(const img of document.querySelectorAll('img[data-att-src]:not([src])')){
    const path=img.dataset.attSrc;
    try{
      if(!chatImageCache[path]){ let r=await fetch(`${API_BASE}${path}`,{headers:authHeaders()}); if(r.status===401&&await refreshAccessToken()) r=await fetch(`${API_BASE}${path}`,{headers:authHeaders()}); if(!r.ok) throw new Error(); chatImageCache[path]=URL.createObjectURL(await r.blob()); }
      img.src=chatImageCache[path];
    }catch(_){ img.closest('.msgr-image')?.classList.add('failed'); }
  }
}
function chatWindowHtml(c){
  if(!c) return `<section class="msgr-window"><div class="msgr-placeholder"><div aria-hidden="true">💬</div><h2>Выберите диалог</h2><p>Здесь появится переписка с заказчиком или фрилансером.</p></div></section>`;
  const m=chatPersonMeta(c);
  return `<section class="msgr-window" aria-label="Переписка"><header class="msgr-head">
      <button class="msgr-back" type="button" aria-label="К списку диалогов" data-on-click="showChatList()">←</button>
      <button type="button" class="msgr-head-person" data-on-click="openChatProfile(${m.id},${Number(c.id)})" aria-label="Открыть профиль собеседника">${renderAvatar(m.name,m.avatar,'avatar')}<span class="msgr-head-text"><span class="msgr-head-name"><b data-user-content>${escapeHtml(m.name)}</b>${vipBadge(m.vip)}${identityBadge(m.verified)}</span><small>${escapeHtml(roleLabel(m.role))}</small></span></button>
      <button type="button" class="msgr-head-project" data-on-click="nav('project-${Number(c.projectId)}')" title="Открыть проект"><small>Проект</small><b data-user-content>${escapeHtml(c.projectTitle||`#${c.projectId}`)}</b></button>
    </header>
    <div class="msgr-messages" id="chatMessages" data-on-scroll="onChatScroll(this)">${chatMessagesHtml()}</div>
    <button type="button" class="msgr-jump" id="chatJump" hidden data-on-click="scrollChatToBottom(true)">Новые сообщения ↓</button>
    <form class="msgr-composer" id="chatForm" data-on-submit="sendMessage(event,${Number(c.id)})">
      <label class="msgr-attach" title="Прикрепить файл" aria-label="Прикрепить файл">📎<input id="chatFile" type="file" accept="image/png,image/jpeg,image/webp,.pdf,.zip,.rar,.7z,.doc,.docx,.xls,.xlsx,.ppt,.pptx,.txt,.csv,.rtf" hidden data-on-change="previewChatFile(this)"></label>
      <div class="msgr-input"><div id="chatFilePreview"></div><textarea id="messageInput" rows="1" maxlength="5000" autocomplete="off" aria-label="Написать сообщение" placeholder="Написать сообщение..." data-on-keydown="chatComposerKey(event)" data-on-input="autoGrowComposer(this)"></textarea></div>
      <button class="msgr-send send-btn" type="submit" title="Отправить" aria-label="Отправить сообщение"><svg viewBox="0 0 24 24" aria-hidden="true"><path d="M3.4 20.4 21 12 3.4 3.6 3.3 10l12.6 2-12.6 2z"/></svg></button>
    </form></section>`;
}
function chatProfilePanelHtml(){ return `<aside class="msgr-panel" id="chatProfilePanel" aria-label="Профиль собеседника" hidden></aside><div class="msgr-panel-back" id="chatPanelBackdrop" hidden data-on-click="closeChatProfile()"></div>`; }
function afterChatPaint(){ updateChatConnectionUI(); scrollChatToBottom(true); loadChatImages(); }
function chatComposerKey(e){ if(e.key==='Enter'&&!e.shiftKey&&!e.isComposing){ e.preventDefault(); document.querySelector('#chatForm')?.requestSubmit(); } }
function autoGrowComposer(el){ el.style.height='auto'; el.style.height=Math.min(el.scrollHeight,160)+'px'; }
function showChatList(){ state.chatMobileView='list'; document.querySelector('#messenger')?.classList.replace('show-chat','show-list'); }
function toggleChatList(show){ if(show) showChatList(); }
function filterChats(q){const x=String(q||'').toLowerCase();document.querySelectorAll('[data-chat-search]').forEach(el=>el.style.display=el.dataset.chatSearch.includes(x)?'':'none');}
function previewChatFile(input){const file=input.files?.[0];const el=document.querySelector('#chatFilePreview');if(!file){if(el)el.innerHTML='';return;}if(el)el.innerHTML=`<span>📎 ${escapeHtml(file.name)} · ${escapeHtml(formatFileSize(file.size))}</span><button type="button" aria-label="Убрать файл" data-on-click="clearChatFile()">×</button>`;}
function clearChatFile(){const input=document.querySelector('#chatFile');if(input)input.value='';const el=document.querySelector('#chatFilePreview');if(el)el.innerHTML='';}
function chatNearBottom(el){ return !el || el.scrollHeight-el.scrollTop-el.clientHeight<120; }
function onChatScroll(el){ if(chatNearBottom(el)) document.querySelector('#chatJump')?.setAttribute('hidden',''); }
function scrollChatToBottom(force){
  const el=document.querySelector('#chatMessages'); if(!el) return;
  if(force===true||chatNearBottom(el)){ el.scrollTop=el.scrollHeight; document.querySelector('#chatJump')?.setAttribute('hidden',''); }
}
/** Repaint only the messenger (never the whole app), keeping the composer draft and selected file. */
function repaintMessenger(){
  const root=document.querySelector('#messenger'); if(!root||state.page!=='chat') return render();
  const draft=document.querySelector('#messageInput')?.value||''; const fileInput=document.querySelector('#chatFile'); const files=fileInput?.files;
  const panelOpen=!document.querySelector('#chatProfilePanel')?.hidden; const panelHtml=document.querySelector('#chatProfilePanel')?.innerHTML;
  const active=state.conversations.find(c=>Number(c.id)===Number(state.activeConversationId));
  const search=root.querySelector('.msgr-search input')?.value||'';
  root.className=`msgr ${state.chatMobileView==='chat'&&active?'show-chat':'show-list'}`;
  root.innerHTML=chatListHtml()+chatWindowHtml(active)+chatProfilePanelHtml();
  const input=document.querySelector('#messageInput'); if(input){ input.value=draft; autoGrowComposer(input); }
  try{ if(files?.length){ const nf=document.querySelector('#chatFile'); const dt=new DataTransfer(); [...files].forEach(f=>dt.items.add(f)); nf.files=dt.files; previewChatFile(nf);} }catch(_){}
  if(panelOpen&&panelHtml){ const p=document.querySelector('#chatProfilePanel'); p.innerHTML=panelHtml; p.hidden=false; document.querySelector('#chatPanelBackdrop').hidden=false; }
  if(search){ const s=root.querySelector('.msgr-search input'); s.value=search; filterChats(search); }
  window.TAJ_I18N.translateDom(root,state.language);
  afterChatPaint();
}
/** Live message: append in place; keep scroll position when the user reads older messages. */
function onChatMessageArrived(cid,msg){
  const c=state.conversations.find(x=>Number(x.id)===Number(cid));
  if(c && msg){ c.lastMessage=msg.body; c.lastMessagePreview=msg.body?String(msg.body).replace(/\s+/g,' ').slice(0,120):null; c.lastMessageHasAttachment=!!msg.attachmentUrl; c.lastMessageAt=msg.createdAt; c.lastMessageId=msg.id; c.lastMessageSenderId=msg.senderId; }
  sortConversations();
  const activeOpen=Number(state.activeConversationId)===Number(cid)&&state.page==='chat';
  if(!activeOpen && Number(msg?.senderId)!==Number(state.me?.id)){ state.chatUnread=state.chatUnread||{}; state.chatUnread[cid]=(state.chatUnread[cid]||0)+1; }
  const added=Number(state.activeConversationId)===Number(cid)&&mergeMessages([msg]);
  if(state.page!=='chat') return;
  const box=document.querySelector('#chatMessages'); const wasNear=chatNearBottom(box); const fromMe=Number(msg?.senderId)===Number(state.me?.id); const top=box?.scrollTop;
  if(activeOpen && document.visibilityState!=='hidden') markConversationSeen(cid);
  repaintMessenger();
  const nb=document.querySelector('#chatMessages');
  if(added && nb && !wasNear && !fromMe){ nb.scrollTop=top; document.querySelector('#chatJump')?.removeAttribute('hidden'); }
  else scrollChatToBottom(true);
}
async function loadOlderMessages(){
  const cid=Number(state.activeConversationId); if(!cid||state.chatLoadingOlder) return; state.chatLoadingOlder=true;
  const box=document.querySelector('#chatMessages'); const before=box?box.scrollHeight-box.scrollTop:0;
  try{
    const next=(state.chatPage||0)+1; const r=await api(`/conversations/${cid}/messages?page=${next}&size=50`);
    if(Number(state.activeConversationId)!==cid) return;
    const older=(r?.content||[]).reverse(); const ids=new Set(state.messages.map(m=>Number(m.id)));
    state.messages=older.filter(m=>!ids.has(Number(m.id))).concat(state.messages); state.chatPage=next; state.chatHasMore=next+1<Number(r?.totalPages||0);
    const msgs=document.querySelector('#chatMessages'); if(msgs){ msgs.innerHTML=chatMessagesHtml(); window.TAJ_I18N.translateDom(msgs,state.language); msgs.scrollTop=msgs.scrollHeight-before; loadChatImages(); }
  }catch(e){ toast(e.message); } finally{ state.chatLoadingOlder=false; }
}
async function retryChatLoad(){ const cid=Number(state.activeConversationId); if(!cid) return; await loadConversationMessages(cid); repaintMessenger(); }
async function selectConversation(id){
  id=Number(id); state.chatMobileView='chat';
  if(Number(state.activeConversationId)===id && state.messages.length && Number(state.messages[0]?.conversationId)===id){ chatSetHash(id); return repaintMessenger(); }
  state.activeConversationId=id; state.messages=[]; state.chatLoadError='';
  if(state.page!=='chat'){ return nav(`chat?c=${id}`); }
  chatSetHash(id);
  const box=document.querySelector('#chatMessages'); if(box) box.innerHTML='<div class="msgr-loading" aria-busy="true"><span></span><span></span><span></span></div>';
  try{ await loadConversationMessages(id); }catch(e){ if(e.stale) return; }
  if(Number(state.activeConversationId)!==id) return;
  if(state.wsConnected) subscribeActiveConversation(); else { state.wsManualClose=false; connectWebSocket(); }
  markConversationSeen(id);
  repaintMessenger();
  document.querySelector('#messageInput')?.focus({preventScroll:true});
}
async function sendMessage(e,conversationId){
  e.preventDefault();
  const form=document.querySelector('#chatForm'); if(form?.dataset.busy==='1') return;
  const input=document.querySelector('#messageInput');const fileInput=document.querySelector('#chatFile');
  const body=input?.value.trim()||'';const file=fileInput?.files?.[0];if(!body&&!file)return;
  const sendBtn=document.querySelector('.msgr-send'); form.dataset.busy='1'; form.classList.add('is-sending'); if(sendBtn)sendBtn.disabled=true; if(input) input.readOnly=true;
  try{
    let uploaded=null;
    if(file){
      const fd=new FormData(); fd.append('file',file,file.name);
      uploaded=await api('/files/upload',{method:'POST',body:fd});
      if(!uploaded?.key) throw new Error('Сервер не вернул ключ загруженного файла');
    }
    const payload={conversationId:Number(conversationId),body:body||'',attachmentKey:uploaded?.key||null,attachmentName:uploaded?.originalFilename||file?.name||null,attachmentSizeBytes:uploaded?.sizeBytes||file?.size||null,attachmentContentType:uploaded?.contentType||file?.type||null};
    // Text over STOMP when connected (server echoes through /topic/chat/{id}); REST fallback otherwise.
    if(!sendStompMessage(conversationId,payload)){ const msg=await api(`/conversations/${conversationId}/messages`,{method:'POST',body:payload}); input.value=''; clearChatFile(); onChatMessageArrived(conversationId,msg); }
    else { input.value=''; clearChatFile(); autoGrowComposer(input); }
  }catch(err){ toast(err.message||'Не удалось отправить сообщение'); }
  finally{ const f=document.querySelector('#chatForm'); if(f){f.dataset.busy='';f.classList.remove('is-sending');} const b=document.querySelector('.msgr-send'); if(b)b.disabled=false; const i=document.querySelector('#messageInput'); if(i){i.readOnly=false;i.focus({preventScroll:true});} }
}

/* ---------- participant profile side panel (GET /users/{id} + GET /freelancers/{id}) ---------- */
async function openChatProfile(userId, conversationId){
  userId=Number(userId); if(!userId) return;
  // Safety: the panel always shows the OTHER participant of the given conversation, never the current user.
  const c=state.conversations.find(x=>Number(x.id)===Number(conversationId));
  if(c){ const other=chatPersonMeta(c).id; if(other!==userId) userId=other; }
  if(userId===Number(state.me?.id)) return;
  const panel=document.querySelector('#chatProfilePanel'); if(!panel){ return nav(`user-${userId}`); }
  panel.hidden=false; document.querySelector('#chatPanelBackdrop').hidden=false;
  panel.innerHTML=`<div class="msgr-panel-head"><b>Профиль</b><button class="close" aria-label="Закрыть" data-on-click="closeChatProfile()">×</button></div><div class="msgr-loading" aria-busy="true"><span></span><span></span><span></span></div>`;
  window.TAJ_I18N.translateDom(panel,state.language);
  let u=null, fp=null;
  try{ u=await getPublicUser(userId); }catch(e){ if(e.stale) return; }
  if(u && String(u.role).toUpperCase()==='FREELANCER'){ try{ fp=await api(`/freelancers/${userId}`,{headers:{Authorization:''}},false); }catch(_){} }
  if(panel.hidden) return;
  if(!u){ panel.innerHTML=`<div class="msgr-panel-head"><b>Профиль</b><button class="close" aria-label="Закрыть" data-on-click="closeChatProfile()">×</button></div><div class="empty">Профиль не найден или недоступен</div>`; window.TAJ_I18N.translateDom(panel,state.language); return; }
  const p={...u,...(fp||{})}; const vip=isVipActive(fp?.vip)||isVipActive(u.vip); const verified=u.identityVerified===true||fp?.identityVerified===true;
  const reviews=Number(fp?.reviewSummary?.totalReviews ?? p.reviewCount ?? 0);
  const skills=(fp?.skills||[]).slice(0,12).map(s=>`<span class="tag" data-user-content>${escapeHtml(s.name)}</span>`).join('');
  panel.innerHTML=`<div class="msgr-panel-head"><b>Профиль</b><button class="close" aria-label="Закрыть" data-on-click="closeChatProfile()">×</button></div>
    <div class="msgr-panel-body ${vip?'is-vip':''}">${renderAvatar(p.name||'?',p.avatar,'avatar avatar-xl')}
      <h3 data-user-content>${escapeHtml(p.name||'Пользователь')}</h3>
      <div class="msgr-panel-badges">${vipBadge(vip,true)}${identityBadge(verified,true)}</div>
      <div class="muted">${escapeHtml(roleLabel(u.role))} · ID ${userId}${p.city?` · 📍 <span data-user-content>${escapeHtml(p.city)}</span>`:''}</div>
      ${p.title?`<div class="profile-title" data-user-content>${escapeHtml(p.title)}</div>`:''}
      <div class="msgr-panel-stats"><div><b>${fmtRating(p.rating)}</b><small>Рейтинг</small></div><div><b>${reviews}</b><small>Отзывов</small></div><div><b>${Number(p.completedOrders||0)}</b><small>Сделок</small></div></div>
      ${p.bio?`<p class="msgr-panel-bio prewrap" data-user-content>${escapeHtml(String(p.bio).slice(0,400))}${String(p.bio).length>400?'…':''}</p>`:''}
      ${skills?`<div class="msgr-panel-section"><small>Навыки</small><div class="tag-cloud">${skills}</div></div>`:''}
      <button class="btn primary msgr-panel-cta" data-on-click="openFullProfileFromChat(${userId})">Открыть полный профиль</button></div>`;
  window.TAJ_I18N.translateDom(panel,state.language);
}
function closeChatProfile(){ const p=document.querySelector('#chatProfilePanel'); if(p){p.hidden=true;p.innerHTML='';} const b=document.querySelector('#chatPanelBackdrop'); if(b)b.hidden=true; }
function openFullProfileFromChat(userId){ state.returnToChat=Number(state.activeConversationId)||null; nav(`user-${Number(userId)}${state.returnToChat?`?from=chat&c=${state.returnToChat}`:''}`); }
function returnToChatButton(){
  const q=new URLSearchParams(splitHash(location.hash.slice(1))[1]); const cid=Number(q.get('from')==='chat'?q.get('c'):0)||null;
  return cid&&state.accessToken?`<button class="btn back-to-chat" data-on-click="state.activeConversationId=${cid};state.chatMobileView='chat';state.messages=[];nav('chat?c=${cid}')">← Вернуться к диалогу</button>`:'';
}

function notificationPayload(x){
  try { return typeof x.payload === 'string' ? JSON.parse(x.payload) : (x.payload || {}); }
  catch (_) { return {}; }
}
async function openNotificationChat(notificationId){
  const n=state.notifications.find(x=>Number(x.id)===Number(notificationId));
  if(!n){toast('Уведомление не найдено');return;}
  const p=notificationPayload(n);
  if(!p.projectId || !p.freelancerId){toast('В уведомлении нет данных для открытия чата');return;}
  try{
    const conversation=await api('/conversations',{method:'POST',body:{projectId:Number(p.projectId),freelancerId:Number(p.freelancerId)}});
    const existing=state.conversations.find(c=>Number(c.id)===Number(conversation.id));
    if(!existing) state.conversations.push(conversation);
    state.activeConversationId=conversation.id;
    state.messages=[];
    nav(`chat?c=${Number(conversation.id)}`);
  }catch(e){toast(e.message);}
}

function authCard(title,subtitle,body){
  return `<div class="auth-shell"><div class="auth-card"><h1>${title}</h1><p class="sub">${subtitle}</p><div id="authAlert" aria-live="polite"></div>${body}</div></div>`;
}
function auth(type){
  if(type==='register') return authCard('Регистрация','Создайте аккаунт заказчика или фрилансера',`
  <div class="field"><label for="authName">Имя</label><input id="authName" placeholder="Ваше имя" autocomplete="name" data-on-blur="checkAuthField('authName')"></div>
  <div class="field"><label for="authEmail">Email или телефон</label><input id="authEmail" placeholder="example@mail.com или +992..." autocomplete="username" data-on-blur="checkAuthField('authEmail')"></div>
  ${pwField('authPassword','Пароль','Минимум 8 символов, буквы и цифры','new-password','onblur="checkAuthField(\'authPassword\')"')}
  <div class="field"><label for="authRole">Роль</label><select id="authRole"><option value="FREELANCER">Фрилансер</option><option value="CLIENT">Заказчик</option></select></div>
  <button class="btn primary" data-on-click="doAuth('register')">Создать аккаунт</button>
  <p class="auth-foot">Уже есть аккаунт? <a href="#login">Войти</a></p>`);
  return authCard('Вход','Войдите в аккаунт TajFreelance',`
  <div class="field"><label for="authEmail">Email или телефон</label><input id="authEmail" placeholder="example@mail.com или +992..." autocomplete="username" data-on-blur="checkAuthField('authEmail')"></div>
  ${pwField('authPassword','Пароль','Минимум 8 символов','current-password','onkeydown="if(event.key===\'Enter\')doAuth(\'login\')"')}
  <button class="btn primary" data-on-click="doAuth('login')">Войти</button>
  <p class="auth-foot"><a href="#forgot-password">Забыли пароль?</a> · <a href="#register">Регистрация</a></p>`);
}
function validPassword(p){return typeof p==='string' && p.length>=8 && p.length<=72 && /\p{L}/u.test(p) && /\d/.test(p);}
function setTokens(data){
  bumpSessionEpoch();
  state.accessToken=data.accessToken||'';
  state.refreshToken=data.refreshToken||'';
  state.wsManualClose=false;
  saveAuth();
}
async function doAuth(type){
  authAlert(''); setAuthBusy(true);
  try{ await _doAuth(type); } finally { setAuthBusy(false); }
}
async function _doAuth(type){
  const login=document.querySelector('#authEmail')?.value.trim();
  const password=document.querySelector('#authPassword')?.value||'';
  if(!login||!password){checkAuthField('authEmail');if(!password)fieldError('authPassword','Введите пароль');authAlert('Заполните все поля');toast('Заполните все поля');return;}
  try{
    let data;
    if(type==='register'){
      if(!validPassword(password)){fieldError('authPassword','Пароль: 8–72 символа, минимум одна буква и одна цифра');toast('Пароль: 8–72 символа, минимум одна буква и одна цифра');return;}
      const role=document.querySelector('#authRole').value;
      const payload={name:document.querySelector('#authName').value.trim(),password,role};
      if(login.includes('@')) payload.email=login; else payload.phone=login.replace(/[\s()-]/g,'');
      data=await api('/auth/register',{method:'POST',body:payload});
      state.role=role.toLowerCase();
      if(!data?.accessToken){
        // Enumeration-safe backend: 202 without tokens. Sign in with the same credentials;
        // the answer never reveals whether the contact was already registered.
        try{ data=await api('/auth/login',{method:'POST',body:{login,password}},false); }
        catch(e){
          if(e.status===429){toast(e.message);return;}
          toast('Заявка принята. Если эти данные можно использовать, войдите в аккаунт.');
          nav('login');return;
        }
      }
    }else{
      data=await api('/auth/login',{method:'POST',body:{login,password}},false);
    }
    setTokens(data);
    await loadPrivateData();
    toast(type==='login'?'Вы вошли':'Аккаунт создан. Подтвердите email или телефон.');
    setTimeout(()=>nav('dashboard'),150);
  }catch(e){
    authAlert(e.status===401?'Неверный логин или пароль':e.message);
    toast(e.status===401?'Неверный логин или пароль':e.message);
  }
}
function resetSessionState(keepStorage=false){
  closeModal(); state.reviewedContracts=new Set(); state.reviewEligibility={}; state.mySkills=[]; state.myPortfolio=[]; state.openReviewFormId=null; state.profileDraft=null; state.skillsLoaded=false;
  disconnectWebSocket();clearAuth(keepStorage);
  state.conversations=[];state.messages=[];state.activeConversationId=null;state.verification=null;
  state.contracts=[];state.notifications=[];state.proposals=[];state.unreadCount=0;
  state.myProjects=[];state.skills=[];state.proposalsView={status:'',page:0};state.userCache={};state.admin={filters:{},page:0,historyPage:0,reportsPage:0,skillQuery:''};
}
async function logout(){
  const refreshToken=state.refreshToken;
  resetSessionState();
  // Revokes this session's refresh family and its access tokens on the server immediately.
  if(refreshToken){try{await fetch(`${API_BASE}/auth/logout`,{method:'POST',headers:{'Content-Type':'application/json'},body:JSON.stringify({refreshToken})});}catch(_){}}
  nav('home');
}
async function logoutAll(){
  if(!confirm(t('Выйти на всех устройствах?')))return;
  try{ await api('/auth/logout-all',{method:'POST'}); }catch(e){ toast(e.message); return; }
  resetSessionState(); toast('Вы вышли на всех устройствах'); nav('login');
}
let sessionRevokedShown=false;
function handleSessionRevoked(){
  if(!state.accessToken && !state.refreshToken) return;
  resetSessionState();
  if(!sessionRevokedShown){sessionRevokedShown=true;setTimeout(()=>sessionRevokedShown=false,3000);toast('Сессия завершена. Войдите снова.');}
  if(!['login','register','forgot-password','reset-password','verify-email'].includes(state.page)) nav('login');
}

/* ---------- Password: forgot / reset / change ---------- */
function forgotPasswordPage(){
  return authCard('Восстановление пароля','Укажите email — мы отправим ссылку для сброса пароля',`
  <div class="field"><label for="forgotEmail">Email</label><input id="forgotEmail" type="email" placeholder="example@mail.com" autocomplete="email"></div>
  <button class="btn primary" data-on-click="requestPasswordReset()">Отправить ссылку</button>
  <p class="auth-foot"><a href="#login">Вернуться ко входу</a></p>`);
}
async function requestPasswordReset(){
  const email=document.querySelector('#forgotEmail')?.value.trim();
  if(!email||!email.includes('@')){toast('Введите корректный email');return;}
  try{ await api('/auth/forgot-password',{method:'POST',body:{email}},false);
    toast('Если аккаунт с этим email существует, письмо отправлено'); nav('login');
  }catch(e){toast(e.message);}
}
function resetPasswordPage(){
  if(!state.linkToken) return authCard('Сброс пароля','Ссылка недействительна или уже использована',`<a class="btn primary" href="#forgot-password">Запросить новую ссылку</a>`);
  return authCard('Новый пароль','Придумайте новый пароль. После смены все сессии будут завершены.',`
  ${pwField('resetPassword','Новый пароль','Минимум 8 символов, буквы и цифры','new-password')}
  ${pwField('resetConfirm','Повторите пароль','','new-password')}
  <button class="btn primary" data-on-click="submitPasswordReset()">Сохранить пароль</button>`);
}
async function submitPasswordReset(){
  const newPassword=document.querySelector('#resetPassword').value, confirmPassword=document.querySelector('#resetConfirm').value;
  if(!validPassword(newPassword)){toast('Пароль: 8–72 символа, минимум одна буква и одна цифра');return;}
  if(newPassword!==confirmPassword){toast('Пароли не совпадают');return;}
  try{ await api('/auth/reset-password',{method:'POST',body:{token:state.linkToken,newPassword,confirmPassword}},false);
    state.linkToken=''; resetSessionState(); toast('Пароль изменён. Войдите с новым паролем'); nav('login');
  }catch(e){toast(e.message);}
}
async function changePassword(){
  const currentPassword=document.querySelector('#cpCurrent').value, newPassword=document.querySelector('#cpNew').value, confirmPassword=document.querySelector('#cpConfirm').value;
  if(!currentPassword){toast('Введите текущий пароль');return;}
  if(!validPassword(newPassword)){toast('Пароль: 8–72 символа, минимум одна буква и одна цифра');return;}
  if(newPassword!==confirmPassword){toast('Пароли не совпадают');return;}
  try{
    const data=await api('/auth/change-password',{method:'POST',body:{currentPassword,newPassword,confirmPassword}},false);
    // Server revoked every session (including the chat socket); continue with the fresh one.
    disconnectWebSocket(); setTokens(data);
    toast('Пароль изменён. Другие устройства отключены'); render();
  }catch(e){toast(e.status===401||e.status===400?(e.message||'Неверный текущий пароль'):e.message);}
}

/* ---------- Contact verification ---------- */
async function verifyEmailPage(){
  if(!state.linkToken) return authCard('Подтверждение email','Ссылка недействительна или уже использована',`<a class="btn primary" style="width:100%" href="#${state.accessToken?'settings':'login'}">Продолжить</a>`);
  const token=state.linkToken; state.linkToken='';
  try{
    const r=await api('/auth/verify-email',{method:'POST',body:{token}},false);
    if(state.accessToken){try{state.verification=await api('/auth/verification-status');}catch(_){}}
    return authCard(r?.status==='ALREADY_VERIFIED'?'Email уже подтверждён':'Email подтверждён','Спасибо! Ваш адрес электронной почты подтверждён.',`<a class="btn primary" style="width:100%" href="#${state.accessToken?'dashboard':'login'}">Продолжить</a>`);
  }catch(e){
    return authCard('Не удалось подтвердить email', escapeHtml(e.status===429?e.message:'Ссылка недействительна, устарела или уже использована.'),`<a class="btn primary" style="width:100%" href="#${state.accessToken?'settings':'login'}">Запросить новое письмо</a>`);
  }
}
async function resendEmailVerification(){
  const email=state.me?.email; if(!email){toast('Email не указан в профиле');return;}
  try{await api('/auth/resend-verification',{method:'POST',body:{email}});toast('Письмо отправлено, проверьте почту');}catch(e){toast(e.message);}
}
async function sendPhoneOtp(){
  const phone=state.me?.phone; if(!phone){toast('Телефон не указан в профиле');return;}
  try{await api('/auth/resend-phone-verification',{method:'POST',body:{phone}});state.phoneOtpSentTo=phone;toast('Код отправлен по SMS. Он действует 5 минут');render();}
  catch(e){toast(e.status===503?'SMS-сервис временно недоступен':e.message);}
}
async function verifyPhoneOtp(){
  const phone=state.me?.phone, code=document.querySelector('#phoneOtp')?.value.trim();
  if(!/^\d{4,8}$/.test(code||'')){toast('Введите код из SMS');return;}
  try{const r=await api('/auth/verify-phone',{method:'POST',body:{phone,code}});state.phoneOtpSentTo='';
    state.verification=await api('/auth/verification-status').catch(()=>state.verification);
    toast(r?.status==='ALREADY_VERIFIED'?'Телефон уже подтверждён':'Телефон подтверждён');render();
  }catch(e){toast(e.status===429?e.message:'Неверный или просроченный код');}
}
function verificationBanner(){
  const v=state.verification; if(!v) return '';
  const needEmail=v.hasEmail&&!v.emailVerified, needPhone=v.hasPhone&&!v.phoneVerified;
  if(!needEmail&&!needPhone) return '';
  return `<section class="card" style="padding:16px 20px;margin-bottom:18px;border-color:var(--gold,#e0b04a)"><b>Подтвердите контакты</b><div class="muted" style="margin:6px 0 10px">${needEmail?'Email не подтверждён. ':''}${needPhone?'Телефон не подтверждён.':''}</div><button class="btn" data-on-click="nav('settings')">Подтвердить</button></section>`;
}
function verificationSection(){
  const v=state.verification||{};
  const row=(label,value,ok,actions)=>`<div class="listitem"><div><b>${label}</b><div class="muted">${escapeHtml(value||'—')}</div></div>${value?(ok?'<span class="tag success">✓ Подтверждён</span>':actions):''}</div>`;
  const phoneActions=state.phoneOtpSentTo?`<div class="row" style="gap:8px"><input id="phoneOtp" inputmode="numeric" autocomplete="one-time-code" maxlength="8" placeholder="Код из SMS" style="max-width:130px"><button class="btn primary" data-on-click="verifyPhoneOtp()">Подтвердить</button><button class="btn ghost" data-on-click="sendPhoneOtp()">Отправить снова</button></div>`:`<button class="btn" data-on-click="sendPhoneOtp()">Получить код</button>`;
  return `<section class="list card" style="margin-top:18px"><h2>Подтверждение контактов</h2>${row('Email',state.me?.email,v.emailVerified,`<button class="btn" data-on-click="resendEmailVerification()">Отправить письмо</button>`)}${row('Телефон',state.me?.phone,v.phoneVerified,phoneActions)}</section>`;
}
function securitySection(){
  return `<section class="card" style="padding:25px;margin-top:18px"><h2>Смена пароля</h2>
  <div class="field"><label>Текущий пароль</label><input id="cpCurrent" type="password" maxlength="72" autocomplete="current-password"></div>
  <div class="field"><label>Новый пароль</label><input id="cpNew" type="password" maxlength="72" autocomplete="new-password" placeholder="Минимум 8 символов, буквы и цифры"></div>
  <div class="field"><label>Повторите пароль</label><input id="cpConfirm" type="password" maxlength="72" autocomplete="new-password"></div>
  <button class="btn primary" data-on-click="changePassword()">Сменить пароль</button></section>
  <section class="card" style="padding:25px;margin-top:18px"><h2>Сессии</h2><p class="muted">Завершить все сессии на всех устройствах, включая это.</p><button class="btn" data-on-click="logoutAll()">Выйти на всех устройствах</button></section>`;
}
function openProposal(id){
  if(!state.accessToken){toast('Сначала войдите как фрилансер');nav('login');return;}
  if((state.me?.role||state.role).toString().toUpperCase()!=='FREELANCER'){toast('Отклик может отправить только фрилансер');return;}
  const p=normalizedProject(state.projects.find(x=>Number(x.id)===Number(id))||{id});
  document.body.insertAdjacentHTML('beforeend',`<div class="modalback" id="modal"><div class="modal"><div class="modalhead"><h2>Отклик на проект</h2><button class="close" aria-label="Закрыть окно" data-on-click="closeModal()">×</button></div><p class="muted">${escapeHtml(p.title)}</p><div class="field"><label>Ваша цена, сомони</label><input id="proposalPrice" type="number" min="1" value="${p.min||1}"></div><div class="field"><label>Срок выполнения, дней</label><input id="proposalDays" type="number" min="1" value="${p.days||30}"></div><div class="field"><label>Сопроводительное письмо</label><textarea id="proposalText" rows="5" minlength="10" placeholder="Минимум 10 символов"></textarea></div><button class="btn primary" style="width:100%" data-on-click="submitProposal(${id})">Отправить отклик</button></div></div>`);
  enhanceModal();
  window.TAJ_I18N.translateDom(document.querySelector('#modal'),state.language);
}
async function submitProposal(id){
  try{
    const result=await api(`/projects/${id}/proposals`,{method:'POST',body:{price:Number(document.querySelector('#proposalPrice').value),deliveryDays:Number(document.querySelector('#proposalDays').value),coverLetter:document.querySelector('#proposalText').value.trim()}});
    state.proposals.push(result);state.proposalsView={status:'',page:0};closeModal();toast('Отклик отправлен');await loadPublicData();
  }catch(e){toast(e.message);}
}
function openProjectModal(){
  if(!state.accessToken){toast('Войдите как заказчик');nav('login');return;}
  if((state.me?.role||state.role).toString().toUpperCase()!=='CLIENT'){toast('Проект может создать только заказчик');return;}
  const cats=flattenCategories(state.categories);
  document.body.insertAdjacentHTML('beforeend',`<div class="modalback" id="modal"><div class="modal"><div class="modalhead"><h2>Создать проект</h2><button class="close" aria-label="Закрыть окно" data-on-click="closeModal()">×</button></div><div class="field"><label>Название</label><input id="newTitle" minlength="5" placeholder="Например: Сайт для компании"></div><div class="field"><label>Категория</label><select id="newCat">${cats.map(c=>`<option value="${c.id}">${escapeHtml(c.name)}</option>`).join('')}</select></div><div class="field"><label>Описание</label><textarea id="newDesc" rows="4" minlength="20" placeholder="Опишите задачу (минимум 20 символов)"></textarea></div><div class="row"><div class="field" style="flex:1"><label>От, TJS</label><input id="newMin" type="number" min="0" value="2000"></div><div class="field" style="flex:1"><label>До, TJS</label><input id="newMax" type="number" min="0" value="5000"></div></div><div class="field"><label>Дедлайн (необязательно)</label><input id="newDeadline" type="datetime-local"></div><button class="btn primary" style="width:100%" data-on-click="createProject()">Опубликовать</button></div></div>`);
  enhanceModal();
  window.TAJ_I18N.translateDom(document.querySelector('#modal'),state.language);
}
async function createProject(){
  const payload={title:document.querySelector('#newTitle').value.trim(),description:document.querySelector('#newDesc').value.trim(),categoryId:Number(document.querySelector('#newCat').value),budgetMin:Number(document.querySelector('#newMin').value),budgetMax:Number(document.querySelector('#newMax').value)};
  const deadline=document.querySelector('#newDeadline').value;
  if(deadline)payload.deadline=new Date(deadline).toISOString();
  try{await api('/projects',{method:'POST',body:payload});closeModal();toast('Проект опубликован');await Promise.all([loadPublicData(),loadMyProjects()]);nav('projects');}catch(e){toast(e.message);}
}
async function completeContract(id){
  try{await api(`/contracts/${id}/complete`,{method:'POST'});toast('Сделка завершена');await loadPrivateData();render();}catch(e){toast(e.message);}
}
/* ---------- Reviews (POST /api/v1/reviews) ----------
   BUGFIX: the backend allows each side of a COMPLETED contract to leave
   exactly one review of the other, but the frontend previously had no UI
   for this at all. There is no GET endpoint to check in advance whether
   the current user already reviewed a given contract, so we optimistically
   show the button and rely on the 409 the backend returns
   ("You have already reviewed this contract") to hide it gracefully. */
function toggleReviewForm(contractId){
  state.openReviewFormId = state.openReviewFormId===contractId ? null : contractId;
  render();
}
function setReviewRating(contractId, value){
  const form=document.querySelector(`#reviewForm-${contractId}`);
  if(!form)return;
  form.dataset.rating=String(value);
  form.querySelectorAll('.star-btn').forEach(btn=>{
    btn.classList.toggle('active', Number(btn.dataset.value)<=value);
    btn.setAttribute('aria-pressed', String(Number(btn.dataset.value)===value));
  });
}
async function submitReview(event, contractId){
  event.preventDefault();
  const form=document.querySelector(`#reviewForm-${contractId}`);
  const rating=Number(form?.dataset.rating||0);
  if(!rating){ toast('Поставьте оценку от 1 до 5 звёзд'); return; }
  const text=document.querySelector(`#reviewText-${contractId}`)?.value.trim() || undefined;
  try{
    await api('/reviews', {method:'POST', body:{contractId, rating, text}});
    toast('Спасибо за отзыв!');
    state.reviewedContracts.add(contractId); state.reviewEligibility[contractId]='ALREADY_REVIEWED';
    state.openReviewFormId=null;
    render();
  }catch(e){
    if(/already reviewed/i.test(e.message||'')){
      // Backend's 409: this session just didn't know yet that a review
      // already exists for this (contract, author) pair — sync up instead
      // of showing a confusing error.
      state.reviewedContracts.add(contractId); state.reviewEligibility[contractId]='ALREADY_REVIEWED';
      state.openReviewFormId=null;
      toast('Вы уже оставили отзыв по этой сделке');
      render();
    } else {
      toast(errText(e));
    }
  }
}
let lastModalFocus=null;
function enhanceModal(){
  const overlay=document.querySelector('#modal'); if(!overlay)return;
  const dialog=overlay.querySelector('.modal'); if(!dialog)return;
  lastModalFocus=document.activeElement;
  overlay.setAttribute('role','presentation');
  dialog.setAttribute('role','dialog'); dialog.setAttribute('aria-modal','true'); dialog.setAttribute('tabindex','-1');
  linkFieldLabels(dialog);
  const heading=dialog.querySelector('.modalhead h2');
  if(heading){if(!heading.id)heading.id='active-modal-title';dialog.setAttribute('aria-labelledby',heading.id);}
  overlay.addEventListener('mousedown',event=>{if(event.target===overlay)closeModal();});
  const first=dialog.querySelector('input:not([type="hidden"]),select,textarea,button,[href],[tabindex]:not([tabindex="-1"])');
  first?.focus?.();
}
function closeModal(){
  document.querySelector('#modal')?.remove();
  const previous=lastModalFocus; lastModalFocus=null; previous?.focus?.();
}
document.addEventListener?.('keydown',event=>{
  if((event.key==='Enter'||event.key===' ') && event.target?.matches?.('[role="button"][tabindex="0"],tr[tabindex="0"]')){event.preventDefault();event.target.click();return;}
  const dialog=document.querySelector('#modal .modal'); if(!dialog)return;
  if(event.key==='Escape'){event.preventDefault();closeModal();return;}
  if(event.key!=='Tab')return;
  const items=Array.from(dialog.querySelectorAll('button:not([disabled]),input:not([disabled]),select:not([disabled]),textarea:not([disabled]),a[href],[tabindex]:not([tabindex="-1"])')).filter(el=>el.offsetParent!==null);
  if(!items.length){event.preventDefault();dialog.focus();return;}
  const first=items[0],last=items[items.length-1];
  if(event.shiftKey&&document.activeElement===first){event.preventDefault();last.focus();}
  else if(!event.shiftKey&&document.activeElement===last){event.preventDefault();first.focus();}
});
/* Open the project feed pre-filtered by a category id (subcategories included). */
function filterCat(id){state.pendingProjectFilter={categoryId:Number(id)||''};nav('projects');}
function searchHome(){state.pendingProjectFilter={q:document.querySelector('#homeSearch')?.value||'',categoryId:Number(document.querySelector('#homeCat')?.value)||''};nav('projects');}
function searchHeaderProjects(query){state.pendingProjectFilter={q:String(query||'').trim(),categoryId:''};nav('projects');}
/* Accessibility: a visible <label> inside .field is tied to its control (for/id) so screen readers announce it. */
let fieldLabelSeq=0;
function linkFieldLabels(root=document.querySelector('#app')){
  root?.querySelectorAll?.('.field').forEach(field=>{
    if(typeof field.querySelector!=='function') return;
    const label=field.querySelector(':scope > label:not([for])'); if(!label||label.querySelector('input,select,textarea')) return;
    const control=field.querySelector(':scope input:not([type="hidden"]), :scope select, :scope textarea'); if(!control) return;
    if(!control.id) control.id='fld-auto-'+(++fieldLabelSeq);
    label.setAttribute('for',control.id);
  });
}
function enhanceTableRegions(root=document.querySelector('#app')){
  root?.querySelectorAll?.('.table-wrap').forEach(region=>{
    if(!region.hasAttribute('tabindex'))region.setAttribute('tabindex','0');
    if(!region.hasAttribute('role'))region.setAttribute('role','region');
    if(!region.hasAttribute('aria-label'))region.setAttribute('aria-label',t('Таблица с горизонтальной прокруткой'));
  });
}
function isAdminPage(p){return ADMIN_PAGES.includes(p)||/^admin-(user|report|identity|identity-user)-\d+$/.test(p);}
function isDashboardPage(p){return ['chat','dashboard','proposals','orders','notifications','profile','settings','reports','identity'].includes(p)||/^report-\d+$/.test(p)||isAdminPage(p);}
let renderSequence=0;
async function render(){
  const sequence=++renderSequence; const pageAtStart=state.page;
  let content;
  // Loading state: if the page data takes longer than 150 ms, show a skeleton instead of the previous page.
  const slow=setTimeout(()=>{
    if(sequence!==renderSequence) return;
    const main=isDashboardPage(state.page)&&state.accessToken?document.querySelector('.dashmain'):null;
    if(main){ const head=main.querySelector('.page-head'); main.innerHTML=(head?head.outerHTML:'')+skeletonPage(); }
    else if(!['home','projects','how','login','register','forgot-password','reset-password'].includes(state.page)){
      const app=document.querySelector('#app'); if(app){ app.innerHTML=header()+`<div class="page"><div class="container">${skeletonPage()}</div></div>`; fitHeader(); }
    }
  },150);
  try{
    if(state.page==='home')content=home();
    else if(state.page==='projects')content=projects();
    else if(state.page==='freelancers')content=await freelancersPage();
    else if(state.page==='categories')content=await categoriesPage();
    else if(state.page.startsWith('category-'))content=await categoryDetailsPage(state.page.slice(9));
    else if(state.page==='how')content=how();
    else if(state.page==='login')content=auth('login');
    else if(state.page==='register')content=auth('register');
    else if(state.page==='forgot-password')content=forgotPasswordPage();
    else if(state.page==='reset-password')content=resetPasswordPage();
    else if(state.page==='verify-email')content=await verifyEmailPage();
    else if(state.page.startsWith('project-'))content=await detail(state.page.split('-')[1]);
    else if(state.page.startsWith('user-'))content=await publicProfilePage(state.page.slice(5));
    else if(state.page.startsWith('contract-'))content=await contractPage(state.page.slice(9));
    else if(isDashboardPage(state.page))content=await dashboard();
    else content=home();
    clearTimeout(slow);
    if(sequence!==renderSequence || state.page!==pageAtStart) return;
    document.querySelector('#app').innerHTML=isDashboardPage(state.page)&&state.accessToken?content:header()+`<div id="main-content" tabindex="-1">${content}</div>`;
    enhanceTableRegions(); linkFieldLabels();
    updateDocumentLanguage();
    window.TAJ_I18N.translateDom(document.querySelector('#app'),state.language);
    fitHeader();
    if(state.page==='projects')setTimeout(renderProjectFeed,0);
  }catch(e){
    clearTimeout(slow);
    console.error(e);
    document.querySelector('#app').innerHTML=header()+`<div id="main-content" tabindex="-1"><div class="page"><div class="container"><div class="empty card">Ошибка отображения: ${escapeHtml(e.message)}</div></div></div></div>`;
    enhanceTableRegions(); linkFieldLabels();
    updateDocumentLanguage();
    window.TAJ_I18N.translateDom(document.querySelector('#app'),state.language);
    fitHeader();
  }
}
/* Cross-tab session sync: logout in one tab ends the session in every tab; a token rotation or a different account
   signed in from another tab is adopted here instead of keeping (and later replaying) a stale refresh token. */
function onAuthStorage(e){
  if(e.key!=='tj_access_token' && e.key!=='tj_refresh_token') return;
  const access=localStorage.getItem('tj_access_token')||'', refresh=localStorage.getItem('tj_refresh_token')||'';
  if(!access && !refresh){ if(state.accessToken||state.refreshToken) handleSessionRevoked(); return; }
  if(refresh===state.refreshToken && access===state.accessToken) return;
  const prevUser=state.me?.id, wasSignedIn=!!state.refreshToken;
  state.accessToken=access; state.refreshToken=refresh;
  if(!wasSignedIn || jwtSubject(access)!==String(prevUser??'')){
    const keepPage=state.page; resetSessionState(true); state.accessToken=access; state.refreshToken=refresh;
    loadPrivateData().then(()=>{ state.page=keepPage; render(); });
  }
}
function jwtSubject(token){
  try{ return String(JSON.parse(atob(String(token).split('.')[1].replace(/-/g,'+').replace(/_/g,'/'))).sub??''); }catch(_){ return ''; }
}
window.addEventListener('storage',onAuthStorage);
window.addEventListener('hashchange',()=>{const [page,query]=splitHash(location.hash.slice(1));state.page=page;applyHashQuery(page,query);render();});
window.addEventListener('load',()=>init());
