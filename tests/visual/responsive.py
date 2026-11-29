"""Responsive sweep: opens every key route at every required width, reports JS errors, horizontal overflow and
elements that stick out of the viewport. Optional: SHOTS=1 saves screenshots to /tmp/shots."""
import sys,os,json; sys.path.insert(0,os.path.dirname(__file__))
from harness import *
WIDTHS=[320,360,375,390,430,768,820,1024,1280,1440,1920]
PUBLIC=['home','projects','project-1','freelancers','categories','how','login','register','forgot-password']
PRIVATE=['dashboard','notifications','chat','profile','settings','proposals','orders']
JS_OVERFLOW="""()=>{const W=document.documentElement.clientWidth;const bad=[];
 document.querySelectorAll('body *').forEach(e=>{const r=e.getBoundingClientRect();if(r.width&&r.right>W+1&&getComputedStyle(e).position!=='fixed'){let p=e.parentElement,clipped=false;while(p&&p!==document.body){const o=getComputedStyle(p).overflowX;if(o==='auto'||o==='scroll'||o==='hidden'){clipped=true;break}p=p.parentElement}if(!clipped)bad.push((e.className||e.tagName).toString().slice(0,40)+':'+Math.round(r.right))}});
 return {scroll:document.documentElement.scrollWidth>W,bad:bad.slice(0,5)}}"""
def run(widths=WIDTHS,lang='ru'):
    shots=os.environ.get('SHOTS'); os.makedirs('/tmp/shots',exist_ok=True); fails=[]; n=0
    for w in widths:
        for logged,pages in ((False,PUBLIC),(True,PRIVATE)):
            pg,errs,close=session(w,900 if w>=768 else 800,logged=logged,lang=lang)
            pg.goto('http://localhost:%d/index.html#%s'%(PORT,pages[0])); pg.wait_for_timeout(500)
            for name in pages:
                pg.evaluate("n=>{location.hash=n}",name); pg.wait_for_timeout(450); n+=1
                r=pg.evaluate(JS_OVERFLOW)
                if r['scroll'] or r['bad']: fails.append((w,name,r))
                if shots: pg.screenshot(path='/tmp/shots/%s_%d.png'%(name,w))
            for e in errs: fails.append((w,'JS_ERROR',e))
            close()
    print('checked',n,'route×width combinations'); print('failures:',len(fails))
    for f in fails: print(' ',f)
    return fails
if __name__=='__main__':
    ws=[int(x) for x in sys.argv[1:]] or WIDTHS
    sys.exit(1 if run(ws) else 0)

# ---- Text overflow audit (Stage 9 phase 3) ------------------------------------------------------------
ADMIN=['admin','admin-users','admin-reports','admin-sanctions','admin-categories','admin-skills','admin-identity','admin-vip']
MODALS={'project-create':"openProjectModal()",'proposal':"openProposal(1)",'report':"openReportModal('PROJECT',1)",'profile-edit':"openProfileModal()",'vip-grant':"openVipGrantModal(9,'grant')"}
AUDIT_WIDTHS=[320,390,768,1366]
# Interactive/label-like elements whose text must never be clipped or stick out of the parent.
JS_TEXT_OVERFLOW="""()=>{const sel='button,.btn,a,.tag,.chip,.cat,.tab,.sidebtn,.mobile-nav-item,label,th,td,h1,h2,h3,h4,small,b,strong,span,p,select,option';
 const out=[];const path=e=>{let s=e.tagName.toLowerCase();if(e.id)s+='#'+e.id;const c=(typeof e.className==='string'?e.className:'').trim().split(/\\s+/).filter(Boolean).slice(0,2);if(c.length)s+='.'+c.join('.');return s};
 const scrollable=e=>{for(let p=e.parentElement;p&&p!==document.body;p=p.parentElement){const o=getComputedStyle(p).overflowX;if(o==='auto'||o==='scroll')return p}return null};
 document.querySelectorAll(sel).forEach(e=>{const cs=getComputedStyle(e);if(cs.display==='none'||cs.visibility==='hidden'||!e.offsetParent&&cs.position!=='fixed')return;
  if(e.closest('.sr-only,[aria-hidden="true"],svg'))return; if(cs.textOverflow==='ellipsis'||e.closest('[data-ellipsis]'))return;
  const r=e.getBoundingClientRect();if(!r.width||!r.height)return;
  if(e.tagName!=='SELECT'&&e.tagName!=='OPTION'&&e.scrollWidth>e.clientWidth+1&&cs.overflowX!=='auto'&&cs.overflowX!=='scroll'&&e.clientWidth>0){out.push(path(e)+' scroll '+e.scrollWidth+'>'+e.clientWidth);return}
  const p=e.parentElement;if(!p||scrollable(e))return;const pr=p.getBoundingClientRect(),pcs=getComputedStyle(p);
  if(pcs.display==='contents'||p.scrollWidth>p.clientWidth+1&&(pcs.overflowX==='auto'||pcs.overflowX==='scroll'))return;
  if(r.right>pr.right+1.5||r.left<pr.left-1.5)out.push(path(e)+' outside '+path(p)+' '+Math.round(r.right-pr.right));});
 return [...new Set(out)].slice(0,40)}"""
def text_overflow(langs=('ru','tg','en'),widths=AUDIT_WIDTHS,shots_dir=None):
    found=[]
    for lang in langs:
        for w in widths:
            for kind,pages in (('public',PUBLIC),('private',PRIVATE),('admin',ADMIN),('modal',list(MODALS))):
                pg,errs,close=session(w,900,logged=kind!='public',lang=lang,admin=kind in('admin','modal'))
                pg.goto('http://localhost:%d/index.html#%s'%(PORT,'dashboard' if kind=='modal' else pages[0])); pg.wait_for_timeout(600)
                for name in pages:
                    if kind=='modal':
                        pg.evaluate("()=>{try{closeModal()}catch(e){}}"); pg.evaluate("c=>{try{(0,eval)(c)}catch(e){}}",MODALS[name]); pg.wait_for_timeout(450)
                    else:
                        pg.evaluate("n=>{location.hash=n}",name); pg.wait_for_timeout(450)
                    items=pg.evaluate(JS_TEXT_OVERFLOW)
                    for it in items: found.append((name,lang,w,it))
                    if shots_dir and items: pg.screenshot(path=os.path.join(shots_dir,'%s_%s_%d.png'%(name,lang,w)))
                for e in errs: found.append(('JS_ERROR',lang,w,e))
                close()
    return found
