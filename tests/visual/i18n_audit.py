"""Finds untranslated UI text: Cyrillic in English mode; Russian-only letters (ы щ) in Tajik mode.
User-generated content (data-user-content) is ignored."""
import sys,os; sys.path.insert(0,os.path.dirname(__file__))
from harness import *
from responsive import PUBLIC,PRIVATE,text_overflow
JS="""(mode)=>{const out=new Set();const w=document.createTreeWalker(document.querySelector('#app'),NodeFilter.SHOW_TEXT);
const bad=mode==='en'?/[\\u0400-\\u04FF]/:/[ыщЫЩ]/;
while(w.nextNode()){const n=w.currentNode,t=n.nodeValue.trim();if(!t||!bad.test(t))continue;
 if(n.parentElement.closest('[data-user-content],.project h3,.project p,.project-row h3,.project-row p,script,style'))continue;out.add(t.slice(0,80))}
 document.querySelectorAll('[placeholder],[aria-label],[title]').forEach(e=>['placeholder','aria-label','title'].forEach(a=>{const v=e.getAttribute(a);if(v&&bad.test(v))out.add('@'+a+': '+v.slice(0,70))}));
 return [...out]}"""
def run():
    res={}
    for lang in ('en','tg'):
        for logged,pages in ((False,PUBLIC),(True,PRIVATE)):
            pg,errs,close=session(1280,900,logged=logged,lang=lang)
            pg.goto('http://localhost:%d/index.html#%s'%(PORT,pages[0])); pg.wait_for_timeout(500)
            for name in pages:
                pg.evaluate("n=>{location.hash=n}",name); pg.wait_for_timeout(400)
                for t in pg.evaluate(JS,lang): res.setdefault((lang,t),[]).append(name)
            close()
    for (lang,t),pgs in sorted(res.items()): print(lang,'|',t,'|',','.join(sorted(set(pgs))))
    print('untranslated strings:',len(res)); return res
def run_overflow():
    shots=os.environ.get('SHOTS'); shots and os.makedirs(shots,exist_ok=True)
    found=text_overflow(shots_dir=shots)
    for page,lang,w,sel in found: print('%s | %s | %d | %s'%(page,lang,w,sel))
    print('overflowing elements:',len(found)); return found
if __name__=='__main__':
    if '--overflow' in sys.argv: sys.exit(1 if run_overflow() else 0)
    sys.exit(1 if run() else 0)
