/*!
 * KEEPITIL page helpers (formerly the Echo AI chat widget; chat removed 2026-12-13)
 * Self-contained, zero dependencies.
 */
// Auto-load KEEPITIL Radio Bar on every page that does not already carry its own <script> tag (the tag is deferred, so __kilRadioInit is not set yet when this runs: without the DOM check the radio was fetched twice)
(function(){if(!window.__kilRadioInit&&!document.querySelector('script[src*="keepitil-radio"]')){var s=document.createElement('script');s.src='/assets/js/keepitil-radio.js?v=20261124c';document.head.appendChild(s);}})();
// Swap nav logo PNGs to extracted transparent X marks + resize (keepitil-radio.js handles this on load; this is a fallback)
(function(){
  function swapNavLogos(){
    document.querySelectorAll('a.nav-logo img, nav img').forEach(function(img){
      var src = img.getAttribute('src')||'';
      var m = src.match(/logo-(\w+)-nav\.png/i);
      if(!m) return;
      img.src = '/keepitil-x-' + m[1] + '.png';
      var st = img.getAttribute('style')||'';
      img.setAttribute('style', st.replace(/mix-blend-mode\s*:\s*\w+\s*;?/gi,''));
      img.style.mixBlendMode = '';
    });
  }
  if(document.readyState==='loading'){document.addEventListener('DOMContentLoaded',swapNavLogos);}
  else{swapNavLogos();}
})();
/* ── AI CHAT REMOVED (Founder 2026-12-13: "Remove that chat icon everywhere for AI chat. Including website.") ──
   The Echo floating button (#kilo-btn), its panel and window.KIL_CHAT_OPEN were defined here. They are gone
   from every page at once by removing them from this one file, which ~2,190 pages load. The blocks that
   remain (radio auto-load, nav logo swap, service-worker nudge) are not chat and keep working.
   Callers already degrade: support-main.js falls back to email when KIL_CHAT_OPEN is missing, and the radio
   bar's chat control is hidden by the shell. Restore from git history if chat ever comes back. */

/* ── KEEPITIL universal MOBILE nav: single-row logo + emoji categories (mobile only) ── */
(function(){
  function injectMobileNav(){return;
    try{ if(!window.matchMedia || !matchMedia('(max-width:768px)').matches) return; }catch(e){ return; }
    if(document.querySelector('.nav-links .nav-emoji')) return; /* homepage already has the emoji nav */
    var ul=document.querySelector('ul.nav-links')||document.querySelector('.nav-links');
    if(!ul) return;
    if(!document.getElementById('kil-mnav-css')){
      var st=document.createElement('style'); st.id='kil-mnav-css';
      st.textContent="@media(max-width:768px){"
        +".nav-hamburger{display:none!important;}.mobile-menu{display:none!important;}"
        +".nav-inner>a.nav-cta{display:none!important;}.nav-brand{display:none!important;}"
        +".nav-inner{flex-wrap:nowrap!important;gap:6px;align-items:center;padding:4px 6px;}"
        +".nav-logo{flex-shrink:0;}.nav-logo img{height:30px!important;}"
        +".nav-links{display:flex!important;flex:1 1 auto;min-width:0;justify-content:space-between;gap:1px;margin:0;padding:0;overflow-x:auto;scrollbar-width:none;list-style:none;}"
        +".nav-links::-webkit-scrollbar{display:none;}"
        +".nav-links li{flex:1 1 0;min-width:46px;list-style:none;}"
        +".nav-links a{display:flex!important;flex-direction:column;align-items:center;gap:2px;font-size:.46rem;letter-spacing:.01em;line-height:1;color:rgba(255,255,255,.85)!important;text-align:center;padding:2px 0;white-space:normal;}"
        +".kil-nav-ico{display:block;width:19px;height:19px;}"
        +".kil-nav-ico svg{width:100%;height:100%;display:block;stroke:currentColor;stroke-width:1.8;stroke-linecap:round;stroke-linejoin:round;fill:none;}"
        +"}";
      document.head.appendChild(st);
    }
    /* ── Original KEEPITIL monoline nav icons (drawn in-house, currentColor stroke) ── */
    var ICON={
      scene:'<path d="M4 13v-1a8 8 0 0 1 16 0v1"/><rect x="3" y="13" width="4" height="7" rx="1.5"/><rect x="17" y="13" width="4" height="7" rx="1.5"/>',
      culture:'<path d="M12 6c-1.8-1.2-4-1.6-6.5-1.4A1 1 0 0 0 4.5 5.6v11a1 1 0 0 0 1.1 1c2.3-.2 4.6.2 6.4 1.4 1.8-1.2 4.1-1.6 6.4-1.4a1 1 0 0 0 1.1-1v-11a1 1 0 0 0-1-1.1C16 4.4 13.8 4.8 12 6Z"/><path d="M12 6v12"/>',
      shop:'<path d="M6 8h12l-1 12H7L6 8Z"/><path d="M9 8V6a3 3 0 0 1 6 0v2"/>',
      login:'<path d="M15 4h3a1 1 0 0 1 1 1v14a1 1 0 0 1-1 1h-3"/><path d="M10 8l4 4-4 4"/><path d="M14 12H4"/>',
      grow:'<path d="M4 20V4M4 20h16"/><path d="M7 15l3-3 3 2 5-6"/><path d="M15 8h3v3"/>',
      artist:'<rect x="9" y="3" width="6" height="10" rx="3"/><path d="M6 11a6 6 0 0 0 12 0"/><path d="M12 17v3M9 20h6"/>',
      brand:'<path d="M4 4h7l9 9-7 7-9-9V4Z"/><circle cx="8" cy="8" r="1.3"/>',
      organizer:'<rect x="4" y="5" width="16" height="15" rx="2"/><path d="M4 9h16M8 3v4M16 3v4"/>',
      link:'<path d="M9 15l6-6"/><path d="M10 6l1-1a4 4 0 0 1 6 6l-1 1"/><path d="M14 18l-1 1a4 4 0 0 1-6-6l1-1"/>'
    };
    var map=[['/connect/','scene'],['/culture/','culture'],['amazon','shop'],['/apply','login'],['/signup','login'],['/grow','grow'],['/artist','artist'],['/brand','brand'],['/organizer','organizer']];
    function iconName(href){ href=(href||'').toLowerCase(); for(var i=0;i<map.length;i++){ if(href.indexOf(map[i][0])>-1) return map[i][1]; } return 'link'; }
    function makeIco(name){ var s=document.createElement('span'); s.className='kil-nav-ico'; s.setAttribute('aria-hidden','true'); s.innerHTML='<svg viewBox="0 0 24 24">'+(ICON[name]||ICON.link)+'</svg>'; return s; }
    /* Build ONE canonical mobile header on EVERY page: Culture · Scene · Login (logo = home) */
    if(ul.getAttribute('data-kil-mnav')) return;
    ul.setAttribute('data-kil-mnav','1');
    var CANON=[['/culture/','CULTURE','culture'],['/connect/','CONNECT','connect'],['/apply','LOGIN','login']];
    ul.innerHTML='';
    CANON.forEach(function(it){
      var li=document.createElement('li');
      var a=document.createElement('a'); a.href=it[0];
      a.appendChild(makeIco(it[2]));
      a.appendChild(document.createTextNode(it[1]));
      li.appendChild(a); ul.appendChild(li);
    });
  }
  if(document.readyState==='loading') document.addEventListener('DOMContentLoaded', injectMobileNav);
  else injectMobileNav();
})();

/* Nudge stale service workers to fetch the latest sw.js in the background.
   NO auto-reload: a controllerchange->location.reload() loops on mobile Safari
   (skipWaiting + claim re-fires controllerchange every load). The new SW simply
   takes over on the next natural navigation. */
(function(){
  try{
    if(!('serviceWorker' in navigator)) return;
    navigator.serviceWorker.getRegistrations().then(function(rs){
      rs.forEach(function(r){ try{ var u=r.update(); if(u&&u.catch) u.catch(function(){}); }catch(e){} });   /* update() REJECTS (InvalidStateError) when the worker is mid-install: try/catch cannot see a rejection (live sweep D17) */
    }).catch(function(){});
  }catch(e){}
})();
