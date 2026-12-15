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
function ownSlug(t){ return fetch(BASE+'/rest/v1/profile_owners?select=profile_slug&limit=1',{headers:{Authorization:'Bearer '+t,apikey:t}}).then(function(r){return r.ok?r.json():[];}).then(function(rows){return rows[0]&&rows[0].profile_slug||'';}).catch(function(){return '';}); }
function go(btn,item){
  var t=token(); if(!t){ location.href='/signup'; return; }
  btn.setAttribute('aria-busy','true');
  (slugFromUrl()?Promise.resolve(slugFromUrl()):ownSlug(t)).then(function(slug){
    if(!slug){ location.href='/profile'; return; }
    return fetch(BASE+'/functions/v1/kil-plan-checkout',{method:'POST',headers:{'Content-Type':'application/json',Authorization:'Bearer '+t},body:JSON.stringify({profile_slug:slug,item:item})})
      .then(function(r){return r.json();}).then(function(j){ if(j&&typeof j.url==='string'&&/^https:\/\/checkout\.stripe\.com\//.test(j.url)) location.href=j.url; else throw new Error('no url'); });
  }).catch(function(){ btn.removeAttribute('aria-busy'); location.href=btn.getAttribute('href')||'/pricing'; });   // any failure: fall back to the email request
}
document.addEventListener('click',function(e){
  var b=e.target.closest&&e.target.closest('[data-pay-item]'); if(!b||e.metaKey||e.ctrlKey||e.shiftKey) return;
  e.preventDefault(); go(b,b.getAttribute('data-pay-item'));
});
})();
