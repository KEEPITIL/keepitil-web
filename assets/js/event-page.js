/* KEEPITIL event page: moved verbatim out of event.html (and the 1,000 generated event pages) so the page needs no inline <script> (CSP). Two lines differ from the old inline block: canonFor() and the slug source now adapt at runtime instead of being rewritten by scripts/build-event-pages.mjs. */
(function(){   /* the prerendered pages carry their slug as DATA (a non-executable JSON block), not as code */
  try{ var d=document.getElementById('kil-prerender-slug'); if(d&&typeof window.__kilPrerenderSlug==='undefined'){ var v=JSON.parse(d.textContent); if(typeof v==='string') window.__kilPrerenderSlug=v; } }catch(e){}
})();
(function(){
  var URL='https://ovmqtzjfpzrbzrlkxwgw.supabase.co';
  var KEY='eyJhbGciOiJIUzI1NiIsInR5cCI6IkpXVCJ9.eyJpc3MiOiJzdXBhYmFzZSIsInJlZiI6Im92bXF0empmcHpyYnpybGt4d2d3Iiwicm9sZSI6ImFub24iLCJpYXQiOjE3ODEyMDM5OTEsImV4cCI6MjA5Njc3OTk5MX0.rqFG5illhiePFOnqkKaA7nVSv_LWtJ95HHW1NVIo6CQ';
  var p=new URLSearchParams(location.search);
  function g(k){return p.get(k)||'';}
  function $(id){return document.getElementById(id);}
  /* TICKET SERVICE FEE (buyer-paid, Joe): 5% + $0.50 per ORDER on the paid ticket subtotal, shown before payment. Mirrors create-checkout v60 (fee.mjs): cents, Math.round on a positive sum. */
  function kilServiceFee(sub){ sub=Math.trunc(Number(sub)); if(!(sub>0)) return 0; return Math.round(sub*500/10000)+50; }
  /* Order-summary fee line (Grok 2026-11-29): an empty or free order shows NO fee line; if the fee cannot be computed, show nothing rather than a made-up fee. Returns '' or 'Service fee $X.XX · Total $Y.YY'. */
  function kilFeeSummary(sub){ try{ sub=Math.trunc(Number(sub)); if(!(sub>0)) return ''; var f=kilServiceFee(sub); if(!(f>=50)||!Number.isFinite(f)) return ''; var m=function(c){ return '$'+(c/100).toFixed(2); }; return 'Service fee '+m(f)+' · Total '+m(sub+f); }catch(e){ return ''; } }
  /* kil-event-facts.js is loaded from here, not from a <script> tag in event.html: the 1,995 generated pages carry the template's script tags verbatim (tests/event-inline-scripts.test.cjs), so a new tag would mean regenerating all of them. Same-origin, so CSP allows it; paint() runs again when it arrives. */
  /* ALL-IN PRICE (KEEPITIL 2.0): a paid tier shows what one ticket really costs, service fee included; the footer shows the order total (the fee is once per order, so more tickets cost a little less each). Kill switch: window.KIL_FLAGS.allInPrice=false. */
  var ALL_IN=!(window.KIL_FLAGS&&window.KIL_FLAGS.allInPrice===false);
  function kilAllIn(c){ c=Math.trunc(Number(c)); if(!(c>0)) return 0; return ALL_IN?c+kilServiceFee(c):c; }
  if(!window.KilEventFacts){ try{ var _fs=document.createElement('script'); _fs.src='/assets/js/kil-event-facts.js?v=h681aa9be'; _fs.async=true; _fs.onload=function(){ try{ paint(); }catch(_fe){} }; document.head.appendChild(_fs); }catch(_fx){} }
  function KF(){ return window.KilEventFacts||null; }   /* kil-event-facts.js: time / address / lineup / price helpers (nothing invented; empty = section hidden) */
  function esc(s){return String(s==null?'':s).replace(/&/g,'&amp;').replace(/</g,'&lt;').replace(/>/g,'&gt;').replace(/"/g,'&quot;');}
  var MON=['Jan','Feb','Mar','Apr','May','Jun','Jul','Aug','Sep','Oct','Nov','Dec'];
  var DOW=['Sun','Mon','Tue','Wed','Thu','Fri','Sat'];
  function fmt(d){ if(!d) return ''; var a=d.split('-'); if(a.length<3) return d; var dt=new Date(Date.UTC(+a[0],+a[1]-1,+a[2])); return DOW[dt.getUTCDay()]+', '+MON[+a[1]-1]+' '+(+a[2])+', '+a[0]; }
  /* P0d: venue-local calendar date, SELF-CONTAINED — the deferred shell's KIL may not exist yet
     when the RPC resolves (that race produced UTC "Sun Sep 13" titles for Sat Sep 12 events). */
  function localDate(iso,tz){ try{ if(!iso)return ''; var d=new Date(iso); if(isNaN(d))return String(iso).slice(0,10); return new Intl.DateTimeFormat('en-CA',{timeZone:tz||'America/Los_Angeles',year:'numeric',month:'2-digit',day:'2-digit'}).format(d); }catch(e){ return String(iso).slice(0,10); } }
  function fmtDT(ms,tz){ if(!ms) return ''; var d=new Date(ms); try{ var p={}; new Intl.DateTimeFormat('en-US',{timeZone:tz||'America/Los_Angeles',month:'short',day:'numeric',hour:'numeric',minute:'2-digit',hour12:true,timeZoneName:'short'}).formatToParts(d).forEach(function(x){p[x.type]=x.value;}); return p.month+' '+p.day+', '+p.hour+(p.minute!=='00'?(':'+p.minute):'')+' '+String(p.dayPeriod||'').toUpperCase()+(p.timeZoneName?(' '+p.timeZoneName):''); }catch(_e){ var h=d.getHours(), m=d.getMinutes(), ap=h>=12?'PM':'AM'; h=h%12||12; return MON[d.getMonth()]+' '+d.getDate()+', '+h+(m?(':'+String(m).padStart(2,'0')):'')+' '+ap; } }   /* fixture walk defect 6: tier times in the EVENT's zone, zone named (was device zone, unlabeled) */
  function timeAgo(iso){ if(!iso) return ''; var d=new Date(iso); if(isNaN(d)) return ''; var s=Math.floor((Date.now()-d.getTime())/1000); if(s<60)return 'just now'; var m=Math.floor(s/60); if(m<60)return m+'m ago'; var h=Math.floor(m/60); if(h<24)return h+'h ago'; var dd=Math.floor(h/24); if(dd<7)return dd+'d ago'; return MON[d.getMonth()]+' '+d.getDate(); }
  var ev={
    slug:g('e')||window.__kilPrerenderSlug||'', title:g('t')||'KEEPITIL Event', venue:g('v'), city:g('c'),
    date:g('d'), genre:g('g'), img:g('img'),
    /* TICKET DATA NEVER COMES FROM THE URL (Echo 2026-12-25): a link such as ?tix=https://evil.example/&vip=1 must not become a ticket button, a VIP button or a JSON-LD Offer.
       ticket and vip start empty and are set only from the event's own database record (the get_event_view answer below). tests/event-ticket-trust.test.cjs pins this. */
    ticket:'', price:'', vip:false
  };
  var buyerEmail='';  /* logged-in buyer's account email — pre-fills checkout so the ticket links to their account */

  /* ── ABOUT · SHARE · VENUE · MORE LIKE THIS (Founder 2026-08-18) ─────────────────────
     Everything here is built from fields we actually hold. Nothing is invented: if a fact is
     missing it is omitted rather than guessed, and the summary never claims a lineup, a price
     or an age policy we were not given. Where an organizer HAS written a description, that wins
     and the generated summary is not shown at all. */
  /* OUTBOUND LINK TO THE LISTING'S SOURCE (Grok 2026-11-24; relabelled Echo 2026-12-25: a source is not an "official" seller). The page names where the listing came from and gives a link, so a visitor has somewhere to go.
     A plain outbound link to the listing's own address (rows.source_url): http(s) only, never a javascript: or data: address, no checkout, no payment, nothing sent to us.
     Skipped when the page already has that same address as its Buy Tickets button. tests/event-seller-link.test.cjs runs this function. */
  /* ENDED EVENTS (live sweep D13, 2026-12-03): a past event offered "Buy Tickets" and the seller link with no sign it was over.
     Same rule as kil-calendar.js upcoming(): over at ends_at, or 2 h after the start when there is no usable end. Unknown start = not ended.
     tests/event-ended.test.cjs runs this function. */
  function evEnded(startsAt, endsAt, now){
    var s = new Date(startsAt); if(!startsAt || isNaN(s)) return false;
    var e = endsAt ? new Date(endsAt) : null; if(!e || isNaN(e) || e <= s) e = new Date(s.getTime() + 2*3600*1000);
    return e <= (now || new Date());
  }
  /* ONE RULE (2026-12-25): a cancelled or an ended event offers no purchase link and no Offer anywhere: hero, About link, tiers' hero Buy, JSON-LD (tier Offers and the source-link Offer). tests/event-ticket-trust.test.cjs pins it. */
  function purchaseClosed(startsAt, endsAt, status){ return ev.cancelled===true || status==='cancelled' || evEnded(startsAt, endsAt); }
  function sellerLinkHtml(sourceUrl, ticketUrl){
    try{
      var u = new window.URL(sourceUrl); if(u.protocol !== 'https:' && u.protocol !== 'http:') return '';
      if(ticketUrl && String(ticketUrl) === u.href) return '';
      return '<a class="seller" href="'+esc(u.href)+'" target="_blank" rel="noopener noreferrer nofollow">Tickets / info on '+esc(u.hostname.replace(/^www\./,''))+' &#8599;</a>';
    }catch(e){ return ''; }
  }
  /* WHERE A LISTING CAME FROM, NOT WHO ENDORSES IT (Echo 2026-12-25). source_url is the address the listing was imported from, a distributor such as SeatGeek included: that makes it a source, not an
     "official seller". The label names the source (the importer's own tag when we know it, else the address's host) and never says "official". */
  var SOURCE_NAMES={seatgeek:'SeatGeek',ticketmaster:'Ticketmaster',eventbrite:'Eventbrite',dice:'DICE',ra:'Resident Advisor',posh:'Posh',axs:'AXS',tixr:'Tixr'};
  function sourceName(source, host){ var k=String(source||'').toLowerCase().replace(/[^a-z0-9]/g,''); return SOURCE_NAMES[k] || host; }
  /* OUR OWN EVENTS' HERO BUY (2026-12-25, KODE). An own (non-external) event that really has an open ticket tier gets ONE Buy button in the hero card. It points at this page's own tickets card (#sec-tickets), where the
     checkout runs through create-checkout: a fixed in-page address, so nothing in the URL can steer it. ev.ownBuy is set only after the event's own tiers have been read from the database. */
  function ownBuyHtml(){
    if(!ev.ownBuy || ev.is_external===true || ev.cancelled || evEnded(ev.startsAt, ev.endsAt)) return '';
    var lbl='Buy tickets'; try{ if(ev.row && KF() && KF().priceLabel(ev.row)==='FREE') lbl='RSVP free'; }catch(_l){}
    return '<a class="cta cta-tix" id="ev-ownbuy" data-kt="ticket_click" data-event-slug="'+esc(ev.slug)+'" href="#sec-tickets">🎟 '+lbl+'</a>';
  }
  function evLanding(sb, row){
    var esc2 = esc, host='';
    /* window.URL: this page declares its own `const URL` (the Supabase address), which hides the browser's URL constructor, so a bare `new URL` threw here and the About block never showed its source line */
    try{ host = row.source_url ? new window.URL(row.source_url).hostname.replace(/^www\./,'') : ''; }catch(e){}

    /* ---- ABOUT ---- */
    var about=$('ev-about'), sec=$('sec-about');
    if(about && sec){
      var facts='';
      function fact(k,v){ if(v) facts += '<div class="fact"><b>'+k+'</b><span>'+esc2(v)+'</span></div>'; }
      var when = ev.date ? fmt(ev.date) : '';
      var _tm=''; try{ _tm=KF()?KF().timeLabel(row.starts_at,row.tz,row.source_url,!!(row.features&&row.features.time_tbd)):''; }catch(_te){}
      fact('When', when+(_tm&&when?(' · '+_tm):''));
      var _ad=''; try{ _ad=KF()?KF().addressLine(row):''; }catch(_ae){}
      fact('Where', _ad ? [row.venue,_ad].filter(Boolean).join(' · ') : [row.venue,row.city,row.state].filter(Boolean).join(', '));
      fact('Genre', row.genres||'');
      var body='';
      if(row.description && String(row.description).trim()){
        body = '<p>'+esc2(row.description)+'</p>';           /* a real organizer description wins */
      } else {
        /* Factual summary — a restatement of the row, not marketing copy. */
        var bits=[];
        bits.push(esc2(row.title));
        if(row.venue) bits.push('plays '+esc2(row.venue));
        if(row.city)  bits.push('in '+esc2(row.city));
        if(when)      bits.push('on '+esc2(when));
        body = '<p>'+bits.join(' ')+'.</p>';
      }
      var src = host ? '<div class="src">Tickets via <b>'+esc2(sourceName(row.source, host))+'</b>. KEEPITIL does not sell or resell these tickets.</div>'+(purchaseClosed(row.starts_at, row.ends_at, row.status) ? '' : sellerLinkHtml(row.source_url, ev.ticket)) : '';
      var sg = /(^|\.)seatgeek\.com$/i.test(host) || /^seatgeek$/i.test(String(row.source||''));
      if(sg){   /* SeatGeek-sourced page: no search indexing. The SeatGeek logo/attribution was removed 2026-12-18 (their affiliate application was declined Sep 22; owner decision pending on the data itself). */
        var rb = document.querySelector('meta[name="robots"]'); if(rb) rb.setAttribute('content','noindex,follow');
      }
      about.innerHTML = body + facts + src;
      sec.style.display='';
    }

    /* ---- SHARE ---- */
    var sh=$('ev-share');
    if(sh){
      var url = canonFor(ev.slug);   /* the clean public address, never location.href: a shared link must not carry along whatever query string the page was opened with (?tix=, ?paid=) */
      var txt = encodeURIComponent(ev.title + (ev.date?(' — '+fmt(ev.date)):''));
      var u   = encodeURIComponent(url);
      sh.innerHTML =
          '<button type="button" id="ev-copy">🔗 Copy link</button>'
        + '<a href="https://x.com/intent/tweet?text='+txt+'&url='+u+'" target="_blank" rel="noopener noreferrer">Post on X</a>'
        + '<a href="https://www.facebook.com/sharer/sharer.php?u='+u+'" target="_blank" rel="noopener noreferrer">Facebook</a>'
        + '<a href="https://wa.me/?text='+txt+'%20'+u+'" target="_blank" rel="noopener noreferrer">WhatsApp</a>';
      /* ADD TO CALENDAR: .ics built here + a Google Calendar link, from the event's own time and venue (assets/js/kil-calendar.js). Ended events get neither. */
      try{ if(window.KilCalendar && window.KilCalendar.upcoming(row)){
        var gUrl=window.KilCalendar.googleUrl(row,url);
        sh.insertAdjacentHTML('afterbegin','<button type="button" id="ev-ics">📅 Add to calendar</button><a id="ev-gcal" href="'+esc(gUrl)+'" target="_blank" rel="noopener noreferrer">Google Calendar</a>');
        $('ev-ics').onclick=function(){
          var blob=new Blob([window.KilCalendar.ics(row,url)],{type:'text/calendar;charset=utf-8'});
          var a=document.createElement('a'); a.href=window.URL.createObjectURL(blob); a.download=(String(row.slug||'event').replace(/[^a-z0-9._-]/gi,'')||'event')+'.ics';
          document.body.appendChild(a); a.click(); a.remove(); setTimeout(function(){ window.URL.revokeObjectURL(a.href); },4000);
        };
      } }catch(_c){}
      var cb=$('ev-copy');
      if(cb) cb.onclick=function(){
        var done=function(){ cb.textContent='✓ Copied'; setTimeout(function(){ cb.textContent='🔗 Copy link'; },1800); };
        try{ navigator.clipboard.writeText(url).then(done, done); }catch(e){ done(); }
      };
      /* NATIVE SHARE: where the browser has a share sheet (most phones) a first button opens it; everywhere else the row is unchanged. A cancelled sheet is not an error. */
      try{ if(typeof navigator.share==='function'){
        sh.insertAdjacentHTML('afterbegin','<button type="button" id="ev-share-native">↗ Share</button>');
        $('ev-share-native').onclick=function(){
          navigator.share({title:ev.title, text:ev.title+(ev.date?(' — '+fmt(ev.date)):''), url:url}).catch(function(err){
            if(!err || err.name!=='AbortError'){ var c=$('ev-copy'); if(c) c.click(); }
          });
        };
      } }catch(_n){}
    }

    /* ---- VENUE + OTHER EVENTS THERE ----
       This is the part Eventbrite cannot do as well as we can: 271 events across shared venues,
       so a listing page can show what else is on at that room. */
    if(row.venue){
      var vb=$('ev-venue-box'), vsec=$('sec-venue'), vsub=$('ev-venue-sub');
      var q = encodeURIComponent([row.venue,row.city].filter(Boolean).join(' '));
      if(vb){
        vb.innerHTML = '<div class="evv"><div><div class="nm">'+esc2(row.venue)+'</div>'
          + '<div class="ct">'+esc2([row.city,row.state].filter(Boolean).join(', '))+'</div>'
          + '<a class="map" href="https://www.google.com/maps/search/?api=1&query='+q+'" target="_blank" rel="noopener noreferrer">View on map ↗</a>'
          + '</div></div>';
        if(vsec) vsec.style.display='';
      }
      sb.from('events').select('slug,title,cover_url,starts_at,tz')
        .eq('venue',row.venue).eq('status','published').or('show_on_explore.is.null,show_on_explore.eq.true').gt('starts_at',new Date().toISOString())
        .neq('slug',ev.slug).order('starts_at',{ascending:true}).limit(8)
        .then(function(vr){
          var rows=(vr&&vr.data)||[], box=$('ev-venue-more');
          if(!box) return;
          if(!rows.length){ if(vsub) vsub.textContent=''; box.innerHTML=''; return; }
          if(vsub) vsub.textContent='— '+rows.length+' more upcoming here';
          box.innerHTML = rows.map(evMini).join('');
          dedupeSimilar();
        }).catch(function(){});
    }

    /* ---- MORE LIKE THIS — same city, soonest first ---- */
    if(row.city){
      sb.from('events').select('slug,title,cover_url,starts_at,tz')
        .eq('city',row.city).eq('status','published').or('show_on_explore.is.null,show_on_explore.eq.true').gt('starts_at',new Date().toISOString())
        .neq('slug',ev.slug).order('starts_at',{ascending:true}).limit(8)
        .then(function(sr){
          var rows=(sr&&sr.data)||[], box=$('ev-similar'), ssec=$('sec-similar');
          if(!box||!rows.length) return;
          box.innerHTML = rows.map(evMini).join('');
          if(ssec) ssec.style.display='';
          dedupeSimilar();
        }).catch(function(){});
    }
  }
  function KH(u){ return (window.KilImgHost&&window.KilImgHost.clean)?window.KilImgHost.clean(u):u; }   /* known-unloadable cover hosts (assets/js/kil-img-host.js) never get a request */
  /* One card per event link: "more at this venue" wins over "More like this" (same venue and city overlap). Either list may load first. */
  function dedupeSimilar(){
    var box=$('ev-similar'), ssec=$('sec-similar'), seen={};
    if(!box) return;
    [$('ev-venue-more'), box].forEach(function(list){
      if(!list) return;
      Array.prototype.slice.call(list.querySelectorAll('a.evmini')).forEach(function(a){
        var h=a.getAttribute('href'); if(seen[h]) a.parentNode.removeChild(a); else seen[h]=1;
      });
    });
    if(ssec && !box.querySelector('a.evmini')) ssec.style.display='none';
  }
  function evMini(e){
    var d=''; try{ d=fmt(localDate(e.starts_at,e.tz)); }catch(_x){}
    return '<a class="evmini" href="/event?e='+encodeURIComponent(e.slug)+'">'
      + '<div class="im"'+(KH(e.cover_url)?(' style="background-image:url('+String(KH(e.cover_url)).replace(/"/g,'')+')"'):'')+'></div>'
      + '<div class="tt">'+esc(e.title||'')+'</div><div class="dt">'+esc(d)+'</div></a>';
  }

  function paint(){
    var titledate = ev.title + (ev.date? (' — '+fmt(ev.date)) : '');
    var loc = [ev.venue, ev.city, ev.state].filter(Boolean).join(', ');   /* the row has no street address column: venue, city, state is the full address we hold */
    var descTxt = ev.title + (loc?(' at '+loc):'') + (ev.date?(' on '+fmt(ev.date)):'') + (ev.genre?(' · '+ev.genre):'') + '. Save it on KEEPITIL, join the event conversation, and grab tickets.';
    document.title = titledate + ' | KEEPITIL';
    $('m-desc').setAttribute('content', descTxt);
    $('og-title').setAttribute('content', titledate + ' | KEEPITIL');
    $('og-desc').setAttribute('content', descTxt);
    if(ev.img && !isSvgUrl(ev.img)) $('og-img').setAttribute('content', ev.img);   /* an SVG cover (the placeholder) keeps the template's raster og:image */
    /* Canonical is the CLEAN /event?e=<slug> form, never location.href. Pages serves both
       /event and /event.html, so echoing the requested path would let the two aliases compete
       as separate pages; naming one form consolidates them. This is also byte-identical to what
       build-sitemaps.mjs emits, so the sitemap and the page never disagree. */
    var canon=canonFor(ev.slug);
    var cl=document.getElementById('m-canon');
    if(!cl){ cl=document.createElement('link'); cl.rel='canonical'; cl.id='m-canon';
             document.head.appendChild(cl); }
    cl.setAttribute('href', canon);
    $('og-url').setAttribute('content', canon);
    /* Legacy /event?e=<slug> URL: once a prerendered /event/<slug>/ exists, name it as the canonical so the two forms consolidate.
       Checked with a HEAD request, so an event that has no prerendered page yet keeps the legacy canonical (never a 404). */
    if(!window.__kilPrerenderSlug && ev.slug && window.fetch){
      var _pp='/event/'+encodeURIComponent(ev.slug)+'/';
      /* Asked of the prerender's own list (sitemap-events.xml, written by scripts/build-event-pages.mjs with every /event/<slug>/ it built),
         not with a HEAD probe: a probe for an event with no page yet got a 404, which the browser logs as a console error no catch can hide. */
      fetch('/sitemap-events.xml').then(function(r){ return r&&r.ok ? r.text() : ''; }).then(function(x){
        if(x && x.indexOf('<loc>https://keepitil.com'+_pp+'</loc>')>=0){ var _pc='https://keepitil.com'+_pp; cl.setAttribute('href',_pc); $('og-url').setAttribute('content',_pc); }
      }).catch(function(){});
    }
    var _cr=$('cr-title'); if(_cr) _cr.textContent = ev.title;
    $('ev-title').textContent = ev.title;
    { var _t=''; try{ _t=KF()?KF().timeLabel(ev.startsAt, ev.tz, ev.sourceUrl, !!(ev.row&&ev.row.features&&ev.row.features.time_tbd)):''; }catch(_te){}
      $('ev-date').textContent = fmt(ev.date)+(_t&&ev.date?(' · '+_t):''); }   /* start TIME next to the date (event zone; the seller address is the fallback when starts_at is date-only) */
    { var _ad=''; try{ _ad=KF()?KF().addressLine({street_address:ev.street,city:ev.city,state:ev.state}):''; }catch(_ae){}
      $('ev-venue').textContent = loc ? ('📍 '+(_ad?(ev.venue?ev.venue+' · '+_ad:_ad):loc)) : (_ad?('📍 '+_ad):''); }   /* the street only when the row holds one */
    { var _pe=$('ev-price'), _pl=''; try{ _pl=KF()&&ev.row?KF().priceLabel(ev.row):''; }catch(_pe2){} if(_pe){ if(_pl){ _pe.textContent=_pl; _pe.style.display='inline-block'; } else { _pe.style.display='none'; } } }   /* price or FREE, only from data */
    if(ev.genre){ var gp=$('ev-genre'); gp.textContent=ev.genre; gp.style.display='inline-block'; }
    /* The flyer is the LCP element: a real <img> with fetchpriority=high (a CSS background is discovered late and cannot be prioritised) */
    { /* no cover (cover_url null): show our own placeholder, never a blank or hidden flyer */ var _fl=$('ev-flyer'), _im=_fl.querySelector('img');
      if(!_im){ _im=document.createElement('img'); _im.setAttribute('fetchpriority','high'); _im.decoding='async'; _fl.appendChild(_im); }
      _im.alt=ev.title?('Flyer for '+ev.title):'';   /* re-set on every render: the real title arrives after the first paint */
      var _u=(ev.img||'/assets/images/event-placeholder.svg').replace(/"/g,''); if(_im.getAttribute('src')!==_u) _im.src=_u;
      /* no real flyer: the branded art carries THIS event's own name line, so the hero is not the same generic card for every listing; a real image shows alone */
      var _cap=_fl.querySelector('.ph-cap'), _isPh=KF()?KF().isPlaceholderImg(ev.img):!ev.img;
      if(_isPh){ if(!_cap){ _cap=document.createElement('div'); _cap.className='ph-cap'; _fl.appendChild(_cap); } _cap.textContent=[ev.venue,ev.city].filter(Boolean).join(' · ')||ev.title; }
      else if(_cap){ _cap.remove(); } }
    /* show a REAL organizer description only; the generic filler is dropped from the page */
    var _rd=ev.description||''; var _de=$('ev-desc'); if(_de){ if(_rd){ _de.textContent=_rd; _de.style.display=''; } else { _de.style.display='none'; } }
    /* shareable event QR — scan to open this event page (works on flyers/print) */
    /* QR is only useful for KEEPITIL-hosted events — 3rd-party listings point off-site, so skip it */
    var _extqr=(ev.is_external===true)||(ev.is_external===undefined && /^https?:\/\//.test(ev.ticket||'') && !/\/v31\/event\.html/.test(ev.ticket||''));
    var _qe=$('ev-qr'); if(_qe){ if(_extqr){ _qe.style.display='none'; } else { var _qu=canonFor(ev.slug); var _qd=qrcode(0,'M'); _qd.addData(_qu); _qd.make(); _qe.innerHTML='<img src="'+_qd.createDataURL(4,0)+'" width="180" height="180" alt="Scan to open this event"/><div class="cap">📱 Scan to open &amp; share</div>'; _qe.style.display=''; } }
    // CTAs
    var c='';
    var _ended = evEnded(ev.startsAt, ev.endsAt);
    if(_ended) c+='<span class="ev-ended" role="status">This event has ended</span>';
    else if(!purchaseClosed(ev.startsAt, ev.endsAt) && ev.ticket && ev.ticket!=='#'){   /* a cancelled event offers no ticket action (the banner says so) */
      /* ONE clear tickets action. A 3rd-party listing's action is the organizer's own outside link (Ticketmaster / Eventbrite / DICE / Posh ...), named for where it goes,
         with the leaving notice under it. Our own events keep "Buy Tickets" (their tiers / free RSVP sit in the card). */
      var _eh=''; if(ev.is_external===true){ try{ _eh=new window.URL(ev.ticket).hostname.replace(/^www\./,''); }catch(_x){} }
      c+='<a class="cta cta-tix" data-kt="ticket_click" data-event-slug="'+esc(ev.slug)+'" href="'+esc(ev.ticket)+'" target="_blank" rel="noopener noreferrer'+(ev.is_external===true?' nofollow':'')+'">🎟 '+(_eh?('Get tickets on '+esc(_eh)+' &#8599;'):(ev.row&&KF()?KF().ctaLabel(ev.row):'Buy tickets'))+'</a>';
      if(_eh) c+='<div class="ev-leaving" id="ev-leaving">Opens '+esc(_eh)+' in a new tab: you are leaving KEEPITIL. The seller handles the order; KEEPITIL does not resell tickets.</div>';
    }
    c+=ownBuyHtml();
    if(!_ended && !ev.cancelled && ev.vip && ev.ticket) c+='<a class="cta cta-vip" data-kt="vip_click" data-event-slug="'+esc(ev.slug)+'" href="'+esc(ev.ticket)+'" target="_blank" rel="noopener">🍾 Book VIP Table</a>';
    /* 3rd-party (external) events are listings only — NO community room / event chat */
    var _isExt = (ev.is_external===true) || (ev.is_external===undefined && /^https?:\/\//.test(ev.ticket||'') && !/\/v31\/event\.html/.test(ev.ticket||''));
      /* Join Community Room removed 2026-08-26: /event-chat.html was a v31 page and no
         longer exists, so this CTA led to a 404 from every event page. There is no
         replacement route to point it at. */
    $('ev-ctas').innerHTML=c;
    /* the action lives in the hero card, right under the date and place (it used to sit below the card, hidden by an inline display:none) */
    { var _cx=$('ev-ctas'), _vn=$('ev-venue'); if(_cx && _vn && _cx.previousElementSibling!==_vn && _vn.parentNode){ _vn.parentNode.insertBefore(_cx, _vn.nextSibling); }
      if(_cx){ _cx.style.display = c ? '' : 'none'; _cx.className = 'cta-row'; } }
    /* chat = single bar at the bottom of the card (links to the event chat room); hidden for 3rd-party events */
      /* ev-chatbar removed with the CTA above. */
    /* EVENTS back → return to the exact flyer they came from (same-origin), else the homepage */
    var _bk=$('ev-back2'); if(_bk && !_bk._wired){ _bk._wired=1; var _so=false; try{ var _u=new URL(document.referrer); _so=(_u.origin===location.origin && _u.pathname!==location.pathname); }catch(_e){} if(_so){ _bk.addEventListener('click',function(e2){ e2.preventDefault(); history.back(); }); } else { _bk.setAttribute('href','/'); } }
    // JSON-LD
    writeEventLd(null);
  }

  /* ══ ONE EVENT NODE, REAL OFFERS (owner decision 2026-09-17) ═══════════════════════════
     Called twice: once from paint() before the tier query resolves, and again from the tier
     renderer with the rows it actually received. It REWRITES the same #ld-event element, so
     there is never more than one Event node on the page — the brief's rule that ticket tiers
     belong in offers[] and must never become extra events.

     `tiers` is null when the tiers are not known yet, and an array (possibly empty) once the
     query has answered. Those are different states and are treated differently: unknown keeps
     whatever the event itself can honestly say, empty means this event genuinely has none. */
  /* ONE derivation of the canonical URL, at module scope.

     writeEventLd and tierOffers are siblings of paint(), not nested inside it, so the
     `var canon` that paint() declares was never in their scope: line 476 threw
     ReferenceError on every event page, which aborted the whole JSON-LD write AND the
     tail of paint() with it. Hoisting a shared mutable would have fixed the scope and
     kept an ordering dependency — whoever calls writeEventLd before paint() gets a stale
     or empty URL. Deriving it from ev.slug on demand has no order to get wrong. */
  function canonFor(slug){ return window.__kilPrerenderSlug ? 'https://keepitil.com/event/'+encodeURIComponent(slug||'')+'/' : 'https://keepitil.com/event?e='+encodeURIComponent(slug||''); }   /* prerendered pages canonicalise to /event/<slug>/, the legacy /event?e= page keeps its own */

  function isSvgUrl(u){ try{ return new window.URL(String(u),location.href).pathname.toLowerCase().slice(-4)==='.svg'; }catch(e){ return false; } }
  function writeEventLd(tiers){
    var ld={"@context":"https://schema.org","@type":"MusicEvent","name":ev.title,"url":canonFor(ev.slug),"eventStatus":(ev.cancelled?"https://schema.org/EventCancelled":"https://schema.org/EventScheduled"),"eventAttendanceMode":"https://schema.org/OfflineEventAttendanceMode"};
    /* startDate must not be invented. This used to append "T20:00:00-07:00" to every event:
       a fabricated 8pm start and a fixed Pacific offset, applied even to a morning event in
       another timezone -- and it threw away the real time, because ev.date is a local DATE
       string derived from starts_at. Prefer the actual timestamp; fall back to a date-only
       value, which schema.org accepts, rather than guessing the missing half. */
    if(ev.startsAt) ld.startDate=ev.startsAt;
    else if(ev.date) ld.startDate=ev.date;
    if(ev.endsAt) ld.endDate=ev.endsAt;
    if(ev.img) ld.image=isSvgUrl(ev.img)?'https://keepitil.com/keepitil-og.png':ev.img;
    if(ev.venue) ld.location={"@type":"Place","name":ev.venue,"address":{"@type":"PostalAddress","addressLocality":ev.city||"Los Angeles","addressRegion":ev.state||"CA","addressCountry":"US"}};
      if(ev.street) ld.location.address.streetAddress=ev.street;

    var offers=purchaseClosed(ev.startsAt, ev.endsAt) ? [] : tierOffers(tiers);
    if(offers.length){
      /* One Offer per real tier. An array even for a single tier: schema.org accepts it, and a
         shape that changes with the row count is the kind of thing that breaks a consumer the
         first time a second tier is added. */
      ld.offers=offers;
    } else if(!purchaseClosed(ev.startsAt, ev.endsAt) && ev.ticket && ev.ticket!=='#'){
      /* No tiers of our own, but a real link to buy. NOTE: no `availability`. This line used
         to assert "https://schema.org/InStock" for every external ticket link, which is a
         claim about someone else's inventory that this page has never checked -- exactly the
         invented availability the brief forbids. The URL is real; the stock level is not ours
         to state. */
      ld.offers={"@type":"Offer","url":ev.ticket};
    }
    /* A genuinely ticket-less event carries no offers key at all, rather than an empty array.
       An empty offers[] reads as "we sell nothing here", which is a claim; absence is not. */

    ld.organizer={"@type":"Organization","name":"KEEPITIL","url":"https://keepitil.com/"};
    var ldEl=document.getElementById('ld-event');
    if(!ldEl){ ldEl=document.createElement('script'); ldEl.type='application/ld+json';
               ldEl.id='ld-event'; document.head.appendChild(ldEl); }
    ldEl.textContent=JSON.stringify(ld);
  }

  /* Real tiers -> real Offers. Every field is read from the row; nothing is defaulted into
     existence. Returns [] for null/empty input so the caller has one thing to test. */
  function tierOffers(tiers){
    if(!Array.isArray(tiers) || !tiers.length) return [];
    var now=Date.now();
    return tiers.map(function(t){
      var o={"@type":"Offer","url":canonFor(ev.slug)};
      if(t.name) o.name=String(t.name);
      /* price is stated even when zero: "0" is a fact about a free ticket, not a missing
         value, and schema.org wants a price with a currency. */
      if(typeof t.price_cents==='number'){
        o.price=(kilAllIn(t.price_cents)/100).toFixed(2);
        o.priceCurrency=String(t.currency||'usd').toUpperCase();
      }
      if(t.sales_start) o.validFrom=t.sales_start;
      if(t.sales_end)   o.validThrough=t.sales_end;

      /* AVAILABILITY IS DERIVED, NEVER ASSUMED. Each branch corresponds to a state the row
         actually reports, and the page already renders the same four states as text. When the
         row says nothing about quantity or a sales window, availability is OMITTED rather than
         guessed at. */
      var remaining=(t.qty_total!=null)?(t.qty_total-(t.qty_sold||0)):null;
      var ss=t.sales_start?Date.parse(t.sales_start):null;
      var se=t.sales_end?Date.parse(t.sales_end):null;
      if(remaining!=null && remaining<=0)      o.availability="https://schema.org/SoldOut";
      else if(ss && now<ss)                    o.availability="https://schema.org/PreOrder";
      else if(se && now>se)                    o.availability="https://schema.org/OutOfStock";
      else if(remaining!=null || ss || se)     o.availability="https://schema.org/InStock";

      /* Inventory is published ONLY where the organizer chose to show it. show_qty is their
         decision on the page; repeating the number in structured data when they hid it would
         leak it to every consumer that reads the markup. */
      if(t.show_qty && remaining!=null && remaining>0) o.inventoryLevel={
        "@type":"QuantitativeValue","value":remaining
      };
      return o;
    });
  }
  window.__kilTierOffers=tierOffers;   /* exercised directly by the regression test */
  /* attendee-data capture: name + email + organizer's custom questions → event_registrations. Fail-open (never blocks a sale). */
  function regCapture(tierName, showPromo, done, mustSave){   /* mustSave: a free sign-up, where the saved row IS the RSVP; a paid sale is never blocked by this form */
    var reg=Array.isArray(ev.reg)?ev.reg:[];
    var ov=document.createElement('div'); ov.className='kreg-ov';
    var qh='';
    reg.forEach(function(q,i){
      var t=({email:'email',number:'number',tel:'tel'})[q.type]||'text';
      qh+='<label>'+esc(q.label)+(q.required?' <span class="req">*</span>':'')+'</label><input data-qi="'+i+'" type="'+t+'"'+(q.required?' data-req="1"':'')+'/>';
    });
    var promoH=showPromo?'<label>Promo code <span style="text-transform:none;font-weight:400;color:#8a97a4">(optional)</span></label><input id="kr-promo" type="text" placeholder="EARLYBIRD" style="text-transform:uppercase"/>':'';
    ov.innerHTML='<div class="kreg"><button class="x" aria-label="Close">&times;</button>'+
      '<h3>Almost there</h3><p class="sub">Confirm your details'+(tierName?(' for <b>'+esc(tierName)+'</b>'):'')+'. Your info goes to the event organizer.</p>'+
      '<label>Full name <span class="req">*</span></label><input id="kr-name" type="text" autocomplete="name"/>'+
      '<label>Email <span class="req">*</span></label><input id="kr-email" type="email" autocomplete="email" value="'+esc(buyerEmail||'')+'"'+(buyerEmail?' readonly style="opacity:.75"':'')+'/>'+
      qh+promoH+'<div class="err" id="kr-err"></div><button class="go" id="kr-go">Continue</button></div>';
    document.body.appendChild(ov);
    function close(){ ov.remove(); }
    ov.querySelector('.x').addEventListener('click',close);
    ov.addEventListener('click',function(e){ if(e.target===ov) close(); });
    ov.querySelector('#kr-go').addEventListener('click',function(){
      var name=(ov.querySelector('#kr-name').value||'').trim();
      var email=(ov.querySelector('#kr-email').value||'').trim();
      var er=ov.querySelector('#kr-err'); er.textContent='';
      if(!name){ er.textContent='Please enter your name.'; return; }
      if(!/^[^@\s]+@[^@\s]+\.[^@\s]+$/.test(email)){ er.textContent='Please enter a valid email.'; return; }
      var answers={}, bad=null;
      ov.querySelectorAll('input[data-qi]').forEach(function(inp){
        var i=inp.getAttribute('data-qi'), v=(inp.value||'').trim();
        if(inp.getAttribute('data-req')&&!v&&bad===null) bad=reg[i].label;
        if(v) answers[reg[i].label]=v;
      });
      if(bad){ er.textContent='Please answer: '+bad; return; }
      var promo=showPromo?(((ov.querySelector('#kr-promo')||{}).value||'').trim().toUpperCase().replace(/[^A-Z0-9_-]/g,'')||null):null;
      var go=ov.querySelector('#kr-go'); go.disabled=true; go.textContent='Saving…';
      var rec={ event_slug:ev.slug, buyer_email:email, buyer_name:name, answers:Object.keys(answers).length?answers:null };
      if(ev.id) rec.event_id=ev.id;
      function proceed(){ close(); if(done) done(promo); }
      function lost(){ if(!mustSave) return proceed(); er.textContent='Your RSVP was not saved. Please try again.'; go.disabled=false; go.textContent='Continue'; }
      function answered(r){ if(r && r.error && String(r.error.code)!=='23505') return lost(); proceed(); }   /* 23505: already on the list */
      try{ Promise.resolve(sb.from('event_registrations').insert(rec)).then(answered, lost); }catch(e){ lost(); }
    });
  }
  paint();
  /* back button → the logged-in user's own profile Events section (not "all events") */
  try{ if(window.supabase){ var _bsb=window.supabase.createClient(URL,KEY); _bsb.auth.getSession().then(function(sr){ var s=sr&&sr.data?sr.data.session:null; var bk=document.getElementById('ev-back'); if(!bk||!s) return; _bsb.rpc('my_profile_slug').then(function(rr){ if(rr&&!rr.error&&rr.data){ bk.setAttribute('href','/profile?slug='+encodeURIComponent(rr.data)+'&tab=shows'); } },function(){}); }); } }catch(e){}
  /* returned from checkout (?paid=1): that marker is only a hint. "Your ticket is confirmed" shows ONLY when the signed-in buyer's own paid order for THIS event is read back (get_my_tickets: paid orders matched to the buyer's account),
     so a typed or shared ?paid=1 shows nothing. A missing order, no session or any error shows nothing (fails closed). The webhook can land a beat after the redirect, so a few spaced re-reads. */
  function confirmPaid(sb, tries){
    if(p.get('paid')!=='1' || !sb || !ev.id) return;
    var gone=function(){ return !!$('ev-paid'); };
    var again=function(){ if(tries>1 && !gone()) setTimeout(function(){ confirmPaid(sb,tries-1); }, 2500); };
    try{
      sb.auth.getSession().then(function(sr){
        var s=sr&&sr.data?sr.data.session:null; if(!s) return;
        return sb.rpc('get_my_tickets').then(function(o){
          var rows=(o&&!o.error&&Array.isArray(o.data))?o.data:null; if(!rows) return again();
          var mine=rows.some(function(t){ return t && t.status==='paid' && (String(t.event_id)===String(ev.id) || (ev.slug && t.slug===ev.slug)); });
          if(!mine) return again();
          var _ann=$('ev-ann'); if(!_ann || gone()) return;
          var _d=document.createElement('div'); _d.id='ev-paid'; _d.className='ann'; _d.style.cssText='border-left-color:#22e39b;background:linear-gradient(90deg,rgba(34,227,155,.14),rgba(34,227,155,.04));border-color:rgba(34,227,155,.4)';
          _d.innerHTML='<div class="t" style="color:#22e39b">🎟 You\'re in!</div><div class="b">Your ticket is confirmed and saved to your account. <a href="/tickets" style="color:#22e39b;font-weight:800">View your ticket →</a></div>';
          _ann.parentNode.insertBefore(_d,_ann);
        });
      }).catch(function(){});
    }catch(_c){}
  }
  /* P0d: shared/bookmarked links with numeric ?id=NN used to dead-end — resolve the slug and reload cleanly */
  try{
    var _eid=g('id');
    if(!ev.slug && _eid && /^\d+$/.test(_eid) && window.supabase){
      window.supabase.createClient(URL,KEY).rpc('get_public_event',{p_id:+_eid}).then(function(r){   /* single exact-id read: unlisted events are link-only, so the table is not readable for them */
        var row=r&&r.data&&r.data[0];
        if(row&&row.slug) location.replace(location.pathname+'?e='+encodeURIComponent(row.slug));
      }).catch(function(){});
    }
  }catch(e){}
  /* /event and /event?e= carry no slug at all. The bad-slug path below renders the not-found
     state from the RPC result, but with no slug the RPC never runs, so the page used to stay as
     an empty "KEEPITIL Event" shell with a QR code and a Share button. */
  if(!ev.slug){
    var _noSlugNF=function(){ if(window.KIL_NOT_FOUND) window.KIL_NOT_FOUND({ what:'event', heading:'That event isn\u2019t here',
      body:'This link has no event in it. Pick one from the calendar.',
      links:[['/','Explore events'],['/culture/','Culture'],['/submit-event','Submit an event']] }); };
    if(document.readyState==='complete') _noSlugNF(); else window.addEventListener('load',_noSlugNF);
  }
  // Enhance from DB if the event exists there (richer/authoritative)
  try{
    if(window.supabase && ev.slug){
      var sb=window.supabase.createClient(URL,KEY);
      sb.rpc('get_event_view',{p_slug:ev.slug}).then(function(r){
        /* SOFT-404: no row for this slug. Without this the page renders its generic shell with
           HTTP 200 — a crawler sees the same 47KB document once per bogus query string. */
        if(!(r&&r.data&&r.data[0]) && window.KIL_NOT_FOUND){
          window.KIL_NOT_FOUND({ what:'event', heading:'That event isn’t here',
            body:'It may have finished, been unpublished, or the link may be wrong.',
            links:[['/','Explore events'],['/culture/','Culture'],['/submit-event','Submit an event']] });
          return;
        }
        if(r&&r.data&&r.data[0]){ var x=r.data[0];
          try{ var _nn=$('ev-notix'); if(_nn&&_nn.parentNode) _nn.parentNode.removeChild(_nn); }catch(_nx){}   /* prerendered 'No tickets listed' is for readers without JS; the live page shows its own tiers / buy link */
          if(x.status==='cancelled'){ ev.cancelled=true; document.body.classList.add('ev-cancelled'); document.title='Cancelled: '+document.title;
            var _an=$('ev-ann'); if(_an){ _an.insertAdjacentHTML('afterbegin','<div class="ev-cancelled-banner" role="status"><b>This event has been cancelled.</b> Ask the organizer about refunds or a new date.</div>'); } }
          if(x.slug){ ev.slug=x.slug; }  /* canonicalize slug so lineup/social/tickets resolve even when the URL slug differs */
          try{ if(window.KilEventPolicies){ if(!x.is_external) window.KilEventPolicies.load(sb, ev.slug, $('ev-policy'), x); else window.KilEventPolicies.check(sb, ev.slug, x); } }catch(_po){}   /* check: the delivery answer only (in-person or online), for the in-app ticket rule; nothing is drawn. x = this server record (its venue is what makes an event in-person), never ev: ev.venue can start from the URL */   /* age / refund policy above Buy (finish plan 2026-12-05) */
          ev.title=x.title||ev.title; ev.venue=x.venue||ev.venue; ev.city=x.city||ev.city; ev.state=x.state||ev.state||'';
          ev.date=localDate(x.starts_at,x.tz)||ev.date; ev.genre=x.genres||ev.genre;
          ev.tz=x.tz||ev.tz;   /* event-extras (2026-11-28): the zone the start time is shown in */
          ev.startsAt=x.starts_at||ev.startsAt; ev.endsAt=x.ends_at||ev.endsAt;  /* real timestamps for JSON-LD */
          ev.img=KH(x.cover_url||ev.img); ev.description=x.description||ev.description;
          ev.sourceUrl=x.source_url||ev.sourceUrl||''; ev.street=x.street_address||''; ev.row=x;   /* kil-event-facts: price / address / lineup fields (db/drafts/2026-12-14-event-facts.sql) */
          ev.id=x.id; ev.reg=Array.isArray(x.reg_questions)?x.reg_questions:[];
          ev.show_lineup=x.show_lineup!==false; ev.show_gallery=x.show_gallery!==false; ev.show_feed=x.show_feed!==false; ev.is_external=x.is_external===true;
          /* the same events row answers every surface: a listing's seller link (source_url) is the ticket action even when the URL carried no &tix= */
          /* ticket + VIP come ONLY from this record (never from the URL); a record without a usable address leaves them empty = no ticket action, no Offer */
          ev.ticket=''; ev.vip=(x.vip===true);
          if(ev.is_external){ try{ var _su=new window.URL(x.source_url); if(_su.protocol==='https:'||_su.protocol==='http:') ev.ticket=_su.href; }catch(_e){} }
          if(!ev.show_feed){ var sf=$('sec-feed'); if(sf) sf.style.display='none'; }
          /* HOST button — only shown once a real organizer resolves (no dead "Host" chip) */
          var _hb=$('ev-host'); if(_hb){ if(x.owner_handle){ _hb.innerHTML='<span style="opacity:.6;font-size:.72rem;letter-spacing:.06em;margin-right:2px">HOST</span> <a href="/profile?slug='+encodeURIComponent(x.owner_handle)+'">'+esc(x.owner_name||x.owner_handle)+'</a>'; _hb.style.display='flex'; } else { _hb.style.display='none'; } }
          /* hosted as a profile: name that profile instead of the account. Nothing changes when there is none, or before 20270102120000 is applied.
             The Verified pill (R7) is drawn once, for whoever is named: the host profile's own answer, never the account's beside a profile's name */
          if(_hb&&x.owner_handle){ var _vp=function(h){ try{ if(window.KilVerified) window.KilVerified.mount(_hb,sb,h); }catch(_kv){} }; Promise.resolve(sb.rpc('kil_event_host',{p_slug:ev.slug})).then(function(h){ var d=h&&h.data, a=_hb.querySelector('a'); if(d&&d.slug&&a){ a.setAttribute('href','/profile?slug='+encodeURIComponent(d.slug)); a.textContent=d.name||('@'+d.slug); _vp(d.slug); } else _vp(x.owner_handle); }).catch(function(){ _vp(x.owner_handle); }); }
          /* social proof — "N going" */
          sb.rpc('get_event_social',{p_slug:ev.slug}).then(function(gr){ var n=(gr&&typeof gr.data==='number')?gr.data:0; var g=$('ev-going'); if(g && g.getAttribute('data-bumped')==='1') n+=1; if(g && n>0){ g.setAttribute('data-n',String(n)); g.textContent=n+' going'; g.style.display='inline-flex'; } }).catch(function(){});
          paint(); loadExtras(sb); confirmPaid(sb,4);
          try{ if(window.KilEventExtras) KilEventExtras.time(ev); }catch(_kt){}   /* event-extras: start time + zone next to the date */
          try{ if(window.KilRsvp && !ev.cancelled && !ev.is_external) window.KilRsvp.mount(document.getElementById('ev-rsvp'),{ev:ev,sb:sb,going:document.getElementById('ev-going'),track:function(k,slug){ try{ Promise.resolve(sb.rpc('kil_track',{p_kind:'event',p_target_slug:slug,p_event_type:'rsvp'})).catch(function(){}); }catch(_t){} }}); }catch(_rs){}   /* one-tap RSVP: never blocks the page */
          try{ evLanding(sb, x); }catch(_el){}   /* about + share + venue + more-like-this */
          try{ if(window.KilReportEvent) KilReportEvent.mount(document.getElementById('sec-share'),{ev:ev,sb:sb}); }catch(_rp){}   /* report this event: under Share */
          try{ if(window.KilEventExtras) KilEventExtras.heart(sb, ev); }catch(_kh){}   /* event-extras: save heart */
          /* organizer on-site announcements (public read) */
          sb.from('event_announcements').select('title,body,active,created_at').eq('event_slug',ev.slug).eq('active',true).order('created_at',{ascending:false}).then(function(ar){
            if(ar&&ar.data&&ar.data.length){ var box=document.getElementById('ev-ann'); if(box){ box.innerHTML=ar.data.map(function(a){ return '<div class="ann">'+(a.title?'<div class="t">'+esc(a.title)+'</div>':'')+'<div class="b">'+esc(a.body)+'</div></div>'; }).join(''); } }
          }).catch(function(){});
          /* render ticket tiers as scrollable rows INSIDE the event card — name + price, hover reveals description + availability, − 0 + stepper, buy */
          sb.from('ticket_tiers').select('*').eq('event_id',x.id).order('sort').then(function(tr){
            /* The structured data is rewritten with whatever the query returned -- including an
               empty result, which is how a ticket-less event stops advertising the external
               link's offer only after we know there are no tiers of our own. paint() ran before
               this resolved, so without this the offers would always describe the pre-query
               state. */
            try{ writeEventLd((tr&&tr.data)||[]); }catch(_e){}
            if(!(tr&&tr.data&&tr.data.length)){
              /* NO TICKETS SAYS SO (rendering truth 2026-12-18): an event with no tiers of its own, no seller link and no RSVP gets one plain line instead of silence (the ticket card stays hidden; it never shows "0 tickets $0.00 Buy"). Waits a beat so the seller link and the RSVP block have mounted first. */
              setTimeout(function(){ try{
                var rs=$('ev-rsvp'), rsOn=!!(rs && rs.style.display!=='none' && rs.children.length);
                if(ev.cancelled || document.querySelector('#ev-ctas .cta-tix') || (ev.ticket && ev.ticket!=='#') || rsOn || $('ev-noticket')) return;
                var p=document.createElement('p'); p.id='ev-noticket'; p.className='ev-noticket'; p.style.cssText='margin:14px 0;font-size:14px;opacity:.85';
                p.textContent='No tickets are listed for this event.';
                var s=$('sec-tickets'); if(s&&s.parentNode) s.parentNode.insertBefore(p,s);
              }catch(_nt){} },1200);
              return;
            }
            var sec=$('sec-tickets'), box=$('ev-tickets'); if(!sec||!box) return;
            var now=Date.now(), anyPaid=tr.data.some(function(t){return t.price_cents>0;});
            box.innerHTML=tr.data.map(function(t){
              var free=!(t.price_cents>0); var unit=free?0:t.price_cents;
              var pl=free?'Free':('$'+(kilAllIn(unit)/100).toFixed(2).replace(/\.00$/,''));
              var split=(ALL_IN&&!free)?'<div class="trav" style="font-size:.72rem;opacity:.75;margin-top:4px">$'+(unit/100).toFixed(2).replace(/\.00$/,'')+' ticket + $'+(kilServiceFee(unit)/100).toFixed(2)+' service fee</div>':'';
              var ss=t.sales_start?Date.parse(t.sales_start):null, se=t.sales_end?Date.parse(t.sales_end):null;
              var remaining=(t.qty_total!=null)?(t.qty_total-(t.qty_sold||0)):null;
              var dis=false, status='';
              if(ss&&now<ss){ dis=true; status='Starts '+fmtDT(ss,ev.tz); }
              else if(se&&now>se){ dis=true; status='Sales ended'; }
              else if(remaining!=null&&remaining<=0){ dis=true; status='Sold out'; }
              if(purchaseClosed(ev.startsAt, ev.endsAt)){ dis=true; status=ev.cancelled?'Cancelled':'Event ended'; }   /* the one rule: a cancelled or ended event sells nothing, whatever the tier says (create-checkout refuses it too) */
              /* hidden until hover: available count (only if the organizer made it public) + description */
              var avTxt=''; if(t.show_qty && remaining!=null){ avTxt=(remaining<=10?('Only '+remaining+' left'):(remaining+' available')); }
              var avLow=(remaining!=null&&remaining<=10);
              var moreParts='';
              if(avTxt) moreParts+='<div class="trav rev'+(avLow?' low':'')+'">'+esc(avTxt)+'</div>';
              if(t.description) moreParts+='<div class="trdesc">'+esc(t.description)+'</div>';
              if(se && !dis) moreParts+='<div class="trav rev">Sales end '+esc(fmtDT(se,ev.tz))+'</div>';
              var more=moreParts?('<div class="trmore">'+moreParts+'</div>'):'';
              var maxq=(remaining!=null)?Math.max(0,remaining):99;
              var right=dis?('<span class="trstatus">'+esc(status)+'</span>')
                :('<div class="stp"><button type="button" class="minus" disabled>−</button><span class="num">0</span><button type="button" class="plus">+</button></div>'+(ALL_IN?'':'<span class="trline">$0</span>')+'');
              return '<div class="tixrow'+(free?' free':'')+(dis?' closed':'')+'" data-tier="'+t.id+'" data-unit="'+unit+'" data-free="'+(free?1:0)+'" data-max="'+maxq+'" data-name="'+esc(t.name)+'">'+
                '<div class="trtop"><span class="trprice">'+esc(pl)+'</span><span class="trname">'+esc(t.name)+'</span>'+right+'</div>'+split+more+'</div>';
            }).join('');
            var _th=$('tix-hd'); if(_th&&!_th.textContent) _th.textContent='Tickets'; var _tb=$('tf-buy'); if(_tb&&!_tb.textContent) _tb.textContent='Buy';   /* the static HTML carries no Tickets/Buy words: crawlers must not read a ticket shell with no tiers */
            sec.style.display=''; $('ev-tixfoot').style.display='flex'; if(anyPaid){ var tt=$('tix-terms'); if(tt){ if(!$('tix-fee')){ var fl=document.createElement('div'); fl.id='tix-fee'; fl.className='tix-terms'; fl.textContent='Buyers pay a 5% + $0.50 service fee per order. Organizers receive the full ticket price. The fee is non-refundable. You see the fee and the total here before you pay.'; tt.parentNode.insertBefore(fl,tt); } tt.style.display=''; } }
            var ctas=$('ev-ctas'); if(ctas){ ctas.querySelectorAll('.cta-tix,.cta-vip').forEach(function(a){ a.remove(); });
              /* own event with an open tier: ONE hero Buy that scrolls to the tiers card (driven by the tiers just read, never the URL) */
              ev.ownBuy=!!box.querySelector('.tixrow:not(.closed)'); var _ob=ownBuyHtml(); if(_ob){ ctas.insertAdjacentHTML('afterbegin',_ob); ctas.style.display=''; } }
            function money(c){ var s=(c/100).toFixed(2); return '$'+s.replace(/\.00$/,''); }
            function recalc(){
              var count=0, sub=0;
              box.querySelectorAll('.tixrow').forEach(function(row){
                var numEl=row.querySelector('.num'); if(!numEl) return;
                var n=parseInt(numEl.textContent,10)||0, unit=parseInt(row.getAttribute('data-unit'),10)||0;
                count+=n; sub+=n*unit;
                var lineEl=row.querySelector('.trline'); if(lineEl) lineEl.textContent=ALL_IN?'':money(n*unit);
              });
              /* nothing picked yet: a prompt, not "0 tickets $0.00" */
              $('tf-count').textContent=count>0?(count+' ticket'+(count===1?'':'s')):'Select tickets';
              $('tf-sub').textContent=count>0?money(kilAllIn(sub)):'';
              var feeLine=kilFeeSummary(sub), taxEl=$('tf-tax'); taxEl.textContent=feeLine; taxEl.hidden=!feeLine;
              $('tf-buy').disabled=(count<=0);
            }
            /* − 0 + steppers update each line total + the order summary */
            box.querySelectorAll('.tixrow').forEach(function(row){
              var numEl=row.querySelector('.num'); if(!numEl) return;
              var max=parseInt(row.getAttribute('data-max')||'99',10);
              var minus=row.querySelector('.minus'), plus=row.querySelector('.plus');
              function sync(){ var n=parseInt(numEl.textContent,10)||0; if(minus)minus.disabled=(n<=0); if(plus)plus.disabled=(max>0&&n>=max); recalc(); }
              if(plus) plus.addEventListener('click',function(){ var n=parseInt(numEl.textContent,10)||0; if(max>0&&n>=max) return; numEl.textContent=(n+1); sync(); });
              if(minus) minus.addEventListener('click',function(){ var n=parseInt(numEl.textContent,10)||0; if(n<=0) return; numEl.textContent=(n-1); sync(); });
            });
            recalc();
            try{ if(window.KilEventExtras) KilEventExtras.tiers(ev,{sec:sec,foot:$('ev-tixfoot'),buy:$('tf-buy'),anyPaid:anyPaid}); }catch(_kx){}
            if(!box.querySelector('.tixrow:not(.closed)')){ var _tf=$('ev-tixfoot'); if(_tf) _tf.style.display='none'; }   /* every row closed: no Buy bar either */   /* event-extras: RSVP-only events show no fee and no Buy */
            /* SINGLE Buy button — bundles every selected tier into ONE order */
            $('tf-buy').addEventListener('click', async function(){
              var buy=this, paid=[], free=[], count=0;
              box.querySelectorAll('.tixrow').forEach(function(row){
                var numEl=row.querySelector('.num'); if(!numEl) return;
                var n=parseInt(numEl.textContent,10)||0; if(n<1) return; count+=n;
                var tier=row.getAttribute('data-tier'), isFree=row.getAttribute('data-free')==='1';
                (isFree?free:paid).push({tier_id:tier,quantity:n});
              });
              if(count<1) return;
              var sr=await sb.auth.getSession().catch(function(){return null;});
              var sess=sr&&sr.data?sr.data.session:null;
              if(!sess){ location.href='/apply?next='+encodeURIComponent(location.pathname+location.search); return; }
              buyerEmail=(sess.user&&sess.user.email)||'';
              /* FREE TICKETS (kil-free-ticket.js, flag): the $0 tiers become real orders. Success shows only with an order and a ticket code read back. */
              var ft=window.KilFreeTicket, real=!!(ft && free.length && ft.enabled()), uid=sess.user&&sess.user.id;
              var label=buy.textContent;
              function pay(){
                if(!paid.length){ buy.textContent='✓ You’re on the list'; buy.disabled=true; return; }
                buy.disabled=true; var old=buy.textContent; buy.textContent='Loading…';
                /* The buyer's OWN session token goes to create-checkout (KilEventExtras.checkout in kil-rsvp.js): the function identifies the buyer from it and refuses the public key. */
                var ck=(window.KilEventExtras&&KilEventExtras.checkout)?KilEventExtras.checkout({sb:sb,url:URL,key:KEY,items:paid}):Promise.resolve({error:''});
                ck.then(function(res){
                  if(res&&res.url){ location.href=res.url; return; }
                  if(res&&res.needsAccount){ location.href='/apply?next='+encodeURIComponent(location.pathname+location.search); return; }
                  buy.disabled=false; buy.textContent=old; alert(res&&res.error?('Tickets: '+res.error):'Could not start checkout. Please try again.');
                });
              }
              function tickets(){
                if(!real) return pay();
                buy.disabled=true; buy.textContent='Getting your ticket…';
                ft.claim(sb,{slug:ev.slug,items:free,uid:uid}).then(function(res){
                  if(!res.ok){ buy.disabled=false; buy.textContent=label; alert(res.error); return; }
                  var old=$('ev-free-done'); if(old) old.remove();
                  var ann=$('ev-ann'); if(ann) ann.parentNode.insertBefore(ft.confirmation(document,ev.slug,res.orders),ann);
                  buy.textContent=label; buy.disabled=false;
                  if(paid.length) return pay();
                  var d=$('ev-free-done'); if(d&&d.scrollIntoView) d.scrollIntoView({block:'center'});
                });
              }
              if(real && !paid.length && !(Array.isArray(ev.reg)&&ev.reg.length)) return tickets();   /* no questions to ask: the order is the record */
              regCapture('', false, tickets, !paid.length);
            });
            /* KILL SWITCH: platform_config.ticketing_enabled='0' pauses paid sales. Enforced server-side too. */
            sb.from('platform_config').select('value').eq('key','ticketing_enabled').maybeSingle().then(function(cfgr){
              if(cfgr&&cfgr.data&&String(cfgr.data.value)==='0'){
                box.querySelectorAll('.tixrow:not(.free) .stp button').forEach(function(b){ b.disabled=true; });
                var bb=$('tf-buy'); if(bb) bb.disabled=true;
                var n=document.createElement('div'); n.style.cssText='font-size:.74rem;opacity:.8;margin:10px 0 0'; n.textContent='⏸ Ticket sales are temporarily paused. Check back soon.'; box.appendChild(n);
              }
            }).catch(function(){});
          }).catch(function(){});
        }
      }).catch(function(){});
    }
  }catch(e){}
  function loadExtras(sb){
    var slug=ev.slug; if(!slug||!sb) return;
    if(ev.show_lineup!==false)
    sb.rpc('get_event_lineup',{p_slug:slug}).then(function(r){
      var rows=(r&&r.data)||[];
      if(!rows.length){ try{ var _nm=KF()?KF().lineupNames(ev.row||{title:ev.title}):[]; rows=_nm.map(function(n){ return {artist_name:n,image_url:'',profile_slug:''}; }); }catch(_ln){} }   /* no stored lineup: names billed in the title ("with A, B and more"); still empty = section stays hidden */
      if(!rows.length) return; var box=$('ev-lineup'); if(!box) return;
      box.innerHTML=rows.map(function(a){
        var ini=esc((a.artist_name||'?').charAt(0).toUpperCase());
        var img=a.image_url?'<img class="im" src="'+esc(a.image_url)+'" alt="'+esc(a.artist_name)+'" data-fb="ph" data-ini="'+ini+'">':'<div class="ph">'+ini+'</div>';
        var href=a.profile_slug?(/^(https?:|\/)/.test(a.profile_slug)?a.profile_slug:('/profile?slug='+encodeURIComponent(a.profile_slug))):'';
        var nm=href?('<a class="nm" href="'+esc(href)+'">'+esc(a.artist_name)+'</a><div class="lnk">View profile →</div>'):('<span class="nm">'+esc(a.artist_name)+'</span>');
        return '<div class="lcard">'+img+nm+'</div>';
      }).join('');
      $('sec-lineup').style.display='';
    }).catch(function(){});
    if(ev.show_gallery!==false)
    sb.rpc('get_event_media',{p_slug:slug,p_kind:'image',p_limit:10}).then(function(r){
      var rows=(r&&r.data)||[]; if(!rows.length) return; var box=$('ev-gallery'); if(!box) return;
      box.innerHTML=rows.slice(0,10).map(function(m){ return '<div class="gcard2"><img src="'+esc(m.media_url)+'" alt="" data-fb="hide-parent"></div>'; }).join('');
      $('sec-gallery').style.display='';
    }).catch(function(){});
    sb.rpc('get_event_media',{p_slug:slug,p_kind:null,p_limit:30}).then(function(r){
      var rows=(r&&r.data)||[]; var box=$('ev-feed'); if(!box) return;
      if(!rows.length){ box.innerHTML='<div class="esec-empty">No posts yet — tag this event in your posts and they show up here.</div>'; return; }
      box.innerHTML=rows.map(function(m){
        var kind=(m.kind==='image')?'photo':(m.kind==='video')?'video':(m.source_url?'blog':'post');
        var label={photo:'Photo',video:'Video',blog:'Blog',post:'Post'}[kind];
        var who=esc(m.author_handle||'guest');
        var ini=esc((m.author_handle||'?').charAt(0).toUpperCase());
        var when=timeAgo(m.created_at);
        var whoLink=m.author_handle?('<a href="/profile?slug='+esc(m.author_handle)+'">@'+who+'</a>'):('@'+who);
        var media='';
        if(m.media_url && m.kind==='image') media='<div class="fp-media"><img src="'+esc(m.media_url)+'" alt="" loading="lazy" data-fb="hide-parent"></div>';
        else if(m.media_url && m.kind==='video') media='<div class="fp-media"><video src="'+esc(m.media_url)+'" controls preload="metadata"></video></div>';
        var body;
        if(kind==='blog'){ body='<div class="fp-title">'+esc(m.title||'Untitled')+'</div>'+(m.source_url?'<a class="fp-read" href="'+esc(m.source_url)+'" target="_blank" rel="noopener noreferrer">Read →</a>':''); }
        else { body='<div class="fp-text">'+esc(m.title||'')+'</div>'; }
        return '<div class="fpost">'+
          '<div class="fp-head"><div class="fp-av">'+ini+'</div><div><div class="fp-who">'+whoLink+'</div><div class="fp-meta">'+(when?('<span>'+esc(when)+'</span>'):'')+'<span class="fp-badge '+kind+'">'+label+'</span></div></div></div>'+
          body+media+'</div>';
      }).join('');
    }).catch(function(){});
  }
})();
