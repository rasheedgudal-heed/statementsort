/* Anonymous funnel counts for Heedifi (see /privacy.html). Sends one tiny beacon per page view and per
   action: the site, the page path, the referring site's host name only (bucketed as search, social,
   referral and so on by the API), utm_source/utm_medium from this page's address, and the action
   with its tool or plan. No cookies, no identifiers: the API keeps only a count per day.
   Our own checks are left out: automated browsers never send, and opening any page once with ?qa=1
   marks that browser as internal (a single "heedifi_qa" flag in local storage; ?qa=0 removes it). */
(function(){
var API='https://heedifi-api.heedifi.workers.dev/e';
var me=document.currentScript,site=(me&&me.getAttribute('data-site'))||'';
var q;try{q=new URLSearchParams(location.search);}catch(e){q={get:function(){return null;}};}
var qa=false;
try{if(q.get('qa')==='1')localStorage.setItem('heedifi_qa','1');else if(q.get('qa')==='0')localStorage.removeItem('heedifi_qa');qa=localStorage.getItem('heedifi_qa')==='1';}catch(e){}
if(qa||navigator.webdriver){window.heedifiTrack=function(){};return;}
if(site!=='rr'&&site!=='ss'&&site!=='lab')return;
var medium=q.get('utm_medium'),source=q.get('utm_source');
function send(o){var body=JSON.stringify(o);
  try{
    if(navigator.sendBeacon&&navigator.sendBeacon(API,new Blob([body],{type:'text/plain'})))return;
    fetch(API,{method:'POST',body:body,credentials:'omit',keepalive:true,headers:{'Content-Type':'text/plain'}}).catch(function(){});
  }catch(e){}}
var sent={};
function track(event,detail,once){
  var k=event+'|'+(detail||'');if(once&&sent[k])return;sent[k]=1;
  send({site:site,event:event,detail:detail||'',utm_medium:medium?String(medium).slice(0,32):null});
}
window.heedifiTrack=track;
// Page view: path and the referring host only (never the full referring address)
var ref='';try{ref=document.referrer?new URL(document.referrer).hostname:'';}catch(e){}
send({site:site,event:'page_view',path:location.pathname.slice(0,100),ref:ref.slice(0,100),utm_source:source?String(source).slice(0,32):null,utm_medium:medium?String(medium).slice(0,32):null});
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
