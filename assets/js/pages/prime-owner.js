(function(){
'use strict';
/* Owner panel on /profile: basic analytics (General/Prime) and the Prime ad-image editor. Flag-gated (KIL_FLAGS.primeUi, default false):
   with the flag off this file does nothing and makes no request. Needs db/drafts/2026-12-14-prime-ads-analytics.sql applied. Plain listeners, no delegated actions. */
var SUPA_URL='https://ovmqtzjfpzrbzrlkxwgw.supabase.co', SUPA_KEY='eyJhbGciOiJIUzI1NiIsInR5cCI6IkpXVCJ9.eyJpc3MiOiJzdXBhYmFzZSIsInJlZiI6Im92bXF0empmcHpyYnpybGt4d2d3Iiwicm9sZSI6ImFub24iLCJpYXQiOjE3ODEyMDM5OTEsImV4cCI6MjA5Njc3OTk5MX0.rqFG5illhiePFOnqkKaA7nVSv_LWtJ95HHW1NVIo6CQ';
var PLACEMENTS=[['discover','Discover'],['connect','Connect'],['culture','Culture'],['event','Event pages'],['city','City pages']];
function esc(s){return String(s==null?'':s).replace(/&/g,'&amp;').replace(/</g,'&lt;').replace(/>/g,'&gt;').replace(/"/g,'&quot;').replace(/'/g,'&#39;');}
function httpsOk(u){return /^https:\/\/[^\s<>"']+$/i.test(String(u||''))&&String(u).length<=600;}
function sum(rows){return rows.reduce(function(a,r){return a+(r.views||0);},0);}
function start(){
  if(!(window.KIL_FLAGS&&window.KIL_FLAGS.primeUi)) return;
  var slug=(new URLSearchParams(location.search).get('slug')||'').toLowerCase().replace(/[^a-z0-9-]/g,''); if(!slug||!window.supabase) return;
  var sb=window.supabase.createClient(SUPA_URL,SUPA_KEY);
  sb.auth.getSession().then(function(r){
    var uid=r&&r.data&&r.data.session&&r.data.session.user&&r.data.session.user.id; if(!uid) return;
    return sb.from('profile_owners').select('profile_slug').eq('profile_slug',slug).eq('owner_id',uid).limit(1).then(function(o){
      if(!(o&&o.data&&o.data.length)) return;   /* visitors and other owners get nothing */
      return Promise.all([sb.rpc('is_prime',{p_slug:slug}),sb.rpc('profile_stats',{p_slug:slug,p_days:30}),sb.from('profile_ads').select('placement,image_url,link_url,alt,active').eq('profile_slug',slug)]).then(function(a){
        mount(sb,slug,!!(a[0]&&a[0].data),(a[1]&&a[1].data)||[],(a[2]&&a[2].data)||[]);
      });
    });
  }).catch(function(){});
}
function mount(sb,slug,prime,stats,ads){
  var anchor=document.querySelector('.pf-cta')||document.getElementById('pfBio'); if(!anchor||document.getElementById('kilOwnerPanel')) return;
  var by={}; ads.forEach(function(a){by[a.placement]=a;});
  var h='<h3 style="margin:0 0 8px;font-size:1rem">Your listing performance</h3><p style="margin:0 0 12px">Profile views, last 30 days: <b>'+sum(stats)+'</b>'+(stats.length?' ('+stats.length+' active days)':'')+'</p>';
  if(!prime){ h+='<p style="margin:0">Ad images are part of Prime. <a href="/pricing">See plans</a>.</p>'; }
  else{
    h+='<h3 style="margin:0 0 8px;font-size:1rem">Your ad images <span style="font-size:.65rem;letter-spacing:.12em;color:var(--blue,#00b4ff);border:1px solid currentColor;border-radius:999px;padding:2px 7px">SPONSORED</span></h3><p style="margin:0 0 10px;font-size:.85rem">Swap your ad images any time. Use secure (https) image links.</p>';
    PLACEMENTS.forEach(function(p){var a=by[p[0]]||{};
      h+='<fieldset data-pl="'+p[0]+'" style="border:1px solid rgba(255,255,255,.14);border-radius:10px;margin:0 0 10px;padding:10px"><legend style="padding:0 6px">'+esc(p[1])+'</legend>'
       +'<input type="url" data-f="image" placeholder="Image link (https://)" value="'+esc(a.image_url||'')+'" maxlength="600" style="width:100%;margin:4px 0;padding:10px;border-radius:8px">'
       +'<input type="url" data-f="link" placeholder="Where it goes (https://, optional)" value="'+esc(a.link_url||'')+'" maxlength="600" style="width:100%;margin:4px 0;padding:10px;border-radius:8px">'
       +'<input type="text" data-f="alt" placeholder="Short description" value="'+esc(a.alt||'')+'" maxlength="140" style="width:100%;margin:4px 0;padding:10px;border-radius:8px">'
       +'<button type="button" data-save="'+p[0]+'" style="margin-top:6px;padding:10px 14px;border-radius:8px;font-weight:800">Save</button> <span data-msg role="status" style="font-size:.85rem"></span></fieldset>';});
  }
  var box=document.createElement('div'); box.id='kilOwnerPanel'; box.style.cssText='margin:12px 0;padding:14px;border:1px solid rgba(255,255,255,.18);border-radius:12px;background:rgba(0,0,0,.45);font-size:.9rem;line-height:1.5'; box.innerHTML=h;
  anchor.parentNode.insertBefore(box,anchor.nextSibling);
  [].forEach.call(box.querySelectorAll('button[data-save]'),function(btn){btn.addEventListener('click',function(){
    var fs=btn.closest('fieldset'), pl=btn.getAttribute('data-save'), msg=fs.querySelector('[data-msg]');
    var img=fs.querySelector('[data-f=image]').value.trim(), link=fs.querySelector('[data-f=link]').value.trim(), alt=fs.querySelector('[data-f=alt]').value.trim();
    if(!httpsOk(img)){msg.textContent='Use a secure image link that starts with https://'; return;}
    if(link&&!httpsOk(link)){msg.textContent='The destination link must start with https://'; return;}
    msg.textContent='Saving.'; btn.disabled=true;
    sb.from('profile_ads').upsert({profile_slug:slug,placement:pl,image_url:img,link_url:link||null,alt:alt||null,active:true},{onConflict:'profile_slug,placement'}).then(function(r){
      btn.disabled=false; msg.textContent=(r&&r.error)?(/Prime/.test(r.error.message||'')?'Ad images are part of Prime.':'Could not save. Please try again.'):'Saved.';
    },function(){btn.disabled=false; msg.textContent='Could not save. Please try again.';});
  });});
}
if(document.readyState==='loading') document.addEventListener('DOMContentLoaded',start); else start();
})();
