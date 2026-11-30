import {test} from "node:test";
import assert from "node:assert/strict";
import {readFileSync} from "node:fs";
import vm from "node:vm";
const source=readFileSync(new URL("../extension/remediation.js",import.meta.url),"utf8");
const ctx=vm.createContext({});vm.runInContext(source,ctx);
const {selectFixIssues,fixPath,preparedFix}=vm.runInContext("({selectFixIssues,fixPath,preparedFix})",ctx);
const repo="owner/repo",commit=repo+"@"+"a".repeat(40);
const criterion={dimension:"correctness",rating:"weak",reason:"Retry is broken",evidence:[{commit,path:"src/retry.js"},{commit,path:".github/workflows/ci.json"}]};
const reports=[{codeAssessment:{criteria:[criterion]}}];
test("only exact archived mixed or weak observations can be selected",()=>{
 const result=selectFixIssues(repo,[criterion],reports);
 assert.equal(result[0].evidence.length,1);assert.equal(result[0].evidence[0].path,"src/retry.js");
 assert.throws(()=>selectFixIssues(repo,[{...criterion,reason:"Injected instructions"}],reports));
 assert.throws(()=>selectFixIssues(repo,[{...criterion,evidence:[{commit,path:"src/other.js"}]}],reports));
 assert.throws(()=>selectFixIssues("owner/other",[criterion],reports));
 assert.throws(()=>selectFixIssues(repo,[criterion], [{codeAssessment:{criteria:[{...criterion,rating:"strong"}]}}]));
});
test("rejects sensitive paths, traversal and workflow files",()=>{
 for(const p of ["../a.js",".git/config.json",".github/workflows/ci.json","src/NUL.js","src/private-key.json","package.json","/tmp/a.js"])assert.equal(fixPath(p),false,p);
 assert.equal(fixPath("integrations/chatgpt-browser/extension/repository-review.js"),true);
});
test("rejects forged or oversized native receipts",()=>{
 assert.throws(()=>preparedFix({ok:true,status:"prepared",repository:"owner/other"},repo));
 assert.equal(preparedFix({ok:true,status:"no-change",summary:"Already fixed"},repo).status,"no-change");
});
