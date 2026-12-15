(function(){
'use strict';
/* Public display of Prime: SPONSORED chips on directory cards and the Prime ad-image slots (FINAL-SETUP sections 3, 4, 7).
   Flag-gated (KIL_FLAGS.primeUi, default false): OFF = no request, no DOM change. Reads only public rows (RLS shows active slots and live ads of profiles that still hold a Prime slot).
   Does not touch the directory scripts: it decorates cards after they render. */
var SUPA_URL='https://ovmqtzjfpzrbzrlkxwgw.supabase.co', SUPA_KEY='eyJhbGciOiJIUzI1NiIsInR5cCI6IkpXVCJ9.eyJpc3MiOiJzdXBhYmFzZSIsInJlZiI6Im92bXF0empmcHpyYnpybGt4d2d3Iiwicm9sZSI6ImFub24iLCJpYXQiOjE3ODEyMDM5OTEsImV4cCI6MjA5Njc3OTk5MX0.rqFG5illhiePFOnqkKaA7nVSv_LWtJ95HHW1NVIo6CQ';
function esc(s){return String(s==null?'':s).replace(/&/g,'&amp;').replace(/</g,'&lt;').replace(/>/g,'&gt;').replace(/"/g,'&quot;').replace(/'/g,'&#39;');}
function httpsOk(u){return /^https:\/\/[^\s<>"']+$/i.test(String(u||''))&&String(u).length<=600;}
var OURS=SUPA_URL+'/storage/v1/object/public/chat-images/';
function oursOk(u){u=String(u||''); return httpsOk(u)&&u.indexOf(OURS)===0&&u.indexOf('..')<0;}
function get(path){return fetch(SUPA_URL+'/rest/v1/'+path,{headers:{apikey:SUPA_KEY,Authorization:'Bearer '+SUPA_KEY}}).then(function(r){if(!r.ok) throw new Error('http '+r.status); return r.json();});}
var CHIP='position:absolute;bottom:10px;left:10px;font-size:.62rem;font-weight:800;letter-spacing:.12em;padding:3px 8px;border-radius:999px;background:rgba(0,0,0,.72);color:#00b4ff;border:1px solid #00b4ff;z-index:2';

/* ---- SPONSORED chips on directory cards (cards that link to /profile?slug=<holder>) ---- */
function slugOf(card){var h=card.getAttribute('href')||''; var m=/^\/profile\?slug=([a-z0-9-]{1,80})$/i.exec(h); return m?m[1].toLowerCase():'';}
function chipAll(root,holders){
  [].forEach.call(root.querySelectorAll('a.card'),function(c){
    if(c.getAttribute('data-sp')) return; var s=slugOf(c); if(!s||!holders[s]) return;
    c.setAttribute('data-sp','1'); var w=c.querySelector('.imgw')||c; var b=document.createElement('span'); b.className='kil-sp'; b.setAttribute('style',CHIP); b.textContent='SPONSORED'; w.appendChild(b);
  });
}
function chips(){
  var grid=document.getElementById('grid'); if(!grid) return;
  get('prime_slots?select=profile_slug&status=eq.active&limit=1000').then(function(rows){
    var h={}; rows.forEach(function(r){h[String(r.profile_slug||'').toLowerCase()]=1;});
    if(!Object.keys(h).length) return;
    chipAll(grid,h);
    if(window.MutationObserver) new MutationObserver(function(){chipAll(grid,h);}).observe(grid,{childList:true,subtree:true});
  }).catch(function(){});
}

/* ---- ad-image slots: <div data-kil-ad="discover|connect|culture|event|city"></div> ---- */
function ads(){
  var slots=[].slice.call(document.querySelectorAll('[data-kil-ad]')); if(!slots.length) return;
  slots.forEach(function(el){
    var pl=String(el.getAttribute('data-kil-ad')||''); if(!/^(discover|connect|culture|event|city)$/.test(pl)) return;
    get('profile_ads?select=profile_slug,image_url,link_url,alt&placement=eq.'+pl+'&active=is.true&limit=50').then(function(rows){
      rows=rows.filter(function(r){return oursOk(r.image_url);}); if(!rows.length) return;
      var r=rows[Math.floor(Math.random()*rows.length)];
      var img='<img src="'+esc(r.image_url)+'" alt="'+esc(r.alt||'Sponsored')+'" loading="lazy" referrerpolicy="no-referrer" style="display:block;width:100%;height:auto;border-radius:12px">';
      var inner=httpsOk(r.link_url)?'<a href="'+esc(r.link_url)+'" target="_blank" rel="sponsored noopener">'+img+'</a>':img;
      el.innerHTML='<div style="position:relative;max-width:728px;margin:14px auto;padding:0 12px"><span style="position:absolute;top:8px;left:20px;'+CHIP.replace('bottom:10px;left:10px;','')+'">SPONSORED</span>'+inner+'</div>';
    }).catch(function(){});
  });
}
function start(){ if(!(window.KIL_FLAGS&&window.KIL_FLAGS.primeUi)) return; chips(); ads(); }
if(document.readyState==='loading') document.addEventListener('DOMContentLoaded',start); else start();
})();
