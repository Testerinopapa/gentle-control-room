"use strict";
// Offline, bounded, selected upstream checks. Do not retain raw directives,
// values, nonces, hostnames or upstream descriptions containing those values.
function reviewObservedCsp(enforced,reportOnly){
  const engine=globalThis.GcrCspEvaluator;
  const base={engine:"CSP Evaluator",engineVersion:"1.1.1",revision:"6c0e87f94c7aa42dcb1e49e16b79b80527218e90",scope:"individual-response-policies",checks:[]};
  const split=values=>values.flatMap(value=>value.split(",").map(s=>s.trim()).filter(Boolean));
  const policies=split(enforced),reports=split(reportOnly);
  if(!policies.length)return {...base,status:reports.length?"report-only":"not-observed",enforcedPolicies:0,reportOnlyPolicies:reports.length};
  if(!engine||engine.version!=="1.1.1")return {...base,status:"unavailable",enforcedPolicies:policies.length,reportOnlyPolicies:reports.length};
  if(policies.length>12||policies.reduce((n,v)=>n+v.length,0)>65536)return {...base,status:"limited",enforcedPolicies:policies.length,reportOnlyPolicies:reports.length};
  const counters={syntax:0,strictPolicy:0,trustedTypes:0};
  try{
    for(const policy of policies){
      const parsed=new engine.Parser(policy).csp;
      counters.syntax+=engine.parserChecks.checkUnknownDirective(parsed).length+engine.parserChecks.checkMissingSemicolon(parsed).length+engine.parserChecks.checkInvalidKeyword(parsed).length;
      counters.strictPolicy+=Number(engine.strictChecks.checkStrictDynamic(parsed).length>0||engine.strictChecks.checkStrictDynamicNotStandalone(parsed).length>0);
      counters.trustedTypes+=Number(engine.strictChecks.checkRequiresTrustedTypesForScripts(parsed).length>0);
    }
  }catch{return {...base,status:"unavailable",enforcedPolicies:policies.length,reportOnlyPolicies:reports.length};}
  const checks=[];
  if(counters.syntax)checks.push({rule:"headers:csp-syntax",category:"Policy syntax",count:counters.syntax,recommendation:"Review directive syntax and supported keywords against current browser documentation. The pinned parser may not recognize newer directives."});
  if(counters.strictPolicy)checks.push({rule:"headers:csp-strict-policy",category:"Strict policy hardening",count:counters.strictPolicy,recommendation:"Review a nonce- or hash-based strict policy with the application owner. Test changes in report-only mode before enforcing them."});
  if(counters.trustedTypes)checks.push({rule:"headers:csp-trusted-types",category:"Trusted Types hardening",count:counters.trustedTypes,recommendation:"Consider adopting Trusted Types for script injection sinks where supported. Validate application compatibility."});
  return {...base,status:"completed",enforcedPolicies:policies.length,reportOnlyPolicies:reports.length,checks,limitations:"Selected syntax and hardening checks on each enforced response policy independently. Combined browser enforcement, document policies, exploitability and bypass testing are not evaluated."};
}
