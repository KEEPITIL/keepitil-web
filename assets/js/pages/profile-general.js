(function(){
'use strict';
/* General layer (FINAL-SETUP section 3): portfolio gallery (photos + video links) and collaboration-opportunity posts on a profile.
   Flag-gated (KIL_FLAGS.primeUi, default false): OFF = no request, no DOM. Stored in the existing profile_content table (kind 'portfolio' / 'collab'), same delete-then-insert pattern as profile_categories; no new table.
   Everyone sees the sections when they have items; only the profile's owner gets the editor. Plain listeners, no delegated actions. */
var SUPA_URL='https://ovmqtzjfpzrbzrlkxwgw.supabase.co', SUPA_KEY='eyJhbGciOiJIUzI1NiIsInR5cCI6IkpXVCJ9.eyJpc3MiOiJzdXBhYmFzZSIsInJlZiI6Im92bXF0empmcHpyYnpybGt4d2d3Iiwicm9sZSI6ImFub24iLCJpYXQiOjE3ODEyMDM5OTEsImV4cCI6MjA5Njc3OTk5MX0.rqFG5illhiePFOnqkKaA7nVSv_LWtJ95HHW1NVIo6CQ';
var MAX_PORT=12, MAX_COLLAB=5;
function esc(s){return String(s==null?'':s).replace(/&/g,'&amp;').replace(/</g,'&lt;').replace(/>/g,'&gt;').replace(/"/g,'&quot;').replace(/'/g,'&#39;');}
function httpsOk(u){return /^https:\/\/[^\s<>"']+$/i.test(String(u||''))&&String(u).length<=600;}
function cleanPort(list){return (Array.isArray(list)?list:[]).filter(function(i){return i&&(i.type==='photo'||i.type==='video')&&httpsOk(i.url);}).slice(0,MAX_PORT).map(function(i){return {type:i.type,url:String(i.url),title:String(i.title||'').slice(0,80)};});}
function cleanCollab(list){return (Array.isArray(list)?list:[]).filter(function(i){return i&&String(i.title||'').trim();}).slice(0,MAX_COLLAB).map(function(i){return {title:String(i.title).trim().slice(0,80),details:String(i.details||'').trim().slice(0,400),link:httpsOk(i.link)?String(i.link):''};});}
function viewHtml(port,collab){
  var h='';
  if(port.length){h+='<h3 style="margin:0 0 8px;font-size:1rem">Portfolio</h3><div style="display:grid;grid-template-columns:repeat(auto-fill,minmax(130px,1fr));gap:8px;margin:0 0 14px">';
    port.forEach(function(i){
      if(i.type==='photo') h+='<a href="'+esc(i.url)+'" target="_blank" rel="noopener noreferrer"><img src="'+esc(i.url)+'" alt="'+esc(i.title||'Portfolio photo')+'" loading="lazy" referrerpolicy="no-referrer" style="display:block;width:100%;aspect-ratio:1;object-fit:cover;border-radius:10px"></a>';
      else h+='<a href="'+esc(i.url)+'" target="_blank" rel="noopener noreferrer" style="display:flex;align-items:center;justify-content:center;aspect-ratio:1;border:1px solid rgba(255,255,255,.2);border-radius:10px;text-align:center;padding:8px;font-size:.85rem">&#9654; '+esc(i.title||'Watch video')+'</a>';
    }); h+='</div>';}
  if(collab.length){h+='<h3 style="margin:0 0 8px;font-size:1rem">Open for collaboration</h3>';
    collab.forEach(function(c){h+='<div style="border:1px solid rgba(255,255,255,.14);border-radius:10px;padding:10px;margin:0 0 8px"><b>'+esc(c.title)+'</b>'+(c.details?'<div style="margin-top:4px">'+esc(c.details)+'</div>':'')+(c.link?'<div style="margin-top:6px"><a href="'+esc(c.link)+'" target="_blank" rel="noopener noreferrer">Get in touch</a></div>':'')+'</div>';});}
  return h;
}
function start(){
  if(!(window.KIL_FLAGS&&window.KIL_FLAGS.primeUi)) return;
  var slug=(new URLSearchParams(location.search).get('slug')||'').toLowerCase().replace(/[^a-z0-9-]/g,''); if(!slug||!window.supabase) return;
  var sb=window.supabase.createClient(SUPA_URL,SUPA_KEY);
  var read=function(kind){return sb.from('profile_content').select('data').eq('profile_slug',slug).eq('kind',kind).limit(1).then(function(r){return (r&&r.data&&r.data[0]&&r.data[0].data)||null;});};
  Promise.all([read('portfolio'),read('collab'),sb.auth.getSession()]).then(function(a){
    var port=cleanPort(a[0]&&a[0].items), collab=cleanCollab(a[1]&&a[1].posts), uid=a[2]&&a[2].data&&a[2].data.session&&a[2].data.session.user&&a[2].data.session.user.id;
    if(!uid) return mount(sb,slug,port,collab,false,null);
    return sb.from('profile_owners').select('profile_slug').eq('profile_slug',slug).eq('owner_id',uid).limit(1).then(function(o){mount(sb,slug,port,collab,!!(o&&o.data&&o.data.length),uid);});
  }).catch(function(){});
}
function mount(sb,slug,port,collab,isOwner,uid){
  var anchor=document.getElementById('pfBio')||document.querySelector('.pf-cta'); if(!anchor||document.getElementById('kilGeneral')) return;
  if(!isOwner&&!port.length&&!collab.length) return;
  var box=document.createElement('div'); box.id='kilGeneral'; box.style.cssText='margin:12px 0;font-size:.9rem;line-height:1.5';
  anchor.parentNode.insertBefore(box,anchor.nextSibling);
  function paint(){
    box.innerHTML=viewHtml(port,collab)+(isOwner?'<button type="button" id="kilGenEdit" style="padding:10px 14px;border-radius:8px;font-weight:800">Edit portfolio and collaboration posts</button>':'');
    var b=document.getElementById('kilGenEdit'); if(b) b.addEventListener('click',function(){edit();});
  }
  function row(i,n){return '<div data-prow style="display:flex;gap:6px;margin:4px 0"><select data-t style="padding:8px"><option value="photo"'+(i.type==='photo'?' selected':'')+'>Photo</option><option value="video"'+(i.type==='video'?' selected':'')+'>Video link</option></select><input data-u type="url" placeholder="https://" value="'+esc(i.url||'')+'" maxlength="600" style="flex:1;min-width:0;padding:8px"><input data-ti type="text" placeholder="Title" value="'+esc(i.title||'')+'" maxlength="80" style="width:30%;min-width:0;padding:8px"></div>';}
  function crow(c){return '<fieldset data-crow style="border:1px solid rgba(255,255,255,.14);border-radius:10px;margin:6px 0;padding:8px"><input data-ct type="text" placeholder="What are you looking for?" value="'+esc(c.title||'')+'" maxlength="80" style="width:100%;margin:3px 0;padding:8px"><textarea data-cd rows="2" placeholder="Details" maxlength="400" style="width:100%;margin:3px 0;padding:8px">'+esc(c.details||'')+'</textarea><input data-cl type="url" placeholder="Contact link (https://, optional)" value="'+esc(c.link||'')+'" maxlength="600" style="width:100%;margin:3px 0;padding:8px"></fieldset>';}
  function edit(){
    var h='<h3 style="margin:0 0 6px;font-size:1rem">Portfolio (up to '+MAX_PORT+', secure https links)</h3><div id="kgP">';
    for(var i=0;i<MAX_PORT;i++) h+=row(port[i]||{type:'photo'});
    h+='</div><h3 style="margin:10px 0 6px;font-size:1rem">Collaboration posts (up to '+MAX_COLLAB+')</h3><div id="kgC">';
    for(var j=0;j<MAX_COLLAB;j++) h+=crow(collab[j]||{});
    h+='</div><button type="button" id="kgSave" style="padding:10px 14px;border-radius:8px;font-weight:800">Save</button> <button type="button" id="kgCancel" style="padding:10px 14px;border-radius:8px">Cancel</button> <span id="kgMsg" role="status"></span>';
    box.innerHTML=h;
    document.getElementById('kgCancel').addEventListener('click',paint);
    document.getElementById('kgSave').addEventListener('click',function(){
      var msg=document.getElementById('kgMsg'), bad=false;
      var np=[].map.call(box.querySelectorAll('[data-prow]'),function(r){return {type:r.querySelector('[data-t]').value,url:r.querySelector('[data-u]').value.trim(),title:r.querySelector('[data-ti]').value.trim()};}).filter(function(i){if(!i.url) return false; if(!httpsOk(i.url)){bad=true;} return true;});
      var nc=[].map.call(box.querySelectorAll('[data-crow]'),function(r){return {title:r.querySelector('[data-ct]').value,details:r.querySelector('[data-cd]').value,link:r.querySelector('[data-cl]').value.trim()};}).filter(function(c){if(c.link&&!httpsOk(c.link)) bad=true; return String(c.title).trim();});
      if(bad){msg.textContent='Links must start with https://'; return;}
      np=cleanPort(np); nc=cleanCollab(nc); msg.textContent='Saving.';
      var save=function(kind,data){return sb.from('profile_content').delete().eq('profile_slug',slug).eq('kind',kind).then(function(){return sb.from('profile_content').insert({profile_slug:slug,kind:kind,data:data,created_by:uid});});};
      save('portfolio',{items:np}).then(function(){return save('collab',{posts:nc});}).then(function(){port=np; collab=nc; paint();},function(){msg.textContent='Could not save. Please try again.';});
    });
  }
  paint();
}
window.KilGeneral={cleanPort:cleanPort,cleanCollab:cleanCollab};
if(document.readyState==='loading') document.addEventListener('DOMContentLoaded',start); else start();
})();
