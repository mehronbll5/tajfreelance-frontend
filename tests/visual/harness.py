"""Visual/responsive verification harness (Playwright + Chromium).
Serves the static frontend and intercepts http://localhost:8080/api/v1 with FIXTURE data so layouts can be
inspected without the Spring Boot backend. Fixtures exist ONLY in this test harness; the shipped app contains no mock data."""
import json,re,subprocess,time,sys,os
from playwright.sync_api import sync_playwright
ROOT=os.path.abspath(os.path.join(os.path.dirname(__file__),'..','..'))
PORT=8099
def page_of(items,total=None): return {'content':items,'totalElements':total if total is not None else len(items),'totalPages':1,'number':0,'size':20}
CATS=[{'id':1,'name':'Веб-разработка','children':[],'openProjectCount':3,'description':'Сайты, сервисы и интеграции'},{'id':2,'name':'Мобильные приложения','children':[],'openProjectCount':1},{'id':3,'name':'Дизайн и графика','children':[]},{'id':4,'name':'Тексты и переводы','children':[]},{'id':5,'name':'SEO и маркетинг','children':[]},{'id':6,'name':'Видео и анимация','children':[]}]
PROJECTS=[{'id':i,'clientId':9,'categoryId':1+i%3,'title':t,'description':'Нужен специалист для выполнения задачи: описание проекта, требования к результату и порядок сдачи работы.','budgetMin':2000+i*500,'budgetMax':5000+i*900,'status':'CREATED','deadline':'2026-12-%02dT00:00:00Z'%(10+i),'createdAt':'2026-11-0%dT09:00:00Z'%(1+i%5),'categoryName':'Веб-разработка'} for i,t in enumerate(['Интернет-магазин на Laravel','Мобильное приложение для доставки','Фирменный стиль для кафе','Перевод документации на таджикский'],1)]
TOKEN='eyJhbGciOiAiSFMyNTYifQ.eyJzdWIiOiAiOSIsICJleHAiOiA0MTAyNDQ0ODAwfQ.sig'
ME={'id':9,'name':'Фарҳод Раҳимов','email':'f@example.com','role':'CLIENT','roles':['CLIENT'],'status':'ACTIVE','emailVerified':True}
def route(r):
    u=r.request.url; path=u.split('/api/v1',1)[1].split('?')[0]
    def j(b,code=200): r.fulfill(status=code,content_type='application/json',body=json.dumps(b))
    if path=='/auth/refresh': return j({'accessToken':TOKEN,'refreshToken':'r'})
    if path=='/categories': return j(CATS)
    if path=='/projects': return j(page_of(PROJECTS))
    if re.match(r'/projects/\d+$',path): return j(PROJECTS[0])
    if path=='/users/me': return j(ME)
    if re.search(r'/admin/(categories|skills)$',path): return j([])
    if path.startswith('/admin/') and not re.search(r'/\d+$',path): return j(page_of([]))
    if path.startswith('/auth/verification-status'): return j({'emailVerified':True,'phoneVerified':False})
    if path=='/conversations': return j([])
    if path=='/projects/mine': return j(page_of(PROJECTS[:2]))
    if path in('/contracts','/notifications','/proposals/my','/skills','/freelancers'): return j(page_of([]))
    if path.endswith('unread-count') or 'unread' in path: return j({'count':0})
    return j({},200)
def session(width=1280,height=800,logged=False,lang='ru',admin=False):
    ME['role']='ADMIN' if admin else 'CLIENT'; ME['roles']=[ME['role']]
    srv=subprocess.Popen([sys.executable,'-m','http.server',str(PORT)],cwd=ROOT,stdout=subprocess.DEVNULL,stderr=subprocess.DEVNULL); time.sleep(.8)
    pw=sync_playwright().start(); b=pw.chromium.launch(); ctx=b.new_context(viewport={'width':width,'height':height})
    ctx.add_init_script("localStorage.setItem('tj_language','%s');%s"%(lang,"localStorage.setItem('tj_access_token','eyJhbGciOiAiSFMyNTYifQ.eyJzdWIiOiAiOSIsICJleHAiOiA0MTAyNDQ0ODAwfQ.sig');localStorage.setItem('tj_refresh_token','r');" if logged else ''))
    ctx.route('**/api/v1/**',route); pg=ctx.new_page(); errs=[]; pg.on('pageerror',lambda e:errs.append(str(e)))
    def close(): b.close(); pw.stop(); srv.terminate()
    return pg,errs,close
