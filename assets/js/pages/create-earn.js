/* CREATE: the EARN partner rail (moved from /earn/, Joe's structure ruling 2026-12-07).
   Same paint as the old Earn page: the shell's one sponsor catalog (KIL_SPONSORS) draws the partner
   cards in the approved order, and the static Kit and Shop slides are re-appended after them so a
   repaint cannot drop them. A partner that is not active simply does not render. */
(function(){
  var grid=document.getElementById('affGrid'); if(!grid) return;
  var KEEP_SLIDES=['kitAffiliate','earnShopCard'].map(function(id){ return document.getElementById(id); })
    .filter(Boolean);
  var ORDER=['freecash','distrokid','posh','amazon','keepitil-store'];
  /* The shell is deferred and this script is not, so KIL_SPONSORS may not exist on the first run. */
  function paintPartners(){
    if(!window.KIL_SPONSORS) return false;
    grid.innerHTML = ORDER.map(function(id){
      var sp = window.KIL_SPONSORS.byId(id);
      if(!sp || !sp.active || !sp.href) return '';
      return window.KIL_SPONSORS.card(0, 'aff-card', {
        sponsor: sp,
        placement: 'create_earn_rail',
        sizes: '(max-width:860px) 220px, 240px'
      });
    }).join('');
    KEEP_SLIDES.forEach(function(n){ grid.appendChild(n); });
    if(window.KIL_SPONSORS.refreshImpressions) window.KIL_SPONSORS.refreshImpressions();
    return true;
  }
  document.addEventListener('kil:sponsors-updated', paintPartners);
  if(!paintPartners()){
    var tries=0;
    var t=setInterval(function(){ if(paintPartners() || ++tries>40) clearInterval(t); }, 150);
    window.addEventListener('load', paintPartners);
  }
})();
