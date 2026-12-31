/* Profile layout 2 (flag KIL_FLAGS.profileLayout2, default OFF; preview with ?layout=2): one centred column, large cover, big actions, event-first cards.
   Own styling only. It changes how the existing profile is arranged: no data, no copy, no new controls. */
(function(){
  'use strict';
  var on=!!(window.KIL_FLAGS&&window.KIL_FLAGS.profileLayout2===true)||/[?&]layout=2(?:&|$)/.test(location.search);
  if(!on) return;
  document.documentElement.classList.add('pf-l2');
  var css=[
    'html.pf-l2 #main{max-width:720px;margin-left:auto;margin-right:auto}',
    'html.pf-l2 .pf-cover{aspect-ratio:16/9;max-height:360px;overflow:hidden;border-radius:18px}',
    'html.pf-l2 .pf-cover img{width:100%;height:100%;object-fit:cover}',
    'html.pf-l2 .pf-head .pf-top{flex-direction:column;align-items:center!important;text-align:center;gap:10px!important}',
    'html.pf-l2 #pfAvatar{width:112px;height:112px;border-radius:50%;object-fit:cover;margin-top:-56px;border:4px solid var(--bg,#0b0b12)}',
    'html.pf-l2 .pf-idblock{align-items:center;width:100%}',
    'html.pf-l2 #pfStatsRow,html.pf-l2 .pf-bcrow{justify-content:center}',
    'html.pf-l2 .pf-bio,html.pf-l2 #pfAbout,html.pf-l2 #pfLinks{text-align:center;justify-content:center}',
    'html.pf-l2 .pf-cta{display:flex;flex-wrap:wrap;gap:10px;justify-content:center}',
    'html.pf-l2 .pf-cta .pf-btn:not(.icon){flex:1 1 140px;min-height:46px;border-radius:999px}',
    'html.pf-l2 .pf-panel .pf-grid{grid-template-columns:1fr;gap:14px}'
  ].join('');
  var s=document.createElement('style'); s.id='pf-l2-css'; s.textContent=css; document.head.appendChild(s);
})();
