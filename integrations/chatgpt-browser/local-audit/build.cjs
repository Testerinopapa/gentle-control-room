"use strict";
const {buildSync}=require("esbuild");
// js-cvss publishes extensionless ES imports which Node 22 cannot load directly.
buildSync({entryPoints:["@pandatix/js-cvss"],bundle:true,platform:"node",outfile:"cvss.cjs"});
