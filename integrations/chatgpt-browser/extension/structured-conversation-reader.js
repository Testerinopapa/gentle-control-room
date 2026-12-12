"use strict";
// SPDX-License-Identifier: MIT
// Retrieval protocol adapted from ThierryAbalea/chatgpt-conversation-export,
// revision 543a98a3f6cfb0f59ad23cd1c0b6d070f4e98324 (extension/popup.js,
// docs/format.md). License: third_party/ConversationExport-LICENSE.
// CodeAnalyzer uses only visible text on the selected conversation branch.
// No account-wide collection, raw transcript export, persistent credential
// storage, hidden content or additional browser permissions.
(() => {
 const MAX_PAGES=200, MAX_ROWS=160, MAX_CHARS=350000, MAX_TEXT=8000;
 const PAGE_SIZES=[25,10,5,1], MAX_RESPONSE_CHARS=16000000;
 const UUID=/^[a-f0-9]{8}-[a-f0-9]{4}-[a-f0-9]{4}-[a-f0-9]{4}-[a-f0-9]{12}$/i;
 function identity(url){
  try{
   const u=new URL(url),m=/^\/(?:g\/[^/]+\/)?c\/([^/]+)\/?$/.exec(u.pathname);
   return ["https://chatgpt.com","https://chat.openai.com"].includes(u.origin)&&m&&UUID.test(m[1])?{origin:u.origin,id:m[1].toLowerCase(),path:u.pathname.replace(/\/$/,"")}:null;
  }catch{return null;}
 }
 function metadata(text){
  const repositories=new Set(),commits=new Map();
  for(const m of text.matchAll(/https:\/\/github\.com\/([a-z0-9-]{1,39})\/([a-z0-9_.-]{1,100})\/commit\/([a-f0-9]{40})(?=[\/?#\s"'<>),.;\]]|$)/gi)){
   const repository=(m[1]+"/"+m[2]).toLowerCase(),sha=m[3].toLowerCase();
   if(repository.split("/").some(p=>p==="."||p===".."))continue;
   if(repositories.size<8)repositories.add(repository);
   if(commits.size<12)commits.set(repository+"@"+sha,{repository,sha,url:"https://github.com/"+repository+"/commit/"+sha});
  }
  return {repositories:[...repositories],commits:[...commits.values()]};
 }
 function visibleRow(message){
  const role=message?.author?.role;
  if(!["user","assistant"].includes(role)||message.metadata?.is_visually_hidden_from_conversation||message.metadata?.is_hidden||
     (message.recipient&&message.recipient!=="all")||
     (role==="assistant"&&message.channel&&message.channel!=="final")||
     !["text","multimodal_text"].includes(message.content?.content_type)||!Array.isArray(message.content.parts))return null;
  const text=message.content.parts.filter(p=>typeof p==="string").join("\n").trim();
  if(!text)return null;
  // Replace only real renderer reference tokens, not arbitrary metadata.
  let visible=text;
  for(const ref of (Array.isArray(message.metadata?.content_references)?message.metadata.content_references:[]).slice(0,100)){
   if(typeof ref?.matched_text==="string"&&/[\uE200-\uE203]/.test(ref.matched_text)&&typeof ref.alt==="string"&&ref.alt.length<=3000&&visible.includes(ref.matched_text))
    visible=visible.split(ref.matched_text).join(ref.alt);
  }
  const id=String(message.id||"");
  return {role,text:visible.slice(0,MAX_TEXT),key:role+":"+id.slice(0,175),github:metadata(visible),omitted:visible.length>MAX_TEXT};
 }
 function branch(conv){
  const nodes=conv.mapping,visited=new Set(),ordered=[];
  let id=conv.current_node;
  if(typeof id!=="string"||!id)throw Error("invalid-tree");
  while(id!==null){
   if(typeof id!=="string"||!Object.hasOwn(nodes,id)||visited.has(id)||visited.size>=20000)throw Error("incomplete-tree");
   visited.add(id);const node=nodes[id];
   if(node.message)ordered.push(node.message);
   id=node.parent;
  }
  return ordered.reverse();
 }
 // Preserve actual user/reply groupings. Reserve space for the most recent
 // source-linked requests even if their messages are outside the latest 160.
 // Existing Codex limits remain intact, including its 30-request window.
 function selectRows(rows){
  const groups=[];
  for(const row of rows){
   if(row.role==="user")groups.push([row]);
   else if(groups.length)groups.at(-1).push(row);
  }
  const refs=g=>new Set(g.filter(r=>r.role==="assistant").flatMap(r=>r.github.commits.map(c=>c.repository+"@"+c.sha)));
  const chosen=new Set();let count=0,chars=0,partial=rows.some(r=>r.omitted);
  function add(i){
   if(chosen.has(i))return;
   const g=groups[i],size=g.reduce((n,r)=>n+r.text.length,0);
   if(chosen.size>=30||count+g.length>MAX_ROWS||chars+size>MAX_CHARS){partial=true;return;}
   chosen.add(i);count+=g.length;chars+=size;
  }
  const distinct=new Set();
  // Reserve the latest request, then at most eight distinct linked commits.
  if(groups.length)add(groups.length-1);
  for(let i=groups.length-1;i>=0&&distinct.size<8;i--){
   const keys=[...refs(groups[i])].filter(k=>!distinct.has(k));
   if(!keys.length)continue;
   add(i);if(chosen.has(i))keys.forEach(k=>distinct.add(k));
  }
  for(let i=groups.length-1;i>=0&&chosen.size<30;i--)add(i);
  const selected=[...chosen].sort((a,b)=>a-b).flatMap(i=>groups[i]);
  return {messages:selected.map(({omitted,...row})=>row),truncated:partial||selected.length!==rows.length};
 }
 async function read(expectedUrl){
  const expected=identity(expectedUrl),same=()=>{const current=identity(location.href);return expected&&current&&current.origin===expected.origin&&current.path===expected.path;};
  if(!same())return {ok:false,reason:"unsupported-conversation"};
  const controller=new AbortController(),timer=setTimeout(()=>controller.abort(),90000);
  let auth=null;
  async function json(path,authenticated=true,allow404=false){
   if(!same())throw Error("conversation-changed");
   // Fixed first-party paths only, never return or log the session token.
   const response=await fetch(path,{credentials:"include",cache:"no-store",redirect:"error",signal:controller.signal,
    headers:authenticated?{Authorization:"Bearer "+auth,Accept:"application/json"}:{Accept:"application/json"}});
   if(allow404&&response.status===404)return null;
   if(!response.ok)throw Error("http-"+response.status);
   const body=await response.text();
   if(body.length>MAX_RESPONSE_CHARS)throw Error("response-too-large");
   const parsed=JSON.parse(body);
   if(!same())throw Error("conversation-changed");
   return parsed;
  }
  try{
   const session=await json("/api/auth/session",false);
   auth=typeof session?.accessToken==="string"?session.accessToken:null;
   if(!auth)return {ok:false,reason:"not-signed-in"};
   const base="/backend-api/conversations/"+expected.id+"?include_has_versions=true&num_turns=";
   let sizeIndex=0,sizeReductions=0;
   // Tool-heavy chats can contain megabytes of non-visible payload data.
   // Retry the same cursor with fewer turns, never skip an oversized page.
   // The reduced page size is retained for the remainder of this retrieval.
   async function paged(cursor=null,allow404=false){
    for(;;){
     try{
      return await json(base+PAGE_SIZES[sizeIndex]+(cursor===null?"":"&before="+encodeURIComponent(cursor)),true,allow404);
     }catch(e){
      if(e?.message!=="response-too-large")throw e;
      if(sizeIndex===PAGE_SIZES.length-1)throw Error("response-too-large-at-minimum-page-size");
      sizeIndex++;sizeReductions++;
     }
    }
   }
   let page=await paged(null,true);
   if(page===null){
    try{page=await json("/backend-api/conversation/"+expected.id);}
    catch(e){if(e?.message==="response-too-large")throw Error("legacy-response-too-large");throw e;}
   }
   const validate=p=>{if(!p||typeof p!=="object"||(p.conversation_id&&String(p.conversation_id).toLowerCase()!==expected.id))throw Error("wrong-conversation");};
   validate(page);
   let pages=1,shape="mapping",rows=[];
   if(page.mapping&&typeof page.mapping==="object"){
    rows=branch(page).map(visibleRow).filter(Boolean);
   }else{
    shape="messages";
    const seen=new Set(),cursors=new Set();
    const append=p=>{
     if(!Array.isArray(p.messages)||!p.page_info||typeof p.page_info.has_previous_page!=="boolean")throw Error("unsupported-response");
     const older=[];
     for(const message of p.messages){
      if(typeof message?.id!=="string"||!message.id)throw Error("missing-message-id");
      if(seen.has(message.id))continue;
      seen.add(message.id);const row=visibleRow(message);if(row)older.push(row);
     }
     return older;
    };
    if(page.page_info?.has_next_page===true)throw Error("missing-newer-page");
    rows=append(page);
    while(page.page_info.has_previous_page){
     const cursor=page.page_info.start_cursor;
     if(typeof cursor!=="string"||!cursor||cursor.length>300||cursors.has(cursor)||pages>=MAX_PAGES)throw Error("incomplete-pagination");
     cursors.add(cursor);
     const before=seen.size;
     page=await paged(cursor);
     validate(page);const older=append(page);
     if(seen.size===before)throw Error("pagination-no-progress");
     rows=older.concat(rows);pages++;
     if(rows.length>20000)throw Error("conversation-too-large");
    }
   }
   if(!same())throw Error("conversation-changed");
   if(!rows.some(r=>r.role==="user")||!rows.some(r=>r.role==="assistant"))throw Error("no-visible-turns");
   const selected=selectRows(rows);
   if(!selected.messages.some(r=>r.role==="assistant"))throw Error("no-bounded-replies");
   return {ok:true,...selected,capturedAt:new Date().toISOString(),coverage:{verifiedComplete:!selected.truncated,scanMethod:"structured_conversation_api",retrievedComplete:true,pages,shape,pageSize:shape==="messages"?PAGE_SIZES[sizeIndex]:null,sizeReductions,visibleMessages:rows.length,selectedMessages:selected.messages.length}};
  }catch(e){
   // No exception body or response contents cross the extension boundary.
   const reason=controller.signal.aborted?"read-timeout":String(e?.message||"");
   return {ok:false,reason:/^(?:http-\d{3}|wrong-conversation|conversation-changed|incomplete-pagination|pagination-no-progress|invalid-tree|incomplete-tree|unsupported-response|missing-message-id|missing-newer-page|no-visible-turns|no-bounded-replies|response-too-large|response-too-large-at-minimum-page-size|legacy-response-too-large|read-timeout|conversation-too-large)$/.test(reason)?reason:"structured-read-unavailable"};
  }finally{auth=null;clearTimeout(timer);}
 }
 globalThis.GcrStructuredConversationReader=Object.freeze({read});
})();
