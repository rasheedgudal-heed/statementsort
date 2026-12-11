/* Anonymous funnel counts for Heedifi (see /privacy.html). Sends one tiny beacon per action with
   the site, the action, the tool or plan, and utm_medium from this page's address. No cookies, no
   storage, no identifiers: the API keeps only a count per day. */
(function(){
var API='https://heedifi-api.heedifi.workers.dev/e';
var me=document.currentScript,site=(me&&me.getAttribute('data-site'))||'';
if(site!=='rr'&&site!=='ss')return;
var medium=null;try{medium=new URLSearchParams(location.search).get('utm_medium');}catch(e){}
var sent={};
function track(event,detail,once){
  var k=event+'|'+(detail||'');if(once&&sent[k])return;sent[k]=1;
  var body=JSON.stringify({site:site,event:event,detail:detail||'',utm_medium:medium?String(medium).slice(0,32):null});
  try{
    if(navigator.sendBeacon&&navigator.sendBeacon(API,new Blob([body],{type:'text/plain'})))return;
    fetch(API,{method:'POST',body:body,credentials:'omit',keepalive:true,headers:{'Content-Type':'text/plain'}}).catch(function(){});
  }catch(e){}
}
window.heedifiTrack=track;
// Tools
var region=document.getElementById('region-pick');
if(region)region.addEventListener('change',function(){if(region.value!=='')track('tool_used','deadlines',true);});
document.addEventListener('click',function(ev){
  var t=ev.target&&ev.target.closest?ev.target.closest('#go,#ics,a.paylink'):null;if(!t)return;
  if(t.id==='go')track('tool_used','reminders',true);
  else if(t.id==='ics')track('ics_downloaded','reminders',false);
  else track('checkout_clicked',t.getAttribute('data-plan')||'',false);
},true);
// Pricing seen (once per page view)
var pricing=document.getElementById('pricing');
if(pricing&&'IntersectionObserver' in window){
  var io=new IntersectionObserver(function(es){es.forEach(function(e){if(e.isIntersecting){track('pricing_viewed','',true);io.disconnect();}});},{threshold:0.5});
  io.observe(pricing);
}
// Waitlist: a valid submit
document.addEventListener('submit',function(ev){var f=ev.target;if(f&&f.classList&&f.classList.contains('wl')&&f.checkValidity())track('waitlist_submitted','',true);},true);
})();
