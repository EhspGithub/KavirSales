const { spawn } = require("node:child_process");
const { createInterface } = require("node:readline");
const fs=require("node:fs"), assert=require("node:assert/strict");
const dir=fs.mkdtempSync(require("node:path").resolve("dist","engine-"));
const child=spawn("dist/KavirSales-v"+require("../package.json").version+"/KavirSales.exe",["--user-data-dir="+dir,"--tauri-engine"],{stdio:["ignore","pipe","inherit"]});
const timeout=setTimeout(()=>{child.kill();throw Error("engine timeout")},16000);
let ok=false;
child.on("exit",()=>{clearTimeout(timeout);assert.ok(ok,"engine unavailable")});
createInterface({input:child.stdout}).on("line",async line=>{
 if(!line.startsWith("KAVIR "))return;
 const url=new URL(line.slice(6));
 assert.equal(url.hostname,"127.0.0.1");
 const res=await fetch(url.origin+"/command",{method:"POST",headers:{origin:url.origin,authorization:"Bearer "+url.hash.slice(1)},body:JSON.stringify({action:"state"})});
 assert.equal((await res.json()).tauri,true);
 console.log("Tauri engine handshake OK");
 ok=true;child.kill();
});
