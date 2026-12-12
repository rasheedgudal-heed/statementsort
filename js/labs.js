// Heedifi labs: shared script for the test pages under /labs/. No inline scripts (strict CSP).
// Free tools run entirely in the browser: nothing you type is sent anywhere.
// Waitlist: POST {API}/waitlist with the lab's product id; if the API can't be reached or refuses,
// the same answers go to the Google Form. Checkout buttons ask the API for a link and fall back to href.
(function(){
'use strict';
var API='https://heedifi-api.heedifi.workers.dev';
var FORM_E={email:'entry.1881469925',product:'entry.1201429447',source:'entry.1493135998',consent:'entry.478240074'},FORM_D='entry.1135233700';
var LAB=document.body.getAttribute('data-lab')||'';
var q;try{q=new URLSearchParams(location.search);}catch(e){q={get:function(){return null;}};}
function $(id){return document.getElementById(id);}
function track(ev,detail){try{if(window.heedifiTrack)window.heedifiTrack(ev,(LAB+(detail?':'+detail:'')).slice(0,40));}catch(e){}}

// Source tag for the waitlist
(function(){var s=(q.get('utm_source')||q.get('ref')||'direct'),c=(q.get('utm_campaign')||'');var f=$('wl-source');if(f)f.value=s+(c?':'+c:'');})();

// ---------- dates ----------
var MONTHS=['January','February','March','April','May','June','July','August','September','October','November','December'];
function parseDate(v){var m=/^(\d{4})-(\d{2})-(\d{2})$/.exec(v||'');if(!m)return null;var d=new Date(Date.UTC(+m[1],+m[2]-1,+m[3]));return isNaN(d)?null:d;}
function fmt(d){return d.getUTCDate()+' '+MONTHS[d.getUTCMonth()]+' '+d.getUTCFullYear();}
function today(){var n=new Date();return new Date(Date.UTC(n.getFullYear(),n.getMonth(),n.getDate()));}
function addDays(d,n){return new Date(d.getTime()+n*86400000);}
function lastDayOfMonth(y,m){return new Date(Date.UTC(y,m+1,0));}
// Add months; if the day doesn't exist in the target month, use that month's last day.
function addMonths(d,n){var y=d.getUTCFullYear(),m=d.getUTCMonth()+n,day=d.getUTCDate();var last=lastDayOfMonth(y,m).getUTCDate();return new Date(Date.UTC(y,m,Math.min(day,last)));}
function daysBetween(a,b){return Math.round((b-a)/86400000);}
function rel(d){var n=daysBetween(today(),d);if(n<0)return Math.abs(n)+' days ago';if(n===0)return 'today';return 'in '+n+' day'+(n===1?'':'s');}
function esc(s){return String(s).replace(/[&<>"']/g,function(c){return {'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[c];});}
function ics(events,name){
  function d8(d){return d.getUTCFullYear()+String(d.getUTCMonth()+1).padStart(2,'0')+String(d.getUTCDate()).padStart(2,'0');}
  var stamp=new Date().toISOString().replace(/[-:]/g,'').replace(/\.\d+Z$/,'Z');
  var L=['BEGIN:VCALENDAR','VERSION:2.0','PRODID:-//Heedifi Ltd//Labs//EN','CALSCALE:GREGORIAN'];
  events.forEach(function(e,i){L.push('BEGIN:VEVENT','UID:'+stamp+'-'+i+'@heedifi.com','DTSTAMP:'+stamp,'DTSTART;VALUE=DATE:'+d8(e.date),'DTEND;VALUE=DATE:'+d8(addDays(e.date,1)),'SUMMARY:'+e.title.replace(/[,;]/g,' '),'DESCRIPTION:'+(e.desc||'').replace(/[,;]/g,' '),'BEGIN:VALARM','TRIGGER:-P14D','ACTION:DISPLAY','DESCRIPTION:'+e.title.replace(/[,;]/g,' '),'END:VALARM','END:VEVENT');});
  L.push('END:VCALENDAR');
  var a=document.createElement('a');a.href=URL.createObjectURL(new Blob([L.join('\r\n')],{type:'text/calendar'}));a.download=name;document.body.appendChild(a);a.click();setTimeout(function(){URL.revokeObjectURL(a.href);a.remove();},500);
}
function show(el,html){el.innerHTML=html;el.hidden=false;el.focus&&el.focus();}

// ---------- Tool 1: notice period / auto-renewal calculator (contract radar) ----------
(function(){var f=$('notice-form');if(!f)return;var out=$('notice-out'),last=null;
f.addEventListener('submit',function(ev){ev.preventDefault();
  var r=parseDate($('n-renew').value),n=parseInt($('n-num').value,10),u=$('n-unit').value,name=($('n-name').value||'This contract').trim().slice(0,80);
  if(!r||!(n>=0)||n>3650){show(out,'<p class="t-warn">Enter the renewal date and a notice period.</p>');return;}
  var deadline=u==='months'?addMonths(r,-n):addDays(r,-n);
  var left=daysBetween(today(),deadline);
  var status=left<0?'<p class="t-bad"><strong>The notice deadline has passed.</strong> Check the contract: some let you give notice for the following term only.</p>'
    :left<=30?'<p class="t-warn"><strong>Act now:</strong> only '+left+' day'+(left===1?'':'s')+' left to give notice.</p>'
    :'<p class="t-ok">You have '+left+' days to decide.</p>';
  last={name:name,deadline:deadline,renew:r};
  show(out,'<p class="t-big">Give notice by <strong>'+fmt(deadline)+'</strong></p><p>'+esc(name)+' renews on '+fmt(r)+' ('+rel(r)+'). Notice period: '+n+' '+u+'.</p>'+status+
  '<p class="t-small">Many contracts need notice to arrive <em>before</em> this date, in writing. Check the exact wording.</p><button type="button" class="btn btn-secondary" id="notice-ics">Add a reminder to my calendar</button>');
  track('tool_used','notice');
});
document.addEventListener('click',function(ev){if(ev.target&&ev.target.id==='notice-ics'&&last){ics([{date:last.deadline,title:'Notice deadline: '+last.name,desc:'Renews '+fmt(last.renew)+'. Reminder from Heedifi Contract Expiry Radar.'}],'notice-deadline.ics');track('ics_downloaded','notice');}});
})();

// ---------- Tool 2: company filing deadlines (director alerts) ----------
// Rules (GOV.UK, private limited companies): first accounts are due 21 months after incorporation;
// later accounts 9 months after the end of the accounting period (accounting reference date).
// The first accounting reference date is the last day of the month in which the first anniversary
// of incorporation falls. Confirmation statement: at least once every 12 months, due within 14 days
// of the end of the review period (12 months from incorporation or from the last statement's date).
(function(){var f=$('co-form');if(!f)return;var out=$('co-out'),evs=null;
f.addEventListener('submit',function(ev){ev.preventDefault();
  var inc=parseDate($('co-inc').value),lastCs=parseDate($('co-cs').value),ard=parseDate($('co-ard').value),name=($('co-name').value||'Your company').trim().slice(0,80);
  if(!inc){show(out,'<p class="t-warn">Enter the incorporation date (it is on the company\'s Companies House page).</p>');return;}
  var t=today(),rows=[];
  // Accounts
  var firstArd=lastDayOfMonth(inc.getUTCFullYear()+1,inc.getUTCMonth());
  var acctPeriodEnd=ard,acctDue;
  // Without a supplied ARD, step forward a year at a time from the first ARD until the due date is today or later.
  if(!ard){acctPeriodEnd=firstArd;for(var i=0;i<60;i++){var due=(i===0)?addMonths(inc,21):lastDayOfMonth(acctPeriodEnd.getUTCFullYear(),acctPeriodEnd.getUTCMonth()+9);if(due>=t)break;acctPeriodEnd=lastDayOfMonth(acctPeriodEnd.getUTCFullYear()+1,acctPeriodEnd.getUTCMonth());}}
  var isFirst=(acctPeriodEnd.getTime()===firstArd.getTime());
  acctDue=isFirst?addMonths(inc,21):addMonths(acctPeriodEnd,9);
  if(!isFirst&&acctPeriodEnd.getUTCDate()===lastDayOfMonth(acctPeriodEnd.getUTCFullYear(),acctPeriodEnd.getUTCMonth()).getUTCDate())acctDue=lastDayOfMonth(acctDue.getUTCFullYear(),acctDue.getUTCMonth());
  rows.push({what:'Annual accounts'+(isFirst?' (first accounts)':''),detail:'For the period ending '+fmt(acctPeriodEnd),date:acctDue});
  // Confirmation statement
  var base=lastCs||inc,reviewEnd=addMonths(base,12);
  if(!lastCs){for(var j=0;j<60;j++){if(addDays(reviewEnd,14)>=t)break;reviewEnd=addMonths(reviewEnd,12);}}
  var csDue=addDays(reviewEnd,14);
  rows.push({what:'Confirmation statement',detail:'Review period ends '+fmt(reviewEnd),date:csDue});
  rows.sort(function(a,b){return a.date-b.date;});
  evs=rows.map(function(r){return {date:r.date,title:r.what+' due: '+name,desc:r.detail+'. Check on Companies House. Reminder from Heedifi.'};});
  var html='<p class="t-big">'+esc(name)+': next filing deadlines</p><table class="t-table"><thead><tr><th>Filing</th><th>Due by</th><th>When</th></tr></thead><tbody>';
  rows.forEach(function(r){var left=daysBetween(t,r.date);html+='<tr><td>'+r.what+'<br><span class="t-small">'+r.detail+'</span></td><td><strong>'+fmt(r.date)+'</strong></td><td class="'+(left<0?'t-bad':left<=30?'t-warn':'t-ok')+'">'+rel(r.date)+'</td></tr>';});
  html+='</tbody></table><p class="t-small">Estimated from the dates you entered using the standard rules for private limited companies. If the company changed its accounting reference date, or filed early, your dates differ: the company\'s Companies House page shows the official due dates. Late accounts get an automatic penalty from £150.</p><button type="button" class="btn btn-secondary" id="co-ics">Add these to my calendar</button>';
  show(out,html);track('tool_used','co-deadlines');
});
document.addEventListener('click',function(ev){if(ev.target&&ev.target.id==='co-ics'&&evs){ics(evs,'company-deadlines.ics');track('ics_downloaded','co-deadlines');}});
})();

// ---------- Tool 3: CV / LinkedIn headline checker ----------
(function(){var f=$('cv-form');if(!f)return;var out=$('cv-out');
var CLICHES=['hard-working','hardworking','team player','results-driven','results driven','passionate','motivated','go-getter','detail-oriented','detail oriented','self-starter','dynamic','synergy','guru','ninja','rockstar','thought leader','looking for opportunities','seeking new opportunities','open to work','unemployed','aspiring'];
var VALUE=/\b(help|helping|helped|grow|growing|cut|cutting|save|saving|build|building|deliver|delivering|lead|leading|scale|scaling|launch|launched|reduce|reducing|increase|increasing|turn|turning)\b/i;
f.addEventListener('submit',function(ev){ev.preventDefault();
  var h=($('cv-h').value||'').trim(),role=($('cv-role').value||'').trim();
  if(h.length<3){show(out,'<p class="t-warn">Paste your headline first.</p>');return;}
  var checks=[],score=0,lower=h.toLowerCase();
  function add(ok,pts,good,bad){if(ok)score+=pts;checks.push('<li class="'+(ok?'t-ok':'t-warn')+'">'+(ok?'&#10003; ':'&#9888; ')+(ok?good:bad)+'</li>');}
  add(h.length>=40&&h.length<=220,20,'Good length ('+h.length+' characters). LinkedIn allows up to 220.',h.length<40?'Too short ('+h.length+' characters). Recruiters search headlines: use more of the 220 characters.':'Too long ('+h.length+' characters). LinkedIn cuts headlines at 220.');
  add(!role||lower.indexOf(role.toLowerCase())>=0,20,role?'Includes the job title you want ("'+esc(role)+'"), so you show up in recruiter searches.':'Tip: enter your target job title to check you include it.','Doesn\'t include "'+esc(role)+'". Recruiters search by job title, so put it near the start.');
  add(/\d/.test(h),15,'Has a number. Specific results stand out.','No numbers. Add one specific result, such as "cut costs 18%" or "10 years in fintech".');
  var found=CLICHES.filter(function(c){return lower.indexOf(c)>=0;});
  add(found.length===0,20,'No overused buzzwords.','Overused words: '+found.map(esc).join(', ')+'. Swap them for what you actually do.');
  add(VALUE.test(h),15,'Says what you deliver, not just what you are.','Says what you are, not what you deliver. Try "helping [who] [achieve what]".');
  add(/[|·•–-]|\bat\b/.test(h),10,'Easy to scan.','Hard to scan. Split it into 2 or 3 parts with " | ".');
  var grade=score>=85?'Strong':score>=60?'Good, with quick wins':'Needs work';
  show(out,'<p class="t-big">Score: <strong>'+score+'/100</strong> ('+grade+')</p><ul class="t-list">'+checks.join('')+'</ul><p class="t-small">A quick rule-based check, run in your browser. It doesn\'t store or send your headline.</p>');
  track('tool_used','cv-headline');
});
})();

// ---------- Waitlist ----------
(function(){var forms=document.querySelectorAll('form.wl');
function say(f,html){var p=document.createElement('p');p.setAttribute('role','status');p.innerHTML=html;f.innerHTML='';f.appendChild(p);}
function viaForm(f,fd){var o=new FormData(),det=[];fd.forEach(function(v,k){if(FORM_E[k])o.append(FORM_E[k],v);else if(v)det.push(k+': '+v);});o.append(FORM_D,det.join('; '));
  return fetch(f.action,{method:'POST',mode:'no-cors',body:o}).then(function(){say(f,'<strong>You\'re on the list.</strong> We\'ll email you before launch. You can unsubscribe at any time.');});}
Array.prototype.forEach.call(forms,function(f){f.addEventListener('submit',function(ev){ev.preventDefault();if(!f.reportValidity())return;
  var fd=new FormData(f),b=f.querySelector('button[type=submit]'),err=f.querySelector('.wl-error');
  if(b){b.disabled=true;b.dataset.label=b.textContent;b.textContent='Sending…';}
  function again(m){if(b){b.disabled=false;b.textContent=b.dataset.label||'Try again';}if(err)err.textContent=m||'';}
  track('waitlist_submitted','');
  var body={consent:fd.get('consent')==='yes'};fd.forEach(function(v,k){if(k!=='consent'&&v)body[k]=String(v);});
  if(!window.fetch||!window.AbortController){viaForm(f,fd).catch(function(){again('Something went wrong. Please try again.');});return;}
  var ctl=new AbortController(),t=setTimeout(function(){ctl.abort();},6000);
  fetch(API+'/waitlist',{method:'POST',headers:{'Content-Type':'application/json'},credentials:'omit',signal:ctl.signal,body:JSON.stringify(body)})
  .then(function(r){clearTimeout(t);if(r.ok){say(f,'<strong>Nearly done: check your inbox.</strong> We\'ve emailed you a link to confirm. You\'re only on the list once you confirm.');return;}
    if(r.status===429){again('Too many sign-ups from here. Please wait a few minutes and try again.');return;}throw new Error('HTTP '+r.status);})
  .catch(function(){clearTimeout(t);viaForm(f,fd).catch(function(){again('Something went wrong. Please try again.');});});
});});})();

// ---------- Pre-order checkout ----------
(function(){if(!window.fetch||!window.AbortController)return;
var links=document.querySelectorAll('a.paylink');
function start(a){var fb=a.href,done=false,ctl=new AbortController();
  function go(u){if(done)return;done=true;clearTimeout(t);location.href=u;}
  var t=setTimeout(function(){ctl.abort();go(fb);},4000);a.dataset.label=a.textContent;a.textContent='Opening secure checkout…';a.setAttribute('aria-busy','true');
  track('checkout_clicked',a.dataset.plan||'');
  fetch(API+'/checkout',{method:'POST',headers:{'Content-Type':'application/json'},credentials:'omit',signal:ctl.signal,body:JSON.stringify({product:'lab',plan:a.dataset.plan||'',utm_source:q.get('utm_source'),utm_medium:q.get('utm_medium'),utm_campaign:q.get('utm_campaign')})})
  .then(function(r){if(!r.ok)throw new Error('HTTP '+r.status);return r.json();})
  .then(function(d){var u=new URL(d&&d.checkout_url);if(u.protocol!=='https:')throw new Error('bad url');go(u.href);})
  .catch(function(){go(fb);});}
Array.prototype.forEach.call(links,function(a){a.addEventListener('click',function(ev){if(ev.button!==0||ev.metaKey||ev.ctrlKey||ev.shiftKey||ev.altKey)return;ev.preventDefault();if(a.getAttribute('aria-busy')!=='true')start(a);});});
window.addEventListener('pageshow',function(){Array.prototype.forEach.call(links,function(a){if(a.dataset.label){a.textContent=a.dataset.label;a.removeAttribute('aria-busy');}});});
})();
})();
