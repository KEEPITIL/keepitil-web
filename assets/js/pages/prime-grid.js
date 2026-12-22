(function(){
'use strict';
/* Public Prime ranked grid. Flag-gated: with KIL_FLAGS.primeUi false it renders a plain "not available" note and makes NO request. */
var SUPA_URL='https://ovmqtzjfpzrbzrlkxwgw.supabase.co', SUPA_KEY='eyJhbGciOiJIUzI1NiIsInR5cCI6IkpXVCJ9.eyJpc3MiOiJzdXBhYmFzZSIsInJlZiI6Im92bXF0empmcHpyYnpybGt4d2d3Iiwicm9sZSI6ImFub24iLCJpYXQiOjE3ODEyMDM5OTEsImV4cCI6MjA5Njc3OTk5MX0.rqFG5illhiePFOnqkKaA7nVSv_LWtJ95HHW1NVIo6CQ';
var root=document.getElementById('primeRoot'); if(!root) return;
var PRICE={county:[1000,900,800,700,600],city:[500,400,300,200,100]};   /* state has no grid price: by arrangement */
var SCOPES={state:'State',county:'County',city:'City'}, ORDER={state:0,county:1,city:2};
var CATS=['Venues','Brands','Artists','Promoters','Creators','Marketing & Media','Event Services','Communities'];
var cat='';
function esc(s){return String(s==null?'':s).replace(/&/g,'&amp;').replace(/</g,'&lt;').replace(/>/g,'&gt;').replace(/"/g,'&quot;').replace(/'/g,'&#39;');}
function slugOk(s){return /^[a-z0-9-]{1,80}$/.test(String(s||''));}
function money(n,yearly){return '$'+(yearly?n*10:n).toLocaleString('en-US');}
function get(path){return fetch(SUPA_URL+'/rest/v1/'+path,{headers:{apikey:SUPA_KEY,Authorization:'Bearer '+SUPA_KEY}}).then(function(r){if(!r.ok) throw new Error('http '+r.status); return r.json();});}
/* New columns state, county, city, category may not exist yet: every read is guarded. */
function regionOf(s){return String(s.scope==='state'?(s.state||s.region):s.scope==='county'?(s.county||s.region):(s.city||s.region)||'');}
function inCat(s){return !cat||!s.category||s.category===cat;}
function render(slots,names){
  var regions={}; slots.forEach(function(s){if(!SCOPES[s.scope]||!inCat(s)) return; var rg=regionOf(s); var k=s.scope+'|'+rg; (regions[k]=regions[k]||{scope:s.scope,region:rg,ranks:{}}).ranks[s.rank]=s;});
  var keys=Object.keys(regions).sort(function(a,b){var A=regions[a],B=regions[b]; return ORDER[A.scope]-ORDER[B.scope]||A.region.localeCompare(B.region);}), q=(document.getElementById('primeQ')||{}).value||'', ql=q.trim().toLowerCase();
  var html='';
  keys.forEach(function(k){var g=regions[k]; if(ql&&g.region.toLowerCase().indexOf(ql)<0) return;
    html+='<section class="pr-region"><h2>'+esc(g.region)+' <small>'+SCOPES[g.scope]+'</small></h2><ol class="pr-ranks">';
    for(var r=1;r<=5;r++){var s=g.ranks[r], p=g.scope==='state'?0:PRICE[g.scope][r-1];
      if(s&&slugOk(s.profile_slug)) html+='<li><b>#'+r+'</b> <a href="/profile?slug='+encodeURIComponent(s.profile_slug)+'">'+esc(names[s.profile_slug]||s.profile_slug)+'</a> <span class="pr-sp">SPONSORED</span></li>';
      else html+='<li class="open"><b>#'+r+'</b> Open: '+(g.scope==='state'?'by arrangement':money(p)+'/month or '+money(p,true)+'/year')+' <a href="mailto:info@keepitil.com?subject='+encodeURIComponent('Prime '+SCOPES[g.scope]+' #'+r+' - '+g.region+(cat?' - '+cat:''))+'">Contact us to reserve</a></li>';
    }
    html+='</ol></section>';
  });
  root.querySelector('#primeList').innerHTML=html||'<p class="pr-empty">No ranks are held in that area yet. Every rank there is open: request one by email.</p>';
}
function init(){
  if(!(window.KIL_FLAGS&&window.KIL_FLAGS.primeUi)){ root.innerHTML='<p class="pr-empty">This page is not available yet.</p>'; return; }
  root.innerHTML='<label class="pr-q">Industry <select id="primeCat"><option value="">All industries</option>'+CATS.map(function(c){return '<option>'+esc(c)+'</option>';}).join('')+'</select></label><label class="pr-q">Find your area <input id="primeQ" type="search" placeholder="State, county or city" maxlength="80" autocomplete="off"></label><div id="primeList" aria-live="polite"><p class="pr-empty">Loading ranks.</p></div>';
  var base='prime_slots?select=scope,region,rank,profile_slug', tail='&status=eq.active&order=region.asc,rank.asc&limit=1000';
  get(base+',state,county,city,category'+tail).catch(function(){return get(base+tail);}).then(function(slots){
    var slugs=slots.map(function(s){return s.profile_slug;}).filter(slugOk).filter(function(v,i,a){return a.indexOf(v)===i;});
    var done=function(names){render(slots,names); document.getElementById('primeQ').addEventListener('input',function(){render(slots,names);}); var c=document.getElementById('primeCat'); if(c) c.addEventListener('change',function(){cat=c.value; render(slots,names);});};
    if(!slugs.length) return done({});
    return get('profile_meta?select=slug,display_name&slug=in.('+slugs.join(',')+')&limit=1000').then(function(rows){var n={};rows.forEach(function(r){n[r.slug]=r.display_name;});done(n);},function(){done({});});
  }).catch(function(){ document.getElementById('primeList').innerHTML='<p class="pr-empty">Ranks could not load. Please try again.</p>'; });
}
init();
})();
