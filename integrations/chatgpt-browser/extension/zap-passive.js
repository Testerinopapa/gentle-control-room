/* Adapted from ZAP passive rules 10040 (MixedContentScanRule) and
 * 10019 (ContentTypeMissingScanRule), Apache-2.0.
 * Copyright 2012 The ZAP Development Team. See vendor/zap-LICENSE.
 * Upstream revision 534a80e5a17c1c10de04f07d985190e65e51df9f.
 * Restricted browser adaptation: categorical evidence only, no proxy,
 * additional requests, resource URLs, cookie inspection or form submission.
 */
"use strict";
function reviewZapContentType(headers){
  if(!Array.isArray(headers)||!headers.length)return {status:"unavailable",checks:[]};
  const values=headers.filter(h=>typeof h?.name==="string"&&h.name.toLowerCase()==="content-type");
  if(values.some(h=>typeof h.value!=="string"))return {status:"unavailable",checks:[]};
  const review=!values.length||values.some(h=>!h.value.trim());
  return {status:review?"review":"observed",checks:review?[{rule:"zap:content-type",category:"Security",severity:"low",kind:"review",finding:"Review response media type",evidence:"The observed document response has a missing or empty Content-Type header.",recommendation:"Configure the correct Content-Type for the delivered document and verify normal browser rendering."}]:[]};
}
// This function executes in the selected document's isolated world.
// Adapt only the explicit HTTP resource reference portion of ZAP 10040.
function reviewZapMixedContent(expected){
  if(location.href!==expected||window.top!==window||document.readyState!=="complete"||location.protocol!=="https:")return {status:"unavailable",checks:[]};
  const elements=document.querySelectorAll("script[src],img[src],iframe[src],audio[src],video[src],source[src],track[src],embed[src],input[type=image][src],object[data],link[rel~=stylesheet][href]");
  const limit=5000;
  let references=0;
  for(let i=0;i<Math.min(elements.length,limit);i++){
    const e=elements[i],attr=e.localName==="object"?"data":e.localName==="link"?"href":"src";
    const value=e.getAttribute(attr);
    if(typeof value==="string"&&/^http:/i.test(value.trim()))references++;
  }
  const checks=references?[{rule:"zap:mixed-content",category:"Security",severity:"low",kind:"review",finding:"Review insecure resource references",evidence:references+" explicit HTTP resource reference(s) observed in the current HTTPS document. Actual loading, upgrading or blocking was not verified.",recommendation:"Review these resource declarations in the application source and use HTTPS equivalents. Verify normal page behavior after changes."}]:[];
  return {status:elements.length>limit?"partial":"completed",examined:Math.min(elements.length,limit),httpReferences:references,checks};
}
