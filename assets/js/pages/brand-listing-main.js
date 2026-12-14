/* KEEPITIL brand-listing.html: a brand's page. Free listing (basic info, admin-managed) for everyone; contact goes to the brand's own routing
 * (email, else phone, else hidden); claim + owner panel only when LISTING_CONTROLS is true (flag ships false until the DB draft is applied).
 * Everything is drawn with textContent / setAttribute: no data is ever put through innerHTML. Content rules are enforced in the DB and by admin. */
var SUPA_URL='https://ovmqtzjfpzrbzrlkxwgw.supabase.co';
var SUPA_KEY='eyJhbGciOiJIUzI1NiIsInR5cCI6IkpXVCJ9.eyJpc3MiOiJzdXBhYmFzZSIsInJlZiI6Im92bXF0empmcHpyYnpybGt4d2d3Iiwicm9sZSI6ImFub24iLCJpYXQiOjE3ODEyMDM5OTEsImV4cCI6MjA5Njc3OTk5MX0.rqFG5illhiePFOnqkKaA7nVSv_LWtJ95HHW1NVIo6CQ';
var SB=window.supabase?supabase.createClient(SUPA_URL,SUPA_KEY):null;
var LISTING_CONTROLS=false;
function $(id){return document.getElementById(id);}
function mk(tag,cls,text){var n=document.createElement(tag); if(cls) n.className=cls; if(text!=null) n.textContent=text; return n;}
function safeUrl(u){ return /^https:\/\//i.test(String(u||''))?String(u):''; }
var B=null, SLUG='';
function nf(){
  var el=$('loading');
  if(window.KIL_NOT_FOUND) window.KIL_NOT_FOUND({ what:'brand', heading:'That brand isn’t here', body:'It may have been removed, or the link may be wrong.', into:'#loading', links:[['/connect/?kind=brand','Brands'],['/connect/','Connect'],['/','Explore events']] });
  else if(el){ el.textContent='This brand is not available.'; }
}
function drawContact(b){
  var box=$('bContactBox'); box.textContent='';
  var m=b.contact_mode;
  if(m==='phone'&&b.phone){
    box.appendChild(mk('p',null,'This brand takes enquiries by phone.'));
    var a=mk('a','btn prim','Call '+b.phone); a.href='tel:'+String(b.phone).replace(/[^\d+]/g,''); box.appendChild(a); return;
  }
  if(m!=='email'){ var s=$('bContact'); if(s&&s.parentNode) s.parentNode.removeChild(s); return; }
  var f={};
  [['name','Your name','text'],['email','Your email','email'],['phone','Phone (optional)','tel']].forEach(function(r){
    var l=mk('label',null,r[1]); l.setAttribute('for','b_'+r[0]); var i=mk('input'); i.id='b_'+r[0]; i.type=r[2]; f[r[0]]=i; box.appendChild(l); box.appendChild(i);
  });
  var lm=mk('label',null,'Message'); lm.setAttribute('for','b_msg'); var ta=mk('textarea'); ta.id='b_msg'; ta.maxLength=3000; box.appendChild(lm); box.appendChild(ta);
  var out=mk('div','msg'); var btn=mk('button','submit','Send message'); btn.type='button'; box.appendChild(btn); box.appendChild(out);
  btn.addEventListener('click',function(){
    out.className='msg'; out.textContent='';
    if(!f.name.value.trim()||!f.email.value.trim()||!ta.value.trim()){ out.className='msg err'; out.textContent='Name, email and a message are required.'; return; }
    btn.disabled=true; btn.textContent='Sending…';
    Promise.resolve(SB.rpc('submit_brand_request',{p_slug:b.slug,p_name:f.name.value.trim(),p_email:f.email.value.trim(),p_phone:f.phone.value.trim()||null,p_message:ta.value.trim()})).then(function(r){
      if(r&&r.error) throw r.error; out.className='msg ok'; out.textContent='Sent ✓ '+b.name+' will reply by email.'; ta.value='';
    }).catch(function(e){ out.className='msg err'; out.textContent='Could not send: '+(e&&e.message||e); }).then(function(){ btn.disabled=false; btn.textContent='Send message'; });
  });
}
function render(b){
  B=b; document.title=b.name+' — KEEPITIL';
  $('vName').textContent=b.name; $('vTag').textContent=b.tagline||''; $('vLoc').textContent=b.city||'';
  var cu=safeUrl(b.cover_url); if(cu){ var im=mk('img'); im.src=cu; im.alt=b.name; im.setAttribute('data-fb','hide'); $('vCover').appendChild(im); }
  var soc=b.socials||{}, so=$('vSocial');
  [['website','Website'],['instagram','Instagram'],['tiktok','TikTok']].forEach(function(p){ var u=soc[p[0]]; if(!u) return; if(p[0]!=='website'&&!/^https?:/i.test(u)) u='https://'+p[0]+'.com/'+String(u).replace(/^@/,''); u=safeUrl(u); if(!u) return; var a=mk('a',null,p[1]); a.href=u; a.target='_blank'; a.rel='noopener noreferrer'; so.appendChild(a); });
  if(b.about) $('vAbout').textContent=b.about; else $('vAboutSec').remove();
  var cats=b.categories||[]; if(cats.length) cats.forEach(function(c){ $('vCats').appendChild(mk('span','chip',c)); }); else $('vCatSec').remove();
  var g=(b.gallery||[]).filter(function(x){return x&&safeUrl(x.url);}); if(g.length) g.forEach(function(x){ var i=mk('img'); i.src=x.url; i.alt=b.name; i.loading='lazy'; i.setAttribute('data-fb','hide'); $('vGallery').appendChild(i); }); else $('vGalSec').remove();
  drawContact(b);
  var cl=$('vClaim');
  if(LISTING_CONTROLS&&window.KilVenueListing){
    var a=mk('a',null,'Own this brand? Claim this page'); a.href='#'; a.addEventListener('click',function(e){ e.preventDefault(); KilVenueListing.openClaim(b,{SB:SB,doc:document,kind:'brand',fnBase:SUPA_URL+'/functions/v1'}); }); cl.appendChild(a);
  }
  $('loading').style.display='none'; $('vBody').style.display='block';
  if(LISTING_CONTROLS&&window.KilVenueOwner) KilVenueOwner.mount(b,{SB:SB,doc:document,supaUrl:SUPA_URL,kind:'brand'});
}
SLUG=new URLSearchParams(location.search).get('b')||'';
if(!SB||!SLUG) nf();
else Promise.resolve(SB.rpc('get_brand',{p_slug:SLUG})).then(function(r){ var b=r&&r.data&&r.data[0]; if(b) render(b); else nf(); }).catch(nf);
