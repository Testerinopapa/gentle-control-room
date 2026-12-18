"use strict";
// Offline projection for DefectDojo Generic Findings Import. Exclude page URLs,
// local filenames, raw evidence, imported diagnostics and optional commentary.
function genericFindings(report){
  if(report?.scope!=="security"||report.source!=="local-automated-checks"||!Array.isArray(report.observations))
    throw Error("Expected a saved local security audit");
  const findings=[];
  for(const row of report.observations){
    if(row?.category!=="Security"||row.kind!=="review")continue;
    if(!/^(headers|zap|retire):[a-z0-9-]+$/.test(row.rule)||
       !["critical","high","medium","low"].includes(row.severity))throw Error("Unsupported review signal");
    findings.push({
      title:"Gentle Control Room · "+row.rule,
      severity:row.severity[0].toUpperCase()+row.severity.slice(1),
      description:"Passive review signal. Check the corresponding rule in the private local report before triage.",
      verified:false,active:true
    });
  }
  if(!findings.length)throw Error("No review signals to export");
  return {findings};
}
module.exports={genericFindings};
if(require.main===module){
  const fs=require("node:fs");
  const report=JSON.parse(fs.readFileSync(process.argv[2],"utf8"));
  fs.writeFileSync(process.argv[3],JSON.stringify(genericFindings(report),null,2),{flag:"wx"});
}
