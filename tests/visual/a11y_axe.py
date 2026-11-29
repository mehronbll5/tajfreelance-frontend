"""axe-core WCAG 2.1 A/AA audit of the main pages (ru/tg/en). axe is loaded from AXE_JS (path) or downloaded from
jsDelivr into /tmp on first run. Prints violations as: page | lang | rule | impact | count | first selector."""
import sys,os,urllib.request; sys.path.insert(0,os.path.dirname(__file__))
from harness import *
from responsive import PUBLIC,PRIVATE
AXE=os.environ.get('AXE_JS','/tmp/axe/axe.min.js')
def axe_source():
    if not os.path.exists(AXE):
        os.makedirs(os.path.dirname(AXE),exist_ok=True)
        urllib.request.urlretrieve('https://cdn.jsdelivr.net/npm/axe-core@4.10.2/axe.min.js',AXE)
    return open(AXE,encoding='utf-8').read()
MODALS={'modal-project':"openProjectModal()",'modal-report':"openReportModal('PROJECT',1)"}
def run(langs=('ru','tg','en'),width=1280):
    src=axe_source(); found=[]
    for lang in langs:
        for logged,pages in ((False,PUBLIC),(True,PRIVATE+['admin','admin-users']+list(MODALS))):
            pg,errs,close=session(width,900,logged=logged,lang=lang,admin=logged)
            pg.goto('http://localhost:%d/index.html#%s'%(PORT,pages[0])); pg.wait_for_timeout(600)
            pg.add_script_tag(content=src)
            for name in pages:
                if name in MODALS: pg.evaluate("location.hash='dashboard'"); pg.wait_for_timeout(400); pg.evaluate("()=>{%s}"%MODALS[name]); pg.wait_for_timeout(400)
                else: pg.evaluate("n=>{location.hash=n}",name); pg.wait_for_timeout(500)
                res=pg.evaluate("""async()=>{const r=await axe.run(document,{runOnly:{type:'tag',values:['wcag2a','wcag2aa','wcag21a','wcag21aa']},resultTypes:['violations']});
                  return r.violations.map(v=>[v.id,v.impact,v.nodes.length,(v.nodes[0]&&v.nodes[0].target.join(' '))||''])}""")
                for rule,impact,n,sel in res: found.append((name,lang,rule,impact,n,sel))
                if name in MODALS: pg.evaluate("()=>{try{closeModal()}catch(e){}}")
            close()
    for f in found: print('%s | %s | %s | %s | %d | %s'%f)
    print('axe violations:',len(found)); return found
if __name__=='__main__': sys.exit(1 if run() else 0)
