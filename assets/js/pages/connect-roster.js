/* KEEPITIL connect/index.html: inline script "roster" moved verbatim to an external file (CSP: no executable inline script). */
// roster reset 2026-07-21 — rebuild from Google Sheet + web research. Seeded with the 2 gold standards.
/* ARTISTS COME FROM ARTICLES (Founder 2026-08-26: "public view profiles will not be on the
   connected page. just article artist template").
   The seed used to hardcode Groove Trooper with a SoundCloud avatar and a link to
   /profile.html. Both are gone: the roster is now whatever has an artist article, the
   picture is his current profile picture, and the card opens the article. Empty here so
   there is exactly one source of truth — see the blog_articles fetch below. */
const ART=[],BRND=[],ORG=[],VEN=[
  /* No seeded venues: venue cards come from the venues table only (a venue set to draft drops off the Scene). */
];
// Each item carries kinds=[...]; multi-category profiles (once claimed) can list several.
let DATA=[].concat(
  ART.map(x=>Object.assign({},x,{kinds:['artist']})),
  BRND.map(x=>Object.assign({},x,{kinds:['brand']})),
  ORG.map(x=>Object.assign({},x,{kinds:['organizer']})),
  VEN.map(x=>Object.assign({},x,{kinds:['venue']}))
);
const KL={artist:'Artist',brand:'Brand',organizer:'Organizer',venue:'Venue',services:'Services',event:'Event'};
/* BRANDS ABSORBS ORGANIZERS at the filter level (Founder 2026-08-31). One place decides what
   a tab matches, so the count in the header and the list in the grid can never disagree. */
const KIND_MATCH={artist:['artist'],brand:['brand','organizer'],venue:['venue'],services:['services'],event:['event']};
const matchesKind=(x,k)=>(KIND_MATCH[k]||[k]).some(kk=>(x.kinds||[]).includes(kk));
const cnt=k=>DATA.filter(x=>matchesKind(x,k)).length;
/* HONEST HERO COUNTS (rendering truth, 2026-12-18): the stats read "–" until every roster fetch has settled, so a visitor (or a crawler snapshot) never sees a "0" that only means "not loaded yet". Once settled a category with no published entries is hidden, the same rule syncTabs() applies to its tab. */
let _settled=false;
/* PER-SOURCE LOAD STATE (Echo's #707 review, 12-22): a failed fetch, an HTTP error or the 10 s timeout used to look exactly like a valid empty list ("No brands yet"). Each roster source is loading | ok | failed; an empty category whose source failed says so and offers Try again, and its hero count stays a dash instead of a 0 nobody measured. */
const SRC={profile:'loading',articles:'loading',venues:'loading'};
const KIND_SRC={artist:['articles'],brand:['profile'],venue:['profile','venues']};   /* Connect = exactly Artists | Brands | Venues (Joe 12-22 17:40); events live on Discover only */
const srcState=k=>{var l=KIND_SRC[k]||[];return l.some(n=>SRC[n]==='failed')?'failed':(l.some(n=>SRC[n]==='loading')?'loading':'ok');};
const fmtN=(k,n)=>n;
const curKind=()=>{try{return kind;}catch(e){return 'artist';}};   /* kind is declared further down; the first paintStats() runs before it */
/* HERO COUNT FOLLOWS THE SELECTED TAB (Joe 12-22): one stat, the tab's own count ("15 ARTISTS", "N BRANDS", "N VENUES", "N EVENTS"). While loading it reads a dash in the same box; once settled an empty category reads 0 (its tab stays, with an empty state). */
const paintStats=()=>{var k=curKind();[['cA','artist'],['cB','brand'],['cV','venue']].forEach(function(p){var el=document.getElementById(p[0]);if(!el)return;var n=cnt(p[1]);el.textContent=(srcState(p[1])==='failed'&&!n)?'\u2013':(_settled?fmtN(p[1],n):(n?fmtN(p[1],n):'\u2013'));var w=el.parentNode;if(w)w.style.display=(p[1]===k)?'':'none';});};
paintStats();
// ---- genre buckets (tightened) ----
const BUCKETS=[['House',['house','tech house','deep house','bass house','latin house','jackin house','soulful house','organic house','disco tech','afro house','afro','disco']],
['Techno',['techno','hard techno','minimal techno','deep techno','dark techno','acid techno','ambient techno','melodic techno','peak-time','hypnotic','industrial','minimal','deep tech','psychedelic industrial techno','acid']],
['Bass',['bass','bass music','dubstep','riddim','tearout','hybrid trap','heavy bass']],
['Drum & Bass',['dnb','drum and bass','jungle','breaks']],
['Trance',['trance','tech trance','progressive']],
['Hard',['hardcore','hardstyle','hard']],
['UKG / Garage',['ukg','uk garage','garage','speed garage','uk bass','bassline','club','bounce','ghetto-tech']],
['Experimental',['experimental','leftfield','electronica','electro','future bass','ambient']]];
function splitv(s){return (s||'').split('/').map(t=>t.trim()).filter(Boolean);}
function bucketOf(g){g=g.toLowerCase();for(const[b,l]of BUCKETS){if(l.includes(g))return b;}return 'Other';}
function artistBuckets(){const items=DATA.filter(x=>x.kinds.includes('artist'));const present=new Set();items.forEach(x=>splitv(x.genre).forEach(g=>present.add(bucketOf(g))));return BUCKETS.map(b=>b[0]).concat(['Other']).filter(b=>present.has(b));}
function typeValues(kind){const items=DATA.filter(x=>matchesKind(x,kind));return [...new Set(items.flatMap(x=>splitv(x.category||x.type)))].sort();}
/* ── DEEP LINK BY KIND (Founder 2026-09-08) ────────────────────────────────────────
   CONNECT held `kind` as internal state only, so there was no URL that meant "the brands
   view" - which is why an "All Brands" link had nowhere legitimate to point and ended up
   at /brand/, a directory with no index. ?kind= gives each segment an addressable URL.
   ARTISTS REMAINS THE DEFAULT: an absent or unrecognised value falls through to 'artist',
   so the approved landing state is unchanged for every visitor who arrives without one. */
let mapsOn=false;   /* Maps is the 4th option of the tab bar (Joe 12-30); the list tab (kind) is kept underneath so choosing another tab comes straight back to it */
let kind='artist',q='',sub=null; // sub={facet:'genre'|'type',val}
try{
  var _k=new URLSearchParams(location.search).get('kind');
  if(_k && ['artist','brand','venue'].indexOf(_k)!==-1) kind=_k;
}catch(e){}
function initials(n){return (n||'?').split(/\s+/).slice(0,2).map(w=>w[0]).join('').toUpperCase();}
function desc(x){return x.genre||x.category||x.type||'';}
function escHtml(s){return String(s==null?'':s).replace(/[&<>"']/g,function(c){return {'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[c];});}
function kilSafeUrl(url){return (window.KilSafeHtml&&KilSafeHtml.kilSafeUrl(url))||'';}
function card(x){
  const d=desc(x);const ig=x.ig?('@'+x.ig):'';
  /* No dead links (Atlas 2026-07-16): internal profile if it exists, else the org's Instagram (new tab), else a non-clickable card. Never href="#". */
  const igurl=x.ig?('https://instagram.com/'+String(x.ig).replace(/^@/,'').trim()):'';
  /* blog already starts with "/"; only add a leading slash if it's missing. A double slash ("//path") is a protocol-relative URL and sends every card to a dead domain. */
  const hrefRaw=x.blog?(String(x.blog).charAt(0)==='/'?x.blog:'/'+x.blog):(igurl||'');
  const href=(window.KilSafeHtml&&KilSafeHtml.safeNavUrl(hrefRaw))||'';
  const ext=!x.blog && !!igurl && !!href;
  const imgUrl=kilSafeUrl(x.img);
  const img=imgUrl?('<img loading="lazy" referrerpolicy="no-referrer" src="'+escHtml(imgUrl)+'" alt="" data-fb="hide"/>'):'';
  const fb='<div class="fallback" style="background:linear-gradient(135deg,'+escHtml(x.color||'#6d28d9')+',#111)">'+escHtml(initials(x.name))+'</div>';
  const chips=(x.kinds||[]).map(k=>'<span class="kind '+escHtml(k)+'">'+(KL[k]||escHtml(k))+'</span>').join('');
  const inner='<div class="imgw"><div class="kinds">'+chips+'</div>'+img+fb+'</div>'
    +'<div class="body"><div class="nm">'+escHtml(x.name||'')+'</div><div class="desc">'+escHtml(d)+'</div>'
    +(x.city?'<div class="loc">◍ '+escHtml(x.city)+(x.county?' · '+escHtml(String(x.county).replace(' County',' Co.')):'')+'</div>':'')
    +(ig?'<div class="ig">'+escHtml(ig)+(ext?' ↗':'')+'</div>':'')+'</div>';
  if(href) return '<a class="card" href="'+escHtml(href)+'"'+(ext?' target="_blank" rel="noopener noreferrer"':'')+'>'+inner+'</a>';
  return '<div class="card nolink" style="cursor:default">'+inner+'</div>';
}
function renderSubs(){
  const box=document.getElementById('subs');
  if(!kind){box.classList.remove('show');box.innerHTML='';return;}
  /* ARTISTS HAS NO GENRE ROW (Founder 2026-09-05). Removed at the source as well as in CSS so
     the row is never built, never measured, and can never wrap into a third control row. */
  if(kind==='artist'){ box.classList.remove('show'); box.innerHTML=''; return; }
  const parts=[];
  if(kind==='artist'){
    const gb=artistBuckets();
    if(gb.length>1){parts.push('<span class="sf-label">Genre</span>');gb.forEach(v=>parts.push('<button class="chip'+(sub&&sub.facet==='genre'&&sub.val===v?' on':'')+'" data-f="genre" data-v="'+v+'">'+v+'</button>'));}
  } else {
    const tv=typeValues(kind);
    if(tv.length>1){parts.push('<span class="sf-label">Type</span>');tv.forEach(v=>parts.push('<button class="chip'+(sub&&sub.facet==='type'&&sub.val===v?' on':'')+'" data-f="type" data-v="'+v.replace(/"/g,'')+'">'+v+'</button>'));}
  }
  box.innerHTML=parts.join('');box.classList.toggle('show',parts.length>0);
}
function matchSub(x){
  if(!sub)return true;
  if(sub.facet==='genre'){return splitv(x.genre).some(g=>bucketOf(g)===sub.val);}
  return ((x.type||'')+' '+(x.category||'')).toLowerCase().includes(sub.val.toLowerCase());
}
function pinnedCard(){
  /* LOCKED FIRST CARD (Founder 2026-11-23): the first slot of the default Artists grid is
     always the Get Featured card — a 2:3 image linking to the standalone form page. */
  return '<a class="card" href="/connect/get-featured/" aria-label="Get Featured — free artist article">'
    +'<div class="imgw"><div class="kinds"><span class="kind artist">Artist</span></div>'
    +'<img loading="lazy" referrerpolicy="no-referrer" src="/assets/images/get-featured-card.jpg" alt="Get Featured — your free artist article" data-fb="hide"/>'
    +'<div class="fallback" style="background:linear-gradient(135deg,#6d28d9,#111)">GF</div></div>'
    +'<div class="body"><div class="nm">Get Featured</div><div class="desc">Free artist article</div>'
    +'<div class="loc">\u25CD KEEPITIL Connect</div></div></a>';
}
/* TABS (Joe 12-22: the four categories always show; this was 'hide a tab while it has no entries', owner order 2026-12-13, kept only for Services): an empty tab would only ever show
   "No matches". The tab the URL or the visitor asked for is kept while it has entries; if it has
   none, the first tab that does is shown instead, and the requested one comes back as soon as its
   rows arrive (the venue/brand/event rows load after first paint). */
let _want=kind,_picked=false;
function syncTabs(){
  var seg=document.getElementById('seg'); if(!seg) return;
  var btns=[...seg.children];
  /* Artists is the landing tab and always carries the pinned Get Featured card, so it is never empty. */
  var has=k=>true;   /* Joe 12-22 (replaces the 12-13 hide-when-empty order): Artists, Brands, Venues, Events always show; an empty one gets an empty state. Services still appears only once it has a listing. */
  btns.forEach(b=>{b.style.display=has(b.dataset.k)?'':'none';});
  var open=btns.filter(b=>has(b.dataset.k)&&b.dataset.k!=='maps').map(b=>b.dataset.k);
  if(open.length&&!_picked) kind=open.includes(_want)?_want:open[0];
  else if(open.length&&!open.includes(kind)) kind=open[0];
  btns.forEach(b=>b.classList.toggle('on',mapsOn?b.dataset.k==='maps':b.dataset.k===kind));
}
/* search folds case AND accents on both sides: "oscarin", "OSCARÍN" and "oscar" all find OSCARÍN */
function fold(s){return String(s==null?'':s).toLowerCase().normalize('NFD').replace(/[\u0300-\u036f]/g,'');}
function skels(){var s='<div class="skel" aria-hidden="true"><div class="skel-img"></div><div class="skel-line"></div></div>',o='';for(var i=0;i<6;i++)o+=s;return o;}
function render(){
  syncTabs();
  /* Published so CSS can scope per-filter rules without a second switch. */
  try{ document.body.dataset.kind = kind; }catch(e){}
  const ql=fold(q.trim());
  const list=DATA.filter(x=>{
    if(!matchesKind(x,kind))return false;
    if(!matchSub(x))return false;
    if(ql){const h=fold((x.name||'')+' '+(x.city||'')+' '+desc(x));if(!h.includes(ql))return false;}
    return true;
  });
  /* ARTISTS LEAD (Founder 2026-08-26: "by default all artist profile at the top of the connect
     page"). Applies to the default All view; once a specific category is selected the list is
     already single-kind and this is a no-op. Stable sort — within artists, and within everything
     else, the existing order (articles newest-first, then venues) is preserved. */
  /* The artists-lead sort applied to the ALL view, which no longer exists: every view is now
     single-category, so there is nothing left to lead with. */
  const g=document.getElementById('grid');
  /* A tab with no entries is hidden (syncTabs), so "No matches" only ever answers a search or a
     sub-filter, never an empty section. */
  var emptyHtml = '<div class="empty"><div class="big">No matches</div><div>Try another search or filter.</div></div>';
  var NOUN={brand:'brands',venue:'venues',event:'events',artist:'artists',services:'services'};
  if(!ql&&!sub&&!list.length) emptyHtml='<div class="empty"><div class="big">No '+(NOUN[kind]||'profiles')+' yet</div><div>New '+(NOUN[kind]||'profiles')+' show up here as soon as they are published.</div></div>';
  var failed=!list.length&&srcState(kind)==='failed'&&(_settled||srcState(kind)==='failed');
  if(failed) emptyHtml='<div class="empty"><div class="big">Couldn\u2019t load '+(NOUN[kind]||'profiles')+'</div><div>Check your connection and try again.</div><button type="button" class="retry" id="connectRetry">Try again</button></div>';
  var qi=document.getElementById('q'); if(qi) qi.placeholder=(kind==='brand'||kind==='venue')?'Search by name or city\u2026':'Search by name, city, or genre\u2026';
  paintStats();
  var pinned=(kind==='artist'&&!ql&&!sub)?pinnedCard():'';
  /* FIRST PAINT: until every roster fetch has settled, an empty result means "not loaded yet", never "no matches": show skeleton cards (after the pinned card), not a blank grid or the empty message. */
  var loading=(!_settled||srcState(kind)==='loading')&&!list.length&&!failed;
  g.innerHTML=list.length?(pinned+list.map(card).join('')):(loading?(pinned+skels()):(pinned||emptyHtml));
  g.setAttribute('aria-busy',loading?'true':'false');
  var rb=document.getElementById('connectRetry'); if(rb) rb.onclick=function(){ rb.disabled=true; rb.textContent='Retrying\u2026'; if(window.__kilConnectRetry) window.__kilConnectRetry(); };
  document.getElementById('count').textContent=mapsOn?'':list.length+' of '+fmtN(kind,DATA.filter(x=>matchesKind(x,kind)).length);   /* the tab's own total, not every kind (an Artists view read "13 of 17" because 4 events sit in DATA) */
  if(mapsOn&&window.KilConnectMap) KilConnectMap.update(mapEntries,q);
}
/* Mark the deep-linked segment active on load, or the URL and the UI disagree. */
try{
  var _seg=document.getElementById('seg');
  if(_seg) [..._seg.children].forEach(c=>c.classList.toggle('on', c.dataset.k===kind));
  document.body.dataset.kind=kind;
}catch(e){}
/* MAPS (Joe 12-30): a toggle beside the Artists / Brands / Venues tabs, not a fourth category. On, the grid gives way to a map of the artists, venues and upcoming events that match the search. */
function mapEntries(){
  var ql=fold(q.trim());
  return DATA.filter(x=>(matchesKind(x,'artist')||matchesKind(x,'venue'))&&(!ql||fold((x.name||'')+' '+(x.city||'')+' '+desc(x)).includes(ql))).map(x=>({name:x.name||'',kind:matchesKind(x,'venue')?'venue':'artist',city:x.city||'',img:x.img||'',href:x.blog||''}));
}
function setMaps(on){
  mapsOn=!!on&&!!window.KilConnectMap;
  document.body.classList.toggle('maps-on',mapsOn);
  var sg=document.getElementById('seg'); if(sg) [...sg.children].forEach(c=>c.classList.toggle('on',mapsOn?c.dataset.k==='maps':c.dataset.k===kind));
  try{ var u=new URL(location.href); if(mapsOn) u.searchParams.set('view','maps'); else u.searchParams.delete('view'); history.replaceState(null,'',u.pathname+u.search+u.hash); }catch(e){}
  if(mapsOn) KilConnectMap.open(mapEntries,q); else if(window.KilConnectMap) KilConnectMap.close();
}
document.getElementById('seg').addEventListener('click',e=>{const b=e.target.closest('button');if(!b)return;if(b.dataset.k==='maps'){if(!mapsOn)setMaps(true);return;}if(mapsOn)setMaps(false);kind=b.dataset.k;_want=kind;_picked=true;sub=null;[...e.currentTarget.children].forEach(c=>c.classList.toggle('on',c===b));renderSubs();render();});
/* Paint the initial selection from defaultKind() rather than hard-coding class="on" in the
   markup, so the two cannot drift apart. */
[...document.getElementById('seg').children].forEach(c=>c.classList.toggle('on',c.dataset.k===kind));
document.getElementById('subs').addEventListener('click',e=>{const c=e.target.closest('.chip');if(!c)return;const f=c.dataset.f,v=c.dataset.v;sub=(sub&&sub.facet===f&&sub.val===v)?null:{facet:f,val:v};renderSubs();render();});
document.getElementById('q').addEventListener('input',e=>{
  q=e.target.value;
  render();
});
renderSubs();render();
try{ if(new URLSearchParams(location.search).get('view')==='maps'){ setMaps(true); var ms=document.getElementById('mapSec'); if(mapsOn&&ms&&ms.scrollIntoView) ms.scrollIntoView({block:'start'}); } }catch(e){}
/* ---- LIVE DIRECTORY: pull from Google Sheet master (1UU2). OPT-IN, OFF BY DEFAULT.
   Why off: the sheet is not publicly shared (anonymous HTTP 401), so every page view made a failing
   cross-origin request (CORS block + ERR_FAILED in the console) and silently kept the built-in roster anyway.
   The sheet data also still needs cleaning (duplicate/mistyped rows, dead profile links), so it must not go live by accident.
   Decision (Joe/KODE): do not re-share the sheet; stop fetching by default, keep the code.
   To turn it on deliberately: open /connect/?sheet=1 (the sheet must be shared and its data cleaned first).
   Default = zero requests to docs.google.com. Falls back to built-in roster if sheet unreachable. ---- */
(function(){
  var SHEET='1UU2rPPwsIRCFnZBgk6Uzb9IRcckcBmvYVORNVMFtIoo';
  var TQ='https://docs.google.com/spreadsheets/d/'+SHEET+'/gviz/tq?sheet=Untitled&headers=1&tqx=out:json';
  function cell(c,i){return (c&&c[i]&&c[i].v!=null)?String(c[i].v):'';}
  if(/[?&]sheet=1(?:&|$)/.test(location.search)) fetch(TQ).then(function(r){return r.text();}).then(function(t){
    var m=t.match(/setResponse\(([\s\S]*?)\);?\s*$/); if(!m) throw 0;
    var j=JSON.parse(m[1]); var rows=(j.table&&j.table.rows)||[]; var live=[];
    rows.forEach(function(row){
      var c=row.c||[]; var kind=cell(c,1).toLowerCase().trim(); var name=cell(c,2).trim();
      var lv=cell(c,9).toLowerCase().trim();
      if(!name||!kind) return;
      if(lv && lv!=='yes' && lv!=='true' && lv!=='1') return;              // live=no hides it
      live.push({_order:parseFloat(cell(c,0))||9999, name:name, city:cell(c,3), county:cell(c,4),
        genre:cell(c,5), ig:cell(c,6), img:cell(c,7), blog:cell(c,8),
        type:(kind==='artist'?'DJ':''), kinds:[kind]});
    });
    if(!live.length) throw 0;
    live.sort(function(a,b){return a._order-b._order;});
    DATA=live;
    paintStats();
    renderSubs();render();
  }).catch(function(){/* sheet not shared/unreachable -> keep built-in roster */});
})();
/* ---- LIVE DB PROFILES: auto-created venues + claimed profiles from Supabase profile_meta, merged into the Scene grid + counts. This is what makes a venue created via an event show up on the Scene. ---- */
(function(){
  var U='https://ovmqtzjfpzrbzrlkxwgw.supabase.co';
  var K='eyJhbGciOiJIUzI1NiIsInR5cCI6IkpXVCJ9.eyJpc3MiOiJzdXBhYmFzZSIsInJlZiI6Im92bXF0empmcHpyYnpybGt4d2d3Iiwicm9sZSI6ImFub24iLCJpYXQiOjE3ODEyMDM5OTEsImV4cCI6MjA5Njc3OTk5MX0.rqFG5illhiePFOnqkKaA7nVSv_LWtJ95HHW1NVIo6CQ';
  /* One anon key for the page. */
  window.__KIL_ANON = K;
  /* Artist articles live at /article/artist/<slug>/ (a directory); without the slash every card costs a 301 hop. */
  function artistHref(a){ var h = a.url || ('/article/artist/'+a.artist_slug); return /^\/article\/artist\/[^\/?#]+$/.test(h) ? h+'/' : h; }
  function _dedupe(){ var h={}; DATA.forEach(function(x){ h[String(x.blog||'').toLowerCase()]=1; h[String(x.name||'').toLowerCase()]=1; }); return h; }
  var _pending=3; function _done(){ if(--_pending<=0){ _settled=true; _refresh(); } }
  function _refresh(){ paintStats(); renderSubs();render(); }
  /* If the fetches hang (offline / blocked), stop showing skeletons after 10 s and fall back to the honest state. */
  setTimeout(function(){ Object.keys(SRC).forEach(function(n){ if(SRC[n]==='loading') SRC[n]='failed'; }); if(!_settled) _settled=true; _refresh(); },10000);   /* a source still silent at 10 s counts as failed (a late answer still lands and clears it) */
  var HDR={headers:{apikey:K,Authorization:'Bearer '+K}};
  function load(name,url,onRows){
    SRC[name]='loading';
    var _t=setTimeout(function(){ if(SRC[name]==='loading'){ SRC[name]='failed'; _refresh(); } },10000);   /* every load, first or retried, gets its own 10 s (Duet nit on #709) */
    return fetch(url,HDR).then(function(r){ if(r.ok===false) throw new Error('http '+r.status); return r.json(); })
      .then(function(rows){ if(!Array.isArray(rows)) throw new Error('shape'); onRows(rows); SRC[name]='ok'; })
      .catch(function(){ SRC[name]='failed'; })
      .then(function(){ clearTimeout(_t); _done(); _refresh(); });
  }
  var LOADERS={};
  window.__kilConnectRetry=function(){ Object.keys(LOADERS).forEach(function(n){ if(SRC[n]==='failed') LOADERS[n](); }); _refresh(); };
  // claimed artist/brand/organizer profiles from profile_meta
  /* Instant-publish listings (Joseph 2026-12-14): a business that publishes its own profile shows here. Brand/organizer by account type as before; VENUE and SERVICES by account type OR the entity_category the Edit Profile form now saves. Published only. */
  LOADERS.profile=function(){ load('profile',U+'/rest/v1/profile_meta?select=slug,display_name,account_type,entity_category,location,cover_url,avatar_url&or=(account_type.in.(brand,organizer,venue,services,editorial_brand,editorial_organizer,editorial_venue),entity_category.in.(brand,organizer,venue,services))&status=eq.published',function(rows){
      if(!rows.length) return;
      var have=_dedupe();
      rows.forEach(function(p){
        var blog='/profile?slug='+p.slug;
        if(have[blog.toLowerCase()]||have[String(p.display_name||'').toLowerCase()]) return;
        var kind=window.KilProfileKind.kind(p.account_type,p.entity_category); if(['brand','organizer','venue'].indexOf(kind)<0) kind='';   /* one canonical kind: the admin's entity_category wins, account_type is the fallback; Services listings are not a Connect category */
        if(!kind) return;
        DATA.push({name:p.display_name||p.slug, city:p.location||'', county:'', genre:'', ig:'', img:p.cover_url||p.avatar_url||'', blog:blog, type:(p.account_type==='artist'?'DJ':''), kinds:[kind], keepitil:true});
      });
    }); }; LOADERS.profile();
  /* ARTIST CARDS = ARTIST ARTICLES. One fetch, no join: a featured artist may have no
     profile_meta row at all (RAB3L does not), and joining would have silently dropped them.
     The card opens /article/artist/<slug>, never a public profile. */
  LOADERS.articles=function(){ load('articles',U+'/rest/v1/blog_articles?select=artist_slug,artist_name,artist_avatar,artist_city,artist_genre,image_url,url,title&artist_slug=not.is.null&status=eq.published&published=is.true&order=published_at.desc',function(rows){
      if(!rows.length) return;
      var have=_dedupe();
      rows.forEach(function(a){
        var href = artistHref(a);
        if(have[href.toLowerCase()]) return;
        DATA.push({
          name: a.artist_name || a.title,
          city: a.artist_city || '', county:'',
          genre: a.artist_genre || '',
          ig:'',
          img: a.artist_avatar || a.image_url || '',
          blog: href,
          type:'DJ', kinds:['artist'], keepitil:true
        });
      });
    }); }; LOADERS.articles();

  /* No events loader: Connect lists Artists, Brands and Venues only (Joe 12-22 17:40: "exactly 3 categories"). Member events stay on Discover. */

  // venues (incl. auto-created from events) from the venues table -> venue.html
  LOADERS.venues=function(){ load('venues',U+'/rest/v1/venues?select=slug,name,city,cover_url,logo_url&status=eq.published',function(rows){
      if(!rows.length) return;
      var have=_dedupe();
      rows.forEach(function(p){
        var blog='/venue?v='+p.slug;
        if(have[blog.toLowerCase()]||have[String(p.name||'').toLowerCase()]) return;
        DATA.push({name:p.name||p.slug, city:p.city||'', county:'', genre:'', ig:'', img:p.cover_url||p.logo_url||'', blog:blog, type:'Venue', kinds:['venue'], keepitil:true});
      });
    }); }; LOADERS.venues();

  /* No list_brands RPC call: that function does not exist on prod (404 on every Connect load, a wasted request and a console error). Published brand profiles already come from profile_meta above; Brands stays hidden while empty. Re-add a fetch here only together with the function and bump _pending. */
})();
