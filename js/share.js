/* Share loop for the free tools: "email this to my accountant / letting agent", copy link, and (on
   pages with a deadline table) an embed snippet with a credit link. Nothing is sent anywhere by this
   script: mailto opens the visitor's own email app. Counts (no details) go through js/funnel.js.
   Markup: <div class="share" data-tool="deadlines" data-title="..." data-who="accountant|letting agent"
   data-embed="/embed/deadlines/" data-embed-title="..." data-embed-height="560"></div> */
(function(){
var boxes=document.querySelectorAll('.share[data-tool]');if(!boxes.length)return;
function track(e,t){if(window.heedifiTrack)window.heedifiTrack(e,t,false);}
function el(tag,cls,text){var e=document.createElement(tag);if(cls)e.className=cls;if(text)e.textContent=text;return e;}
Array.prototype.forEach.call(boxes,function(box){
var tool=box.getAttribute('data-tool'),title=box.getAttribute('data-title')||document.title;
var base=location.origin+location.pathname;
var url=base+'?utm_source=share&utm_medium=direct&utm_campaign='+encodeURIComponent(tool);
var who=(box.getAttribute('data-who')||'accountant').split('|');
var h=el('p','share-h','Useful for someone else?');box.appendChild(h);
var row=el('div','share-row');box.appendChild(row);
who.forEach(function(w){
var a=el('a','btn btn-secondary btn-sm','Email this to my '+w);
a.href='mailto:?subject='+encodeURIComponent(title)+'&body='+encodeURIComponent('Hi,\n\nI found this and thought it would be useful: '+title+'.\n\n'+url+'\n\nIt\'s free and nothing is stored.\n');
a.addEventListener('click',function(){track('share_email',tool);});
row.appendChild(a);});
var c=el('button','btn btn-secondary btn-sm','Copy link');c.type='button';row.appendChild(c);
var st=el('span','share-status');st.setAttribute('role','status');row.appendChild(st);
function copied(ok,what){st.textContent=ok?what+' copied':'Press Ctrl+C (or Cmd+C) to copy';}
function copy(text,sel,what){
if(navigator.clipboard&&navigator.clipboard.writeText){navigator.clipboard.writeText(text).then(function(){copied(true,what);},function(){if(sel)sel();copied(false);});}
else{if(sel)sel();var ok=false;try{ok=document.execCommand('copy');}catch(e){}copied(ok,what);}}
c.addEventListener('click',function(){copy(url,null,'Link');track('share_copy',tool);});
var src=box.getAttribute('data-embed');
if(src){
var b=el('button','linkbtn','Add this table to your website');b.type='button';b.setAttribute('aria-expanded','false');
var p=el('p','share-embed-toggle');p.appendChild(b);box.appendChild(p);
var wrap=el('div','share-embed');wrap.hidden=true;box.appendChild(wrap);
var ht=box.getAttribute('data-embed-height')||'560',et=box.getAttribute('data-embed-title')||title;
var credit=base+'?utm_source=embed&utm_medium=direct&utm_campaign='+encodeURIComponent(tool);
var code='<iframe src="'+location.origin+src+'" title="'+et.replace(/"/g,'&quot;')+'" width="100%" height="'+ht+'" style="border:0;max-width:760px" loading="lazy"></iframe>\n<p><a href="'+credit+'">'+et.replace(/</g,'&lt;')+'</a></p>';
var lab=el('label','', 'Paste this into your site. It stays up to date, and it is free to use with the credit link kept in.');
var ta=el('textarea','share-code');ta.readOnly=true;ta.rows=4;ta.value=code;ta.id='embed-'+tool;lab.htmlFor=ta.id;
var cb=el('button','btn btn-secondary btn-sm','Copy embed code');cb.type='button';
var st2=el('span','share-status');st2.setAttribute('role','status');
wrap.appendChild(lab);wrap.appendChild(ta);wrap.appendChild(cb);wrap.appendChild(st2);
b.addEventListener('click',function(){wrap.hidden=!wrap.hidden;b.setAttribute('aria-expanded',String(!wrap.hidden));});
cb.addEventListener('click',function(){
var done=function(ok){st2.textContent=ok?'Embed code copied':'Press Ctrl+C (or Cmd+C) to copy';};
var sel=function(){ta.focus();ta.select();};
if(navigator.clipboard&&navigator.clipboard.writeText)navigator.clipboard.writeText(code).then(function(){done(true);},function(){sel();done(false);});
else{sel();var ok=false;try{ok=document.execCommand('copy');}catch(e){}done(ok);}
track('share_embed',tool);});
}});
})();
