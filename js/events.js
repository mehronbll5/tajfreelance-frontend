/* CSP-friendly event delegation (Stage 9.3).
   Templates no longer use inline on*="…" attributes (blocked by a strict Content-Security-Policy). They carry
   data-on-<event>="…" instead, e.g. <button data-on-click="nav('projects')">. One document-level listener per event
   type finds the elements on the event path and runs their action through a tiny interpreter for the small
   expression subset used in templates (calls, member access, literals, assignments, ===/!==, !, &&, ||, if(...)).
   It never uses eval/new Function, so the policy needs neither 'unsafe-inline' nor 'unsafe-eval'.
   Identifiers resolve to `event`, `this` (the element), names registered in window.TAJ_SCOPE, then window. */
(function(){
  'use strict';
  const EVENTS={click:'click',submit:'submit',input:'input',change:'change',keydown:'keydown',keyup:'keyup',mousedown:'mousedown',blur:'focusout',focus:'focusin',scroll:'scroll',load:'load',error:'error'};
  const CAPTURE={scroll:true,load:true,error:true};
  const cache=new Map();

  function tokenize(src){
    const out=[]; let i=0;
    while(i<src.length){
      const c=src[i];
      if(/\s/.test(c)){ i++; continue; }
      if(c==="'"||c==='"'||c==='`'){
        let j=i+1, s='';
        while(j<src.length&&src[j]!==c){
          if(src[j]==='\\'){ const n=src[j+1]; s+=n==='n'?'\n':n==='t'?'\t':n; j+=2; } else s+=src[j++];
        }
        if(j>=src.length) throw new SyntaxError('Unterminated string');
        out.push({t:'str',v:s}); i=j+1; continue;
      }
      if(/[0-9]/.test(c)||(c==='.'&&/[0-9]/.test(src[i+1]||''))){ const m=/^[0-9]*\.?[0-9]+(e[+-]?[0-9]+)?/i.exec(src.slice(i)); out.push({t:'num',v:Number(m[0])}); i+=m[0].length; continue; }
      if(/[A-Za-z_$]/.test(c)){ const m=/^[A-Za-z_$][\w$]*/.exec(src.slice(i)); out.push({t:'id',v:m[0]}); i+=m[0].length; continue; }
      const three=src.slice(i,i+3), two=src.slice(i,i+2);
      if(three==='==='||three==='!=='){ out.push({t:'op',v:three}); i+=3; continue; }
      if(['==','!=','&&','||','<=','>='].includes(two)){ out.push({t:'op',v:two}); i+=2; continue; }
      if('()[]{}.,;:=!<>+-?'.includes(c)){ out.push({t:'op',v:c}); i++; continue; }
      throw new SyntaxError('Unexpected character '+c);
    }
    return out;
  }

  /* Parser → small AST */
  function parse(src){
    const tk=tokenize(src); let p=0;
    const peek=v=>tk[p]&&tk[p].t==='op'&&tk[p].v===v;
    const eat=v=>{ if(!peek(v)) throw new SyntaxError('Expected '+v+' in '+src); p++; };
    function program(){ const body=[]; while(p<tk.length){ if(peek(';')){p++;continue;} body.push(statement()); } return {k:'prog',body}; }
    function statement(){
      if(tk[p]&&tk[p].t==='id'&&tk[p].v==='if'){ p++; eat('('); const test=expr(); eat(')'); const then=statement(); let alt=null; if(tk[p]&&tk[p].t==='id'&&tk[p].v==='else'){ p++; alt=statement(); } return {k:'if',test,then,alt}; }
      if(tk[p]&&tk[p].t==='id'&&tk[p].v==='return'){ p++; const arg=(p<tk.length&&!peek(';'))?expr():null; return {k:'ret',arg}; }
      const e=expr(); if(peek(';')) p++; return e;
    }
    function expr(){ return assign(); }
    function assign(){
      const left=ternary();
      if(peek('=')){ p++; if(left.k!=='id'&&left.k!=='mem') throw new SyntaxError('Bad assignment'); return {k:'assign',left,right:assign()}; }
      return left;
    }
    function ternary(){ const t=or(); if(peek('?')){ p++; const a=assign(); eat(':'); const b=assign(); return {k:'cond',t,a,b}; } return t; }
    function or(){ let l=and(); while(peek('||')){ p++; l={k:'or',l,r:and()}; } return l; }
    function and(){ let l=eq(); while(peek('&&')){ p++; l={k:'and',l,r:eq()}; } return l; }
    function eq(){ let l=rel(); while(peek('===')||peek('!==')||peek('==')||peek('!=')){ const op=tk[p++].v; l={k:'bin',op,l,r:rel()}; } return l; }
    function rel(){ let l=add(); while(peek('<')||peek('>')||peek('<=')||peek('>=')){ const op=tk[p++].v; l={k:'bin',op,l,r:add()}; } return l; }
    function add(){ let l=unary(); while(peek('+')||peek('-')){ const op=tk[p++].v; l={k:'bin',op,l,r:unary()}; } return l; }
    function unary(){ if(peek('!')){ p++; return {k:'not',a:unary()}; } if(peek('-')){ p++; return {k:'neg',a:unary()}; } return postfix(); }
    function postfix(){
      let e=primary();
      for(;;){
        if(peek('.')){ p++; const n=tk[p++]; if(!n||n.t!=='id') throw new SyntaxError('Bad member'); e={k:'mem',obj:e,prop:{k:'lit',v:n.v}}; }
        else if(peek('[')){ p++; const prop=expr(); eat(']'); e={k:'mem',obj:e,prop}; }
        else if(peek('(')){ p++; const args=[]; while(!peek(')')){ args.push(expr()); if(peek(',')) p++; else break; } eat(')'); e={k:'call',fn:e,args}; }
        else return e;
      }
    }
    function primary(){
      const t=tk[p++]; if(!t) throw new SyntaxError('Unexpected end in '+src);
      if(t.t==='num'||t.t==='str') return {k:'lit',v:t.v};
      if(t.t==='id'){
        if(t.v==='true') return {k:'lit',v:true}; if(t.v==='false') return {k:'lit',v:false};
        if(t.v==='null') return {k:'lit',v:null}; if(t.v==='undefined') return {k:'lit',v:undefined};
        if(t.v==='this') return {k:'this'};
        return {k:'id',v:t.v};
      }
      if(t.v==='('){ const e=expr(); eat(')'); return e; }
      if(t.v==='['){ const items=[]; while(!peek(']')){ items.push(expr()); if(peek(',')) p++; else break; } eat(']'); return {k:'arr',items}; }
      if(t.v==='{'){ const props=[]; while(!peek('}')){ const key=tk[p++]; if(!key||(key.t!=='id'&&key.t!=='str'&&key.t!=='num')) throw new SyntaxError('Bad key'); eat(':'); props.push([String(key.v),expr()]); if(peek(',')) p++; else break; } eat('}'); return {k:'obj',props}; }
      throw new SyntaxError('Unexpected token '+t.v+' in '+src);
    }
    return program();
  }

  const BLOCKED=new Set(['__proto__','prototype','constructor']);
  function lookup(name,ctx){
    if(name==='event') return ctx.event;
    if(name==='window') return window;
    const scope=window.TAJ_SCOPE;
    if(scope&&name in scope) return scope[name];
    if(name in window) return window[name];
    throw new ReferenceError(name+' is not defined');
  }
  function evaluate(n,ctx){
    switch(n.k){
      case 'prog': { let v; for(const s of n.body){ v=evaluate(s,ctx); if(ctx.returned) break; } return v; }
      case 'if': return evaluate(n.test,ctx)?evaluate(n.then,ctx):(n.alt?evaluate(n.alt,ctx):undefined);
      case 'ret': ctx.returned=true; ctx.value=n.arg?evaluate(n.arg,ctx):undefined; return ctx.value;
      case 'lit': return n.v;
      case 'this': return ctx.el;
      case 'id': return lookup(n.v,ctx);
      case 'arr': return n.items.map(x=>evaluate(x,ctx));
      case 'obj': { const o={}; n.props.forEach(([k,v])=>{ if(!BLOCKED.has(k)) o[k]=evaluate(v,ctx); }); return o; }
      case 'mem': { const o=evaluate(n.obj,ctx); const k=String(evaluate(n.prop,ctx)); if(BLOCKED.has(k)) throw new TypeError('Blocked property'); return o==null?undefined:o[k]; }
      case 'call': {
        let self, fn;
        if(n.fn.k==='mem'){ self=evaluate(n.fn.obj,ctx); const k=String(evaluate(n.fn.prop,ctx)); if(BLOCKED.has(k)) throw new TypeError('Blocked property'); fn=self==null?undefined:self[k]; }
        else fn=evaluate(n.fn,ctx);
        if(typeof fn!=='function') throw new TypeError('Not a function in data-on handler');
        if(fn===Function||fn===window.eval||fn===window.setTimeout&&typeof evaluate(n.args[0]||{k:'lit'},ctx)==='string') throw new TypeError('Blocked call');
        return fn.apply(self,n.args.map(a=>evaluate(a,ctx)));
      }
      case 'assign': {
        const v=evaluate(n.right,ctx);
        if(n.left.k==='id'){ const scope=window.TAJ_SCOPE; if(scope&&n.left.v in scope) scope[n.left.v]=v; else window[n.left.v]=v; return v; }
        const o=evaluate(n.left.obj,ctx), k=String(evaluate(n.left.prop,ctx)); if(BLOCKED.has(k)||o==null) throw new TypeError('Blocked assignment'); o[k]=v; return v;
      }
      case 'cond': return evaluate(n.t,ctx)?evaluate(n.a,ctx):evaluate(n.b,ctx);
      case 'or': return evaluate(n.l,ctx)||evaluate(n.r,ctx);
      case 'and': return evaluate(n.l,ctx)&&evaluate(n.r,ctx);
      case 'not': return !evaluate(n.a,ctx);
      case 'neg': return -evaluate(n.a,ctx);
      case 'bin': { const a=evaluate(n.l,ctx), b=evaluate(n.r,ctx);
        switch(n.op){ case '===':return a===b; case '!==':return a!==b; case '==':return a==b; case '!=':return a!=b; case '<':return a<b; case '>':return a>b; case '<=':return a<=b; case '>=':return a>=b; case '+':return a+b; case '-':return a-b; } }
    }
    throw new SyntaxError('Unsupported node '+n.k);
  }
  function compile(code){ let ast=cache.get(code); if(!ast){ ast=parse(code); cache.set(code,ast); } return ast; }
  /** Runs one data-on action; exported for tests. */
  function runAction(code,el,event){
    const ctx={el,event,returned:false,value:undefined};
    const result=evaluate(compile(code),ctx);
    if(ctx.returned&&ctx.value===false&&event){ event.preventDefault?.(); }
    return result;
  }
  function handle(name,attr){
    return function(event){
      // Emulates bubbling of inline handlers: every element on the path with the attribute runs, innermost first,
      // until one of them calls event.stopPropagation().
      let el=event.target&&event.target.nodeType===1?event.target:event.target?.parentElement;
      const nonBubbling=CAPTURE[name];
      while(el&&el!==document){
        if(el.hasAttribute&&el.hasAttribute(attr)&&!(el.disabled&&name==='click')){
          try{ runAction(el.getAttribute(attr),el,event); }
          catch(err){ console.error('data-on-'+name+' failed:',err); }
          if(event.cancelBubble||nonBubbling) break;
        } else if(nonBubbling) break;
        el=el.parentElement;
      }
    };
  }
  if(typeof document!=='undefined'&&document.addEventListener){
    Object.keys(EVENTS).forEach(name=>document.addEventListener(EVENTS[name],handle(name,'data-on-'+name),{capture:!!CAPTURE[name]}));
  }
  window.TAJ_EVENTS={runAction,parse};
})();
