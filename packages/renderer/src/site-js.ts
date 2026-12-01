/**
 * Static JS shipped with every generated site. Trusted platform code, never AI-generated.
 * Handles: mobile menu, enquiry form (preview simulation or live submission), optional aggregate analytics.
 */
export const SITE_JS = String.raw`(function(){
"use strict";
var d=document,h=d.documentElement;
var btn=d.querySelector(".menu-btn"),nav=d.getElementById("primary-nav");
if(btn&&nav){btn.addEventListener("click",function(){var o=nav.classList.toggle("open");btn.setAttribute("aria-expanded",o?"true":"false");});}
var api=h.getAttribute("data-sf-api"),site=h.getAttribute("data-sf-site"),mode=h.getAttribute("data-sf-mode");
d.querySelectorAll("form[data-sf-form]").forEach(function(f){
 f.addEventListener("submit",function(e){
  e.preventDefault();
  var st=f.querySelector(".form-status");
  if(!f.checkValidity()){f.reportValidity();return;}
  if(f.getAttribute("data-sf-form")!=="live"||!api||!site){if(st)st.textContent=st.getAttribute("data-preview");return;}
  var data={};new FormData(f).forEach(function(v,k){data[k]=String(v);});
  data.locale=f.getAttribute("data-locale");data.consent=data.consent==="yes";
  if(st)st.textContent=st.getAttribute("data-sending");
  fetch(api+"/api/v1/public/sites/"+encodeURIComponent(site)+"/enquiries",{method:"POST",headers:{"content-type":"application/json"},body:JSON.stringify(data),credentials:"omit",mode:"cors"})
   .then(function(r){if(!r.ok)throw 0;f.reset();if(st)st.textContent=st.getAttribute("data-success");})
   .catch(function(){if(st)st.textContent=st.getAttribute("data-error");});
 });
});
if(mode==="live"&&api&&site&&h.getAttribute("data-sf-analytics")==="aggregate"){
 var needConsent=h.getAttribute("data-sf-consent")==="true";
 var send=function(){try{var b=JSON.stringify({type:"pageview",path:location.pathname.slice(0,200),locale:h.lang});
  if(navigator.sendBeacon){navigator.sendBeacon(api+"/api/v1/public/sites/"+encodeURIComponent(site)+"/events",new Blob([b],{type:"text/plain"}));}}catch(_){}};
 var bar=d.getElementById("consent");
 if(!needConsent){send();}
 else if(bar){var v=null;try{v=localStorage.getItem("sf-consent");}catch(_){}
  if(v==="yes")send();else if(v!=="no"){bar.hidden=false;
   bar.querySelector("[data-yes]").addEventListener("click",function(){try{localStorage.setItem("sf-consent","yes");}catch(_){}bar.hidden=true;send();});
   bar.querySelector("[data-no]").addEventListener("click",function(){try{localStorage.setItem("sf-consent","no");}catch(_){}bar.hidden=true;});}}
}
})();`;

/**
 * Visual-editor bridge, only included in authenticated draft previews (never deployed).
 * Runs inside a sandboxed iframe (opaque origin) and talks to the dashboard via typed postMessage.
 */
export const EDITOR_BRIDGE_JS = String.raw`(function(){
"use strict";
var parentOrigin=document.documentElement.getAttribute("data-sf-parent-origin");
if(!parentOrigin||window.parent===window)return;
function post(m){window.parent.postMessage(Object.assign({sf:1},m),parentOrigin);}
document.addEventListener("click",function(e){
 var t=e.target;if(!(t instanceof Element))return;
 var a=t.closest("a,button,summary");if(a)e.preventDefault();
 var fieldEl=t.closest("[data-sf-field]");var secEl=t.closest("[data-sf-section]");
 if(!secEl)return;
 e.preventDefault();
 document.querySelectorAll(".sf-selected").forEach(function(x){x.classList.remove("sf-selected");});
 secEl.classList.add("sf-selected");
 post({type:"select",section:secEl.getAttribute("data-sf-section"),field:fieldEl?fieldEl.getAttribute("data-sf-field"):null});
},true);
document.addEventListener("submit",function(e){e.preventDefault();},true);
window.addEventListener("message",function(e){
 if(e.source!==window.parent||e.origin!==parentOrigin)return;
 var m=e.data;if(!m||m.sf!==1||m.type!=="focus"||typeof m.section!=="string")return;
 var el=document.querySelector('[data-sf-section="'+CSS.escape(m.section)+'"]');
 if(el){el.scrollIntoView({behavior:"smooth",block:"start"});document.querySelectorAll(".sf-selected").forEach(function(x){x.classList.remove("sf-selected");});el.classList.add("sf-selected");}
});
post({type:"ready",path:location.pathname});
})();`;
