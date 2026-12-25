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
function ownSlugs(t){ var id=uid(t); if(!id) return Promise.reject(new Error('no user')); return fetch(BASE+'/rest/v1/profile_owners?select=profile_slug&owner_id=eq.'+id+'&order=profile_slug',{headers:{Authorization:'Bearer '+t,apikey:t}}).then(function(r){ if(!r.ok) throw new Error('lookup'); return r.json(); }).then(function(rows){ var out=[]; (Array.isArray(rows)?rows:[]).forEach(function(x){ if(x&&typeof x.profile_slug==='string'&&out.indexOf(x.profile_slug)<0) out.push(x.profile_slug); }); return out; }); }
/* One profile: the explicit ?slug=, else the only one the user owns, else ask. Resolves '' when the user has none; rejects with 'cancel' when they dismiss the picker. Never silently picks the first. */
function chooseSlug(t){
  if(slugFromUrl()) return Promise.resolve(slugFromUrl());
  return ownSlugs(t).then(function(list){ return list.length>1 ? pick(list) : (list[0]||''); });
}
function pick(list){
  return new Promise(function(resolve,reject){
    var wrap=document.createElement('div'); wrap.id='kil-pay-pick'; wrap.setAttribute('role','dialog'); wrap.setAttribute('aria-modal','true'); wrap.setAttribute('aria-label','Choose a profile');
    wrap.style.cssText='position:fixed;inset:0;z-index:99999;display:flex;align-items:center;justify-content:center;background:rgba(0,0,0,.6)';
    var box=document.createElement('div'); box.style.cssText='background:#161616;color:#fff;border:1px solid #333;border-radius:12px;padding:18px;max-width:340px;width:90%';
    var h=document.createElement('p'); h.textContent='Which profile is this for?'; h.style.cssText='margin:0 0 10px;font-weight:700'; box.appendChild(h);
    var prev=document.activeElement;
    function done(fn,v){ document.removeEventListener('keydown',key,true); if(wrap.parentNode) wrap.parentNode.removeChild(wrap); try{ if(prev&&prev.focus) prev.focus(); }catch(e){} fn(v); }
    function key(e){ if(e.key==='Escape'){ e.preventDefault(); done(reject,new Error('cancel')); } }
    document.addEventListener('keydown',key,true);
    list.forEach(function(sl){ var b=document.createElement('button'); b.type='button'; b.setAttribute('data-pick-slug',sl); b.textContent=sl; b.style.cssText='display:block;width:100%;margin:6px 0;padding:10px;border-radius:8px;border:1px solid #444;background:#222;color:#fff;cursor:pointer'; b.addEventListener('click',function(){ done(resolve,sl); }); box.appendChild(b); });
    var c=document.createElement('button'); c.type='button'; c.setAttribute('data-pick-cancel','1'); c.textContent='Cancel'; c.style.cssText='display:block;width:100%;margin-top:10px;padding:8px;border:0;background:none;color:#aaa;cursor:pointer'; c.addEventListener('click',function(){ done(reject,new Error('cancel')); }); box.appendChild(c);
    wrap.appendChild(box); document.body.appendChild(wrap); var f=box.querySelector('[data-pick-slug]'); if(f) f.focus();
  });
}
/* One checkout at a time. The lock is taken synchronously, before any await, so a double-click cannot start two; every failure and cancel releases it. After a successful hand-off to Stripe it stays held until the page is shown again (back button). */
var busy=false, handedOff=false;
/* Back from a paid checkout: forget this tab's request ids for the profile so buying the same item again starts a new order (not a 409). */
(function(){ try{ if(/[?&]plan=paid(?:&|$)/.test(location.search)){ var sl=slugFromUrl(), pre='kilpay:'+(sl?sl+'|':''), del=[]; for(var i=0;i<sessionStorage.length;i++){ var k=sessionStorage.key(i); if(k&&k.indexOf(pre)===0) del.push(k); } del.forEach(function(k){ sessionStorage.removeItem(k); }); } }catch(e){} })();
function release(btn){ busy=false; if(btn) btn.removeAttribute('aria-busy'); }
/* A client request id per (profile, item), kept for the tab: a repeat click or a retry after a lost reply carries the same id, so the server returns the same pending order and the same Stripe session. */
function newId(){ try{ var a=new Uint8Array(16); (window.crypto||{}).getRandomValues(a); var s=''; for(var i=0;i<a.length;i++) s+=(a[i]<16?'0':'')+a[i].toString(16); return s; }catch(e){ return String(Date.now())+Math.random().toString(16).slice(2)+Math.random().toString(16).slice(2); } }
function reqId(slug,item,fresh){ var k='kilpay:'+slug+'|'+item, v=''; try{ v=fresh?'':sessionStorage.getItem(k)||''; if(!v){ v=newId(); sessionStorage.setItem(k,v); } }catch(e){ v=v||newId(); } return v; }
function go(btn,item){
  if(busy) return;
  busy=true;
  var t=token(); if(!t){ release(btn); location.href='/signup'; return; }
  btn.setAttribute('aria-busy','true');
  var fallback=function(){ release(btn); location.href=btn.getAttribute('href')||'/pricing'; };   // any failure: fall back to the email request
  chooseSlug(t).then(function(slug){
    if(!slug){ release(btn); location.href='/profile'; return; }
    return fetch(BASE+'/functions/v1/kil-plan-checkout',{method:'POST',headers:{'Content-Type':'application/json',Authorization:'Bearer '+t},body:JSON.stringify({profile_slug:slug,item:item,client_request_id:reqId(slug,item)})})
      .then(function(r){ return r.json().then(function(j){ if(!r.ok) reqId(slug,item,true); return j; }); })
      .then(function(j){ if(j&&typeof j.url==='string'&&/^https:\/\/checkout\.stripe\.com\//.test(j.url)){ handedOff=true; location.href=j.url; } else throw new Error('no url'); });
  }).catch(function(e){ if(e&&e.message==='cancel') release(btn); else fallback(); });
}
if(window.addEventListener) window.addEventListener('pageshow',function(e){ if(handedOff&&e&&e.persisted){ handedOff=false; busy=false; var b=document.querySelector('[data-pay-item][aria-busy]'); if(b) b.removeAttribute('aria-busy'); } });
document.addEventListener('click',function(e){
  var b=e.target.closest&&e.target.closest('[data-pay-item]'); if(!b||e.metaKey||e.ctrlKey||e.shiftKey) return;
  e.preventDefault(); go(b,b.getAttribute('data-pay-item'));
});
})();
