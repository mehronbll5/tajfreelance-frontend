"""Runs the app under an ENFORCED strict CSP (no 'unsafe-inline' / 'unsafe-eval' for scripts) and drives the main
interactions through data-on-* delegation. Fails on CSP violations or JS errors."""
import sys,os; sys.path.insert(0,os.path.dirname(__file__))
from harness import *
CSP="default-src 'self'; script-src 'self'; style-src 'self' 'unsafe-inline'; img-src 'self' data: blob: https:; font-src 'self'; connect-src 'self' http://localhost:8080 ws://localhost:8080; object-src 'none'; base-uri 'self'; frame-ancestors 'none'"
def run():
    problems=[]
    pg,errs,close=session(1280,900,lang='ru',logged=True)
    def doc(route):
        r=route.fetch(); route.fulfill(response=r,headers={**r.headers,'content-security-policy':CSP})
    pg.route('**/index.html*',doc)
    pg.on('console',lambda m: problems.append(m.text) if ('Content Security Policy' in m.text or 'data-on-' in m.text) else None)
    pg.goto('http://localhost:%d/index.html#home'%PORT); pg.wait_for_timeout(700)
    steps=[]
    pg.click('.links button:has-text("Проекты")'); pg.wait_for_timeout(400); steps.append(('nav click',pg.evaluate('location.hash').startswith('#projects')))
    pg.fill('#projectSearch','Laravel'); pg.wait_for_timeout(500); steps.append(('debounced input',"q=Laravel" in pg.evaluate('location.hash')))
    pg.select_option('.language-control select','en'); pg.wait_for_timeout(500); steps.append(('change → setLanguage',pg.evaluate("document.documentElement.lang")=='en'))
    pg.select_option('.language-control select','ru'); pg.wait_for_timeout(400)
    pg.evaluate("location.hash='projects'"); pg.wait_for_timeout(500)
    pg.click('.project-row .btn:not(.primary)'); pg.wait_for_timeout(500); steps.append(('card button',pg.evaluate('location.hash').startswith('#project-')))
    pg.evaluate("openProjectModal()"); pg.wait_for_timeout(300); pg.click('#modal .close'); pg.wait_for_timeout(200); steps.append(('modal close button',pg.locator('#modal').count()==0))
    pg.evaluate("location.hash='login'"); pg.wait_for_timeout(300)
    close()
    for name,ok in steps:
        print('OK ' if ok else 'FAIL',name)
        if not ok: problems.append('step failed: '+name)
    for e in errs: problems.append('JS error: '+e)
    for p in problems: print('PROBLEM',p)
    print('csp problems:',len(problems)); return problems
if __name__=='__main__': sys.exit(1 if run() else 0)
