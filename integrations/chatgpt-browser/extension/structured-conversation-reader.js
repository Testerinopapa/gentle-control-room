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
 const PAGE_SIZES=[25,10,5,1], MAX_RESPONSE_BYTES=128*1024*1024, MAX_SESSION_CHARS=1000000;
 const MAX_PAGE_NODES=20000, MAX_RETAINED_CHARS=24000000;
 const UUID=/^[a-f0-9]{8}-[a-f0-9]{4}-[a-f0-9]{4}-[a-f0-9]{4}-[a-f0-9]{12}$/i;
 function identity(url){
  try{
   const u=new URL(url),m=/^\/(?:g\/[^/]+\/)?c\/([^/]+)\/?$/.exec(u.pathname);
   return ["https://chatgpt.com","https://chat.openai.com"].includes(u.origin)&&m&&UUID.test(m[1])?{origin:u.origin,id:m[1].toLowerCase(),path:u.pathname.replace(/\/$/,"")}:null;
  }catch{return null;}
 }
 function metadata(text,fullHistory=false){
  const repositories=new Set(),commits=new Map();
  for(const m of text.matchAll(/https:\/\/github\.com\/([a-z0-9-]{1,39})\/([a-z0-9_.-]{1,100})\/commit\/([a-f0-9]{40})(?=[\/?#\s"'<>),.;\]]|$)/gi)){
   const repository=(m[1]+"/"+m[2]).toLowerCase(),sha=m[3].toLowerCase();
   if(repository.split("/").some(p=>p==="."||p===".."))continue;
   if(fullHistory||repositories.size<8)repositories.add(repository);
   if(fullHistory||commits.size<12)commits.set(repository+"@"+sha,{repository,sha,url:"https://github.com/"+repository+"/commit/"+sha});
   if(fullHistory&&commits.size>20000)throw Error("conversation-too-large");
  }
  return {repositories:[...repositories],commits:[...commits.values()]};
 }
 function visibleRow(message,fullHistory=false){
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
  if(fullHistory&&visible.length>MAX_RETAINED_CHARS)throw Error("visible-message-too-large");
  return {role,text:fullHistory?visible:visible.slice(0,MAX_TEXT),key:role+":"+id.slice(0,175),github:metadata(visible,fullHistory),omitted:!fullHistory&&visible.length>MAX_TEXT};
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

 // The vendored SAX parser emits JSON values as they arrive. Only fields
 // needed by the visible-message filter and branch/pagination logic survive.
 // Unknown subtrees are traversed but never assembled into objects.
 async function projectedPage(response,fullHistory=false){
  if(!globalThis.clarinet?.parser)throw Error("stream-parser-unavailable");
  const sax=globalThis.clarinet;
  // Some tool payloads contain giant single strings; the old parser's
  // default 64 KiB token limit is too small. Total input remains bounded.
  sax.MAX_BUFFER_LENGTH=MAX_RESPONSE_BYTES;
  const parser=sax.parser(),stack=[];
  let root=null,finished=false,bytes=0,nodes=0,retained=0,visibleChars=0;
  const messageFields=new Set(["id","author","recipient","channel","content","metadata","status","end_turn"]);
  const allowed=(parent,key,kind)=>{
   if(!parent)return kind==="object"?"root":null;
   if(!parent.mode)return null;
   switch(parent.mode){
    case "root":return key==="messages"&&kind==="array"?"messages":key==="mapping"&&kind==="object"?"mapping":key==="page_info"&&kind==="object"?"page":kind==="value"&&["conversation_id","current_node"].includes(key)?"scalar":null;
    case "messages":return kind==="object"?"message":null;
    case "mapping":return kind==="object"&&typeof key==="string"&&key.length<=300?"node":null;
    case "node":return key==="message"&&kind==="object"?"message":key==="parent"&&kind==="value"?"scalar":null;
    case "message":return !messageFields.has(key)?null:key==="author"&&kind==="object"?"author":key==="content"&&kind==="object"?"content":key==="metadata"&&kind==="object"?"meta":kind==="value"&&["id","recipient","channel","status","end_turn"].includes(key)?"scalar":null;
    case "author":return key==="role"&&kind==="value"?"scalar":null;
    case "content":return key==="content_type"&&kind==="value"?"scalar":key==="parts"&&kind==="array"?"parts":null;
    case "parts":return kind==="value"?"scalar":null;
    case "meta":return kind==="value"&&["is_visually_hidden_from_conversation","is_hidden"].includes(key)?"scalar":key==="content_references"&&kind==="array"?"references":null;
    case "references":return kind==="object"&&parent.value.length<100?"reference":null;
    case "reference":return kind==="value"&&["matched_text","alt"].includes(key)?"scalar":null;
    case "page":return kind==="value"&&["has_previous_page","has_next_page","start_cursor"].includes(key)?"scalar":null;
    default:return null;
   }
  };
  function currentKey(parent){return parent?.kind==="array"?parent.index:parent?.key;}
  function advance(parent){if(parent?.kind==="array")parent.index++;}
  function attach(parent,key,value){
   if(!parent){root=value;return;}
   if(parent.kind==="array")parent.value.push(value);
   else parent.value[key]=value;
  }
  function open(kind,key){
   const parent=stack.at(-1),slot=currentKey(parent),mode=allowed(parent,slot,kind);
   if(stack.length>=256)throw Error("response-too-deep");
   if(mode&&++nodes>MAX_PAGE_NODES*20)throw Error("conversation-too-large");
   const frame={kind,mode,key,index:0,slot,value:mode?(kind==="array"?[]:Object.create(null)):null};
   stack.push(frame);
  }
  function close(kind){
   const frame=stack.pop(),parent=stack.at(-1);
   if(!frame||frame.kind!==kind)throw Error("invalid-json");
   if(frame.mode){
    // Collapse the raw message immediately, after role/visibility metadata
    // has been parsed. Tool bodies and hidden messages never leave this step.
    let value=frame.value;
    if(frame.mode==="message"){
     const row=visibleRow(value,fullHistory);
     if(row&&fullHistory){
      visibleChars+=row.text.length;
      if(visibleChars>MAX_RETAINED_CHARS)throw Error("conversation-too-large");
     }
     if(parent?.mode==="messages"||parent?.mode==="node")value={id:typeof value.id==="string"?value.id:null,row,finished:value.status==="finished_successfully"&&value.end_turn===true};
    }
    attach(parent,frame.slot,value);
   }
   advance(parent);
  }
  parser.onopenobject=key=>open("object",key);
  parser.onkey=key=>{const parent=stack.at(-1);if(parent)parent.key=key;};
  parser.onopenarray=()=>open("array");
  parser.oncloseobject=()=>close("object");
  parser.onclosearray=()=>close("array");
  parser.onvalue=value=>{
   const parent=stack.at(-1),key=currentKey(parent);
   if(allowed(parent,key,"value")){
    // Ignore non-text multimodal objects and bound all scalar values.
    if(parent.mode!=="parts"||typeof value==="string"){
     if(typeof value==="string"){
      if(parent.mode==="parts"){
       // Keep full visible text for commit extraction up to a separate
       // finite limit. Oversized visible parts fail rather than lose links.
       if(value.length>MAX_RETAINED_CHARS)throw Error("visible-message-too-large");
      }else if(value.length>4000)throw Error("unexpected-metadata-size");
      retained+=value.length;
      if(retained>MAX_RESPONSE_BYTES)throw Error("response-too-large");
     }
     attach(parent,key,value);
    }
   }
   advance(parent);
  };
  parser.onerror=()=>{throw Error("invalid-json");};
  parser.onend=()=>{finished=true;};
  const stream=response.body?.getReader?.();
  if(stream){
   const decoder=new TextDecoder("utf-8",{fatal:true});
   try{
    for(;;){
     const {value,done}=await stream.read();
     if(done)break;
     bytes+=value.byteLength;
     if(bytes>MAX_RESPONSE_BYTES)throw Error("response-too-large");
     parser.write(decoder.decode(value,{stream:true}));
    }
    const tail=decoder.decode();if(tail)parser.write(tail);
   }catch(e){try{await stream.cancel();}catch{}throw e;}finally{stream.releaseLock();}
  }else{
   // Fixtures and environments without a readable body still use the same
   // projection and validation, with the same finite input bound.
   const text=await response.text();
   if(text.length>MAX_RESPONSE_BYTES)throw Error("response-too-large");
   for(let i=0;i<text.length;i+=65536)parser.write(text.slice(i,i+65536));
  }
  parser.close();
  if(!finished||stack.length||!root||typeof root!=="object")throw Error("invalid-json");
  return root;
 }

 async function read(expectedUrl,fullHistory=false,latestOnly=false){
  const expected=identity(expectedUrl),same=()=>{const current=identity(location.href);return expected&&current&&current.origin===expected.origin&&current.path===expected.path;};
  if(!same())return {ok:false,reason:"unsupported-conversation"};
  const controller=new AbortController(),timer=setTimeout(()=>controller.abort(),latestOnly?10000:90000);
  let auth=null;
  async function json(path,authenticated=true,allow404=false){
   if(!same())throw Error("conversation-changed");
   // Fixed first-party paths only, never return or log the session token.
   const response=await fetch(path,{credentials:"include",cache:"no-store",redirect:"error",signal:controller.signal,
    headers:authenticated?{Authorization:"Bearer "+auth,Accept:"application/json"}:{Accept:"application/json"}});
   if(allow404&&response.status===404)return null;
   if(!response.ok)throw Error("http-"+response.status);
   let parsed;
   if(authenticated)parsed=await projectedPage(response,fullHistory||latestOnly);
   else{
    const body=await response.text();
    if(body.length>MAX_SESSION_CHARS)throw Error("session-response-too-large");
    parsed=JSON.parse(body);
   }
   if(!same())throw Error("conversation-changed");
   return parsed;
  }
  try{
   const session=await json("/api/auth/session",false);
   auth=typeof session?.accessToken==="string"?session.accessToken:null;
   if(!auth)return {ok:false,reason:"not-signed-in"};
   const base="/backend-api/conversations/"+expected.id+"?num_turns=";
   let sizeIndex=latestOnly?PAGE_SIZES.indexOf(5):0,sizeReductions=0;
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
   if(latestOnly){
    // One bounded newest page only. Do not scan older history to infer that
    // a reply finished; require the current last message's explicit state.
    let raw;
    if(page.mapping&&typeof page.mapping==="object")raw=branch(page);
    else if(Array.isArray(page.messages)&&page.page_info?.has_next_page!==true&&typeof page.page_info?.has_previous_page==="boolean")raw=page.messages;
    else return {ok:false,reason:"latest-page-unavailable"};
    const last=raw.at(-1),visible=raw.map(m=>m.row).filter(Boolean);
    const user=visible.filter(m=>m.role==="user").at(-1),assistant=visible.at(-1);
    if(!last?.finished||last.row?.role!=="assistant"||!user||assistant!==last.row||user.omitted||assistant.omitted||user.text.length>4000||assistant.text.length>24000)return {ok:false,reason:"latest-reply-not-finished"};
    if(!same())return {ok:false,reason:"conversation-changed"};
    return {ok:true,user:{key:user.key,text:user.text},assistant:{key:assistant.key,text:assistant.text}};
   }
   let pages=1,shape="mapping",rows=[];
   if(page.mapping&&typeof page.mapping==="object"){
    rows=branch(page).map(message=>message.row).filter(Boolean);
   }else{
    shape="messages";
    const seen=new Set(),cursors=new Set();
    const append=p=>{
     if(!Array.isArray(p.messages)||!p.page_info||typeof p.page_info.has_previous_page!=="boolean")throw Error("unsupported-response");
     const older=[];
     for(const message of p.messages){
      if(typeof message?.id!=="string"||!message.id)throw Error("missing-message-id");
      if(seen.has(message.id))continue;
      seen.add(message.id);const row=message.row;if(row)older.push(row);
     }
     return older;
    };
    if(page.page_info?.has_next_page===true)throw Error("missing-newer-page");
    rows=append(page);
    let totalChars=rows.reduce((n,r)=>n+r.text.length,0);
    if(totalChars>MAX_RETAINED_CHARS||rows.length>MAX_PAGE_NODES)throw Error("conversation-too-large");
    while(page.page_info.has_previous_page){
     const cursor=page.page_info.start_cursor;
     if(typeof cursor!=="string"||!cursor||cursor.length>300||cursors.has(cursor)||pages>=MAX_PAGES)throw Error("incomplete-pagination");
     cursors.add(cursor);
     const before=seen.size;
     page=await paged(cursor);
     validate(page);const older=append(page);
     if(seen.size===before)throw Error("pagination-no-progress");
     totalChars+=older.reduce((n,r)=>n+r.text.length,0);
     if(totalChars>MAX_RETAINED_CHARS||rows.length+older.length>MAX_PAGE_NODES)throw Error("conversation-too-large");
     rows=older.concat(rows);pages++;
    }
   }
   if(!same())throw Error("conversation-changed");
   if(rows.reduce((sum,r)=>sum+r.text.length,0)>MAX_RETAINED_CHARS)throw Error("conversation-too-large");
   if(!rows.some(r=>r.role==="user")||!rows.some(r=>r.role==="assistant"))throw Error("no-visible-turns");
   // Full-history retrieval is a separate in-memory input for cumulative
   // analysis. Never silently sample the source before batching it.
   const selected=fullHistory?{messages:rows.map(({omitted,...row})=>row),truncated:false}:selectRows(rows);
   if(!selected.messages.some(r=>r.role==="assistant"))throw Error("no-bounded-replies");
   return {ok:true,...selected,capturedAt:new Date().toISOString(),coverage:{verifiedComplete:!selected.truncated,scanMethod:"structured_conversation_api",retrievedComplete:true,pages,shape,pageSize:shape==="messages"?PAGE_SIZES[sizeIndex]:null,sizeReductions,visibleMessages:rows.length,selectedMessages:selected.messages.length,...(fullHistory?{historyMode:"all-visible-text"}:{})}};
  }catch(e){
   // No exception body or response contents cross the extension boundary.
   const reason=controller.signal.aborted?"read-timeout":String(e?.message||"");
   return {ok:false,reason:/^(?:http-\d{3}|wrong-conversation|conversation-changed|incomplete-pagination|pagination-no-progress|invalid-tree|incomplete-tree|unsupported-response|missing-message-id|missing-newer-page|no-visible-turns|no-bounded-replies|response-too-large|response-too-large-at-minimum-page-size|legacy-response-too-large|read-timeout|conversation-too-large|stream-parser-unavailable|invalid-json|response-too-deep|visible-message-too-large|unexpected-metadata-size|session-response-too-large)$/.test(reason)?reason:"structured-read-unavailable"};
  }finally{auth=null;clearTimeout(timer);}
 }
 globalThis.GcrStructuredConversationReader=Object.freeze({read:expected=>read(expected),readHistory:expected=>read(expected,true),readLatest:expected=>read(expected,false,true)});
})();
