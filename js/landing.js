// Moved out of inline <script> blocks so the pages can use a strict Content-Security-Policy.
(function(){try{
var q=new URLSearchParams(location.search);
var s=(q.get('utm_source')||q.get('ref')||'direct'),c=(q.get('utm_campaign')||'');
var f=document.getElementById('wl-source');if(f){f.value=s+(c?':'+c:'');}
}catch(e){}})();

(function(){var f=document.querySelector('form.wl');if(!f)return;
var E={email:'entry.1881469925',product:'entry.1201429447',source:'entry.1493135998',consent:'entry.478240074'},D='entry.1135233700';
f.addEventListener('submit',function(ev){ev.preventDefault();if(!f.reportValidity())return;
var fd=new FormData(f),o=new FormData(),det=[];
fd.forEach(function(v,k){if(E[k])o.append(E[k],v);else if(v)det.push(k+': '+v);});
o.append(D,det.join('; '));var b=f.querySelector('button');if(b){b.disabled=true;b.textContent='Sending…';}
fetch(f.action,{method:'POST',mode:'no-cors',body:o}).then(function(){f.innerHTML='<p role="status"><strong>You\'re on the list.</strong> We\'ll email you before launch. You can unsubscribe at any time.</p>';})
.catch(function(){if(b){b.disabled=false;b.textContent='Try again';}});});})();

/* Pre-order checkout: ask our API for a checkout link; on any error or after 4 seconds, use the
   static Revolut payment link in the button's href (which also works with JavaScript off). */
(function(){
var API_BASE='https://heedifi-api.REPLACE.workers.dev'; // PLACEHOLDER API_BASE: set before deploy (see README.md)
var PRODUCT='ss',TIMEOUT_MS=4000;
if(!window.fetch||!window.AbortController||!window.URLSearchParams)return;
function utm(q,k){var v=q.get(k);return v?v.slice(0,100):null;}
function start(a){
var fallback=a.href,label=a.textContent,done=false,ctl=new AbortController(),q=new URLSearchParams(location.search);
function go(u){if(done)return;done=true;clearTimeout(t);location.href=u;}
var t=setTimeout(function(){ctl.abort();go(fallback);},TIMEOUT_MS);
a.setAttribute('aria-busy','true');a.setAttribute('aria-disabled','true');a.dataset.label=label;a.textContent='Opening secure checkout\u2026';
fetch(API_BASE+'/checkout',{method:'POST',headers:{'Content-Type':'application/json'},credentials:'omit',signal:ctl.signal,
body:JSON.stringify({product:PRODUCT,utm_source:utm(q,'utm_source'),utm_medium:utm(q,'utm_medium'),utm_campaign:utm(q,'utm_campaign')})})
.then(function(r){if(!r.ok)throw new Error('HTTP '+r.status);return r.json();})
.then(function(d){var u=new URL(d&&d.checkout_url);if(u.protocol!=='https:')throw new Error('bad url');go(u.href);})
.catch(function(){go(fallback);});
}
var links=document.querySelectorAll('a.paylink');
Array.prototype.forEach.call(links,function(a){a.addEventListener('click',function(ev){
if(ev.button!==0||ev.metaKey||ev.ctrlKey||ev.shiftKey||ev.altKey)return;
ev.preventDefault();if(a.getAttribute('aria-busy')!=='true')start(a);});});
// Reset buttons if the visitor comes back with the browser's Back button.
window.addEventListener('pageshow',function(){Array.prototype.forEach.call(links,function(a){
if(a.dataset.label){a.textContent=a.dataset.label;a.removeAttribute('aria-busy');a.removeAttribute('aria-disabled');}});});
})();
