// Development-only inventory of OWASP ground truth. No scanner, requests or
// vulnerability score; the upstream BenchmarkUtils tool remains the scorer.
import { readFileSync } from "node:fs";
import { createHash } from "node:crypto";
import { pathToFileURL } from "node:url";
import { resolve } from "node:path";
export const snapshot=JSON.parse(readFileSync(new URL("./owasp-java-1.2-inventory.json",import.meta.url),"utf8"));
export function readExpectedResults(bytes,source=snapshot.source){
  const content=Buffer.isBuffer(bytes)?bytes:Buffer.from(bytes);
  const blob=createHash("sha1").update(Buffer.from("blob "+content.length+"\0")).update(content).digest("hex");
  if(blob!==source.gitBlob)throw new Error("Expected-results file differs from pinned upstream Git blob; use the exact revision and preserve line endings.");
  const [header,...lines]=content.toString("utf8").trimEnd().split(/\r?\n/);
  if(!header.startsWith("# test name, category, real vulnerability, cwe, Benchmark version: 1.2,"))throw new Error("Unsupported OWASP expected-results format");
  const ids=new Set(),categories=new Map();
  for(const line of lines){
    const match=/^(BenchmarkTest\d{5}),([a-z]+),(true|false),(\d+)$/.exec(line);
    if(!match||ids.has(match[1]))throw new Error("Malformed or duplicate benchmark case");
    const [,id,category,truth,cwe]=match;ids.add(id);
    const row=categories.get(category)||{category,cwe:Number(cwe),positive:0,negative:0};
    if(row.cwe!==Number(cwe))throw new Error("Unexpected category/CWE mapping");
    row[truth==="true"?"positive":"negative"]++;categories.set(category,row);
  }
  return [...categories.values()].sort((a,b)=>a.cwe-b.cwe);
}
const candidateRules=new Map([[614,"zap:cookie-secure"]]);
export function buildBaseline(inventory=snapshot){
  const categories=inventory.categories.map(row=>({
    ...row,total:row.positive+row.negative,
    rule:candidateRules.get(row.cwe)||null,
    status:candidateRules.has(row.cwe)?"candidate-unvalidated":"unsupported",
    executed:0
  }));
  const totals=categories.reduce((acc,row)=>{
    acc.cases+=row.total;acc.positive+=row.positive;acc.negative+=row.negative;
    acc[row.rule?"candidateCases":"unsupportedCases"]+=row.total;
    return acc;
  },{cases:0,positive:0,negative:0,candidateCases:0,unsupportedCases:0});
  return {benchmark:inventory.source,scannerVersion:"0.9.87",kind:"capability-inventory-not-scan",categories,totals:{...totals,executed:0,unexecuted:totals.cases},metrics:{truePositives:null,falsePositives:null,trueNegatives:null,falseNegatives:null,recall:null,falsePositiveRate:null,score:null},limitations:["No Benchmark application or browser cases executed.","Candidate mapping is a hypothesis, not a detection result.","Existing browser preflight excludes local/private targets; a dedicated isolated lab harness is required.","Use upstream BenchmarkUtils for actual scored scan results; do not score absent or unexecuted cases."]};
}
if(process.argv[1]&&import.meta.url===pathToFileURL(resolve(process.argv[1])).href){
  try{
    const args=process.argv.slice(2);
    if(args.length&&!(args.length===2&&args[0]==="--expected"))throw new Error("Usage: node baseline.mjs [--expected <pinned expectedresults-1.2.csv>]");
    if(args.length){
      const actual=readExpectedResults(readFileSync(args[1]));
      if(JSON.stringify(actual)!==JSON.stringify(snapshot.categories))throw new Error("Pinned inventory mismatch");
    }
    console.log(JSON.stringify(buildBaseline(),null,2));
  }catch(error){console.error(error.message);process.exitCode=1;}
}
