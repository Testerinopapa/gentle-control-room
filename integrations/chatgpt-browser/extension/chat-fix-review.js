"use strict";
(async()=>{
 const id=location.hash.slice(1),target=document.getElementById("target"),send=document.getElementById("send"),cancel=document.getElementById("cancel"),status=document.getElementById("status");
 const request=async(type,extra={})=>{const r=await chrome.runtime.sendMessage({type,id,...extra});if(!r?.ok)throw Error(r?.error||"Extension request failed.");return r;};
 let tabs=[];
 try{
  const data=await request("chatFixReviewRead");
  document.getElementById("project").textContent=data.project;
  document.getElementById("prompt").value=data.prompt;
  tabs=data.tabs;
  if(tabs.length!==1){const placeholder=new Option("Choose an open ChatGPT conversation","");target.add(placeholder);}
  for(const t of tabs)target.add(new Option(t.title+" — "+t.url,String(t.id)));
  send.disabled=!target.value;
  target.addEventListener("change",()=>{send.disabled=!target.value;});
  if(!tabs.length)status.textContent="Open an existing ChatGPT conversation, cancel this review and try again.";
 }catch(e){status.textContent=e.message;}
 send.addEventListener("click",async event=>{
  if(!event.isTrusted||send.disabled)return;
  const t=tabs.find(t=>String(t.id)===target.value);if(!t)return;
  send.disabled=true;target.disabled=true;cancel.disabled=true;status.textContent="Submitting to the selected conversation…";
  try{const result=await request("chatFixReviewSend",{tabId:t.id,url:t.url});status.textContent=result.status==="delivered"?"Message confirmed in the conversation. ChatGPT is now responsible for processing the request.":"Send clicked, but delivery could not be verified. Check the selected chat; do not resend automatically.";}
  catch(e){status.textContent=e.message+" Check the selected chat before starting another request.";}
 });
 cancel.addEventListener("click",async event=>{if(!event.isTrusted)return;try{await request("chatFixReviewCancel");window.close();}catch(e){status.textContent=e.message;}});
})();
