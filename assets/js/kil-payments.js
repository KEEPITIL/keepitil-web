(function(){
'use strict';
/* KEEPITIL plan / service checkout buttons. ON (Joseph 2026-12-14); with KIL_FLAGS.payments false nothing is touched and every button keeps its email fallback. The client sends only
   {profile_slug, item}; the price lives in the edge function. Prime is never sold here (staff assign slots first-come). */
window.KIL_FLAGS = window.KIL_FLAGS || {};
if (typeof window.KIL_FLAGS.payments === 'undefined') window.KIL_FLAGS.payments = true;
if (!window.KIL_FLAGS.payments) return;
var BASE='https://ovmqtzjfpzrbzrlkxwgw.supabase.co', REF='ovmqtzjfpzrbzrlkxwgw';
function token(){ try{ var r=JSON.parse(localStorage.getItem('sb-'+REF+'-auth-token')||'null'); return r&&r.access_token||''; }catch(e){ return ''; } }
function slugFromUrl(){ var m=/[?&]slug=([a-z0-9-]{1,80})(?:&|$)/.exec(location.search); return m?m[1]:''; }
/* Every profile the signed-in user owns. A failed lookup is an error (never "no profile"), so a network blip cannot send an owner to the wrong place. */
/* The signed-in user's id, from the session token. RLS on profile_owners lets everyone read every row, so the lookup MUST filter by owner_id. */
function uid(t){ try{ var p=t.split('.')[1].replace(/-/g,'+').replace(/_/g,'/'); var s=JSON.parse(atob(p+'==='.slice((p.length+3)%4))).sub; return /^[0-9a-f-]{36}$/i.test(s||'')?s:''; }catch(e){ return ''; } }
function ownSlugs(t){ var id=uid(t); if(!id) return Promise.reject(TERMINAL('no user')); return fetch(BASE+'/rest/v1/profile_owners?select=profile_slug&owner_id=eq.'+id+'&order=profile_slug',{headers:{Authorization:'Bearer '+t,apikey:t}}).then(function(r){ if(!r.ok) throw new Error('lookup'); return r.json(); }).then(function(rows){ var out=[]; (Array.isArray(rows)?rows:[]).forEach(function(x){ if(x&&typeof x.profile_slug==='string'&&out.indexOf(x.profile_slug)<0) out.push(x.profile_slug); }); return out; }); }
/* One profile: the explicit ?slug=, else the only one the user owns, else ask. Resolves '' when the user has none; rejects with 'cancel' when they dismiss the picker. Never silently picks the first. */
function chooseSlug(t){
  var want=slugFromUrl();
  /* Ownership is always read first. A link naming a profile this account does not own is never swapped for another silently: the owner chooses, or nothing is sent. */
  return ownSlugs(t).then(function(list){
    if(want) return list.indexOf(want)>=0 ? want : (list.length ? pick(list) : '');
    return list.length>1 ? pick(list) : (list[0]||'');
  });
}
function pick(list){
  return new Promise(function(resolve,reject){
    var wrap=document.createElement('div'); wrap.id='kil-pay-pick'; wrap.setAttribute('role','dialog'); wrap.setAttribute('aria-modal','true'); wrap.setAttribute('aria-label','Choose a profile');
    wrap.style.cssText='position:fixed;inset:0;z-index:99999;display:flex;align-items:center;justify-content:center;background:rgba(0,0,0,.6)';
    var box=document.createElement('div'); box.style.cssText='background:#161616;color:#fff;border:1px solid #333;border-radius:12px;padding:18px;max-width:340px;width:90%';
    var h=document.createElement('p'); h.textContent='Which profile is this for?'; h.style.cssText='margin:0 0 10px;font-weight:700'; box.appendChild(h);
    var prev=document.activeElement;
    function done(fn,v){ cancelPick=null; document.removeEventListener('keydown',key,true); if(wrap.parentNode) wrap.parentNode.removeChild(wrap); try{ if(prev&&prev.focus) prev.focus(); }catch(e){} fn(v); }
    function key(e){ if(e.key==='Escape'){ e.preventDefault(); done(reject,new Error('cancel')); } }
    document.addEventListener('keydown',key,true);
    cancelPick=function(){ done(reject,new Error('cancel')); };
    list.forEach(function(sl){ var b=document.createElement('button'); b.type='button'; b.setAttribute('data-pick-slug',sl); b.textContent=sl; b.style.cssText='display:block;width:100%;margin:6px 0;padding:10px;border-radius:8px;border:1px solid #444;background:#222;color:#fff;cursor:pointer'; b.addEventListener('click',function(){ done(resolve,sl); }); box.appendChild(b); });
    var c=document.createElement('button'); c.type='button'; c.setAttribute('data-pick-cancel','1'); c.textContent='Cancel'; c.style.cssText='display:block;width:100%;margin-top:10px;padding:8px;border:0;background:none;color:#aaa;cursor:pointer'; c.addEventListener('click',function(){ done(reject,new Error('cancel')); }); box.appendChild(c);
    wrap.appendChild(box); document.body.appendChild(wrap); var f=box.querySelector('[data-pick-slug]'); if(f) f.focus();
  });
}
/* One checkout at a time. The lock is taken synchronously, before any await, so a double-click cannot start two; every failure and cancel releases it. After a successful hand-off to Stripe it stays held until the page is shown again (back button). */
var busy=false, handedOff=false;
/* Owner + auth generation: every sign-in, sign-out or account switch starts a new generation, and everything begun in an older one (request, retry, picker, poll, message) is dropped, even if the same person signs back in. */
var seenOwner=ownerNow(), gen=0, cancelPick=null;
function ownerNow(){ var t=token(); return t?uid(t):''; }
function epoch(){ var now=ownerNow(); if(now!==seenOwner){ seenOwner=now; gen++; resetForAccount(); } return gen; }
function resetForAccount(){
  busy=false; confirming=false; handedOff=false;
  if(cancelPick) cancelPick();
  clearErr();
  var l=document.querySelectorAll('[data-pay-item][aria-busy]'); for(var i=0;i<l.length;i++) l[i].removeAttribute('aria-busy');
  var bar=document.getElementById&&document.getElementById('kil-plan-intent'); if(bar&&bar.parentNode) bar.parentNode.removeChild(bar);
  offerIntent();
}
if(window.addEventListener) ['storage','focus','pageshow'].forEach(function(n){ window.addEventListener(n,function(){ epoch(); }); });
function stamp(){ var g=epoch(); return function(){ return epoch()!==g; }; }
function keyFor(owner,sl,item){ return 'kilpay:'+owner+'|'+sl+'|'+item; }
/* Back from a paid checkout (?plan=paid): forget a request id ONLY after reading the order back as paid (own plan_orders rows are readable by the owner). The URL alone proves nothing.
   Before the webhook has marked the row paid, or if the read fails, the id is kept: a re-click then returns the same session instead of a duplicate. */
function storedFor(sl){ var out=[]; try{ for(var i=0;i<sessionStorage.length;i++){ var k=sessionStorage.key(i); if(k&&k.indexOf(keyFor(ownerNow(),sl,''))===0) out.push(k); } }catch(e){} return out; }
(function(){
  if(!/[?&]plan=paid(?:&|$)/.test(location.search)) return;
  var sl=slugFromUrl(), t=token(), id=t&&uid(t); if(!sl||!id) return;
  var n=0, gap=window.KIL_PAY_POLL_MS||2500, stale=stamp();
  (function look(){
    if(stale()||!storedFor(sl).length) return;
    fetch(BASE+'/rest/v1/plan_orders?select=item,client_request_id&status=eq.paid&owner_id=eq.'+id+'&profile_slug=eq.'+encodeURIComponent(sl),{headers:{Authorization:'Bearer '+t,apikey:t}})
      .then(function(r){ return r.ok?r.json():[]; }).then(function(rows){
        if(stale()) return;
        (Array.isArray(rows)?rows:[]).forEach(function(o){ if(!o||!o.client_request_id||typeof o.item!=='string') return; var k=keyFor(id,sl,o.item); try{ if(sessionStorage.getItem(k)===o.client_request_id) sessionStorage.removeItem(k); }catch(e){} });
        if(storedFor(sl).length&&++n<4) setTimeout(look,gap);
      }).catch(function(){});
  })();
})();
function release(btn){ busy=false; if(btn) btn.removeAttribute('aria-busy'); }
/* A client request id per (profile, item), kept for the tab: a repeat click or a retry after a lost reply carries the same id, so the server returns the same pending order and the same Stripe session. */
function newId(){ try{ var a=new Uint8Array(16); (window.crypto||{}).getRandomValues(a); var s=''; for(var i=0;i<a.length;i++) s+=(a[i]<16?'0':'')+a[i].toString(16); return s; }catch(e){ return String(Date.now())+Math.random().toString(16).slice(2)+Math.random().toString(16).slice(2); } }
function reqId(slug,item,fresh){ var k=keyFor(ownerNow(),slug,item), v=''; try{ v=fresh?'':sessionStorage.getItem(k)||''; if(!v){ v=newId(); sessionStorage.setItem(k,v); } }catch(e){ v=v||newId(); } return v; }
var confirming=false;
function showNote(btn,text){ clearErr(btn); if(!text||!btn||!btn.parentNode) return; var s=document.createElement('span'); s.setAttribute('data-pay-err','1'); s.setAttribute('role','status'); s.style.cssText='display:block;margin-top:6px;font-size:.85em'; s.textContent=text; btn.parentNode.insertBefore(s,btn.nextSibling); }
/* The Stripe session is complete but the webhook has not marked the order paid yet: keep the id, say so, and poll this order until it reads paid or cancelled. No email fallback and no new checkout meanwhile. */
function confirmOrder(btn,slug,item,rid,t){
  var id=uid(t), n=0, gap=window.KIL_PAY_POLL_MS||3000, stale=stamp(); confirming=true; showNote(btn,'Checking payment status\u2026');
  (function look(){
    if(stale()) return;
    var again=function(){ if(stale()) return; if(++n<20) setTimeout(look,gap); else { confirming=false; showNote(btn,'Still confirming your payment. It will show on your profile shortly.'); } };
    var now=token();
    fetch(BASE+'/rest/v1/plan_orders?select=status&owner_id=eq.'+id+'&client_request_id=eq.'+encodeURIComponent(rid),{headers:{Authorization:'Bearer '+now,apikey:now}})
      .then(function(r){ return r.ok?r.json():[]; }).then(function(rows){
        if(stale()) return;
        var st=rows&&rows[0]&&rows[0].status;
        if(st==='paid'||st==='cancelled'){ try{ sessionStorage.removeItem(keyFor(id,slug,item)); }catch(e){} confirming=false; showNote(btn,st==='paid'?'Payment confirmed. Thank you!':''); return; }
        again();
      }).catch(again);
  })();
}
/* One status/retry message on the page at a time: starting or reporting anything removes every older one, so a stale Try again can never sit next to another card's. */
function clearErr(){ var l=document.querySelectorAll('[data-pay-err]'); for(var i=0;i<l.length;i++) if(l[i].parentNode) l[i].parentNode.removeChild(l[i]); }
function itemLabel(btn,item){ try{ var a=btn.closest&&btn.closest('article'), h=a&&a.querySelector('h2,h3'); if(h&&h.textContent.trim()) return h.textContent.trim(); }catch(e){} return String(item).replace(/[-_]+/g,' '); }
/* Explicit Try again for anything that may have reached the server (timeout, network error, 5xx incl. 502, 429): the request id is KEPT, so the retry returns the same order and session. No silent switch to the email. */
function showRetry(btn,item,slug,rid){
  clearErr(); if(!btn||!btn.parentNode) return;
  var name=itemLabel(btn,item), s=document.createElement('span'); s.setAttribute('data-pay-err','1'); s.setAttribute('data-pay-for',item); s.setAttribute('role','alert'); s.style.cssText='display:block;margin-top:6px;font-size:.85em';
  s.appendChild(document.createTextNode("We couldn't start checkout for "+name+". ")); var r=document.createElement('button'); r.type='button'; r.setAttribute('data-pay-retry','1'); r.setAttribute('aria-label','Try again: '+name); r.textContent='Try again'; r.style.cssText='margin-left:4px;cursor:pointer';
  var old=stamp();
  r.addEventListener('click',function(e){ e.preventDefault(); if(old()) return; go(btn,item,slug,rid); });   // closes over THIS card's item, profile and request id
  s.appendChild(r); btn.parentNode.insertBefore(s,btn.nextSibling); try{ r.focus(); }catch(e){}
}
function post(t,body){
  var ctl=typeof AbortController==='function'?new AbortController():null, tm=ctl&&setTimeout(function(){ ctl.abort(); },window.KIL_PAY_TIMEOUT_MS||30000);
  return fetch(BASE+'/functions/v1/kil-plan-checkout',{method:'POST',headers:{'Content-Type':'application/json',Authorization:'Bearer '+t},body:JSON.stringify(body),signal:ctl?ctl.signal:undefined})
    .then(function(r){ clearTimeout(tm); return r; },function(e){ clearTimeout(tm); throw e; });
}
function TERMINAL(m){ var e=new Error(m||'terminal'); e.terminal=true; return e; }
/* A signed-out visitor picked a plan: remember it (two days) through sign-up and log-in, then offer to continue. Never starts a checkout by itself. */
var INTENT='kil-plan-intent';
function keepIntent(item,owner){ try{ localStorage.setItem(INTENT,JSON.stringify({item:item,owner:owner,at:Date.now()})); }catch(e){} }
function dropIntent(){ try{ localStorage.removeItem(INTENT); }catch(e){} }
function intent(){ try{ var v=JSON.parse(localStorage.getItem(INTENT)||'null'); return v&&/^general_(monthly|yearly)$/.test(v.item)&&(!v.owner||v.owner===ownerNow())&&Date.now()-v.at<48*3600*1000?v.item:''; }catch(e){ return ''; } }
function offerIntent(){
  var item=intent(), root=document.documentElement; if(!item||!token()||!document.body||(root&&root.classList&&root.classList.contains('kil-app'))) return;
  /* only once there is a profile to upgrade: with none yet the choice is kept, and looked at again while they create one */
  var g=gen, tries=0, gap=window.KIL_PAY_POLL_MS||5000;
  (function look(){
    ownSlugs(token()).then(function(list){ if(g!==gen||intent()!==item) return; if(list.length) showIntent(item); else if(++tries<60) setTimeout(look,gap); }).catch(function(){});
  })();
}
function showIntent(item){
  if(document.getElementById('kil-plan-intent')) return;
  var bar=document.createElement('div'); bar.id='kil-plan-intent'; bar.setAttribute('role','region'); bar.setAttribute('aria-label','Finish your upgrade');
  bar.style.cssText='position:relative;z-index:50;margin:72px auto 0;max-width:640px;padding:12px 14px;border:1px solid #333;border-radius:12px;background:#161616;color:#fff;display:flex;flex-wrap:wrap;gap:10px;align-items:center';
  var s=document.createElement('span'); s.textContent=item==='general_yearly'?'Finish upgrading to General (yearly).':'Finish upgrading to General.'; bar.appendChild(s);
  var go1=document.createElement('button'); go1.type='button'; go1.setAttribute('data-pay-item',item); go1.textContent='Continue'; go1.style.cssText='min-height:44px;padding:0 16px;cursor:pointer'; bar.appendChild(go1);
  var no=document.createElement('button'); no.type='button'; no.setAttribute('data-intent-dismiss','1'); no.textContent='Not now'; no.style.cssText='min-height:44px;padding:0 12px;border:0;background:none;color:#aaa;cursor:pointer';
  no.addEventListener('click',function(){ dropIntent(); if(bar.parentNode) bar.parentNode.removeChild(bar); }); bar.appendChild(no);
  document.body.insertBefore(bar,document.body.firstChild);
}
offerIntent();
function go(btn,item,slug0,rid0){
  epoch(); if(busy||confirming) return;
  clearErr();
  var cur={slug:slug0||'',rid:rid0||''};   // a retry reuses the profile and request id of the failed attempt: never asks again
  var switched=stamp(); if(busy||confirming) return; busy=true;
  var t=token(); if(!t){ release(btn); keepIntent(item,''); location.href='/signup?plan='+encodeURIComponent(item); return; }
  btn.setAttribute('aria-busy','true');
  (slug0?Promise.resolve(slug0):chooseSlug(t)).then(function(slug){
    if(switched()) return;
    if(!slug){ release(btn); keepIntent(item,uid(t)); location.href='/profile'; return; }
    dropIntent();
    cur.slug=slug; var rid=cur.rid||reqId(slug,item); cur.rid=rid;
    return post(t,{profile_slug:slug,item:item,client_request_id:rid}).then(function(r){
      return r.json().catch(function(){ return null; }).then(function(j){
        if(switched()) return;
        if(r.ok&&j&&j.state==='payment_processing'){ release(btn); confirmOrder(btn,slug,item,rid,t); return; }
        if(r.ok&&j&&typeof j.url==='string'&&/^https:\/\/checkout\.stripe\.com\//.test(j.url)){ handedOff=true; location.href=j.url; return; }
        // A server-confirmed terminal answer (400, 409, 401, 403 ...) ends this request id; anything that may have created the order (5xx, 429, 408, a 200 without a url) keeps it.
        if(r.status>=400&&r.status<500&&r.status!==408&&r.status!==429){ reqId(slug,item,true); throw TERMINAL(); }
        throw new Error('retry');
      });
    });
  }).catch(function(e){
    if(switched()) return;   // the reset already unlocked the page for the new account; never release their lock
    if(e&&e.message==='cancel') return release(btn);
    release(btn);
    if(e&&e.terminal){ location.href=btn.getAttribute('href')||'/pricing'; return; }   // confirmed refusal: fall back to the email request
    showRetry(btn,item,cur.slug,cur.rid);
  });
}
if(window.addEventListener) window.addEventListener('pageshow',function(e){ if(handedOff&&e&&e.persisted){ handedOff=false; busy=false; var b=document.querySelector('[data-pay-item][aria-busy]'); if(b) b.removeAttribute('aria-busy'); } });
document.addEventListener('click',function(e){
  var b=e.target.closest&&e.target.closest('[data-pay-item]'); if(!b||e.metaKey||e.ctrlKey||e.shiftKey) return;
  e.preventDefault(); go(b,b.getAttribute('data-pay-item'));
});
})();
