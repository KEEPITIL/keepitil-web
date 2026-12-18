/* KEEPITIL 404.html: inline script "reveal" moved verbatim to an external file (CSP: no executable inline script). */
/* only reveal the 404 message if the router didn't redirect */
/* exactly one main landmark: the revealed box gets role=main (FMW bookmarks are redirected by the router and never reach this) */
if(document.documentElement.getAttribute('data-nomatch')){ var box=document.getElementById('fourohfour'); box.setAttribute('role','main'); box.style.display='flex'; }
