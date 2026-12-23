// Requires a prepared community/ workspace, compiled Java classes and Temporal CLI on PATH.
const {spawn,execFileSync} = require('node:child_process');
const fs=require('node:fs');
const {setTimeout:pause}=require('node:timers/promises');
const {resolve}=require('node:path');
process.chdir(__dirname);
const address='127.0.0.1:18533';
const base=resolve('community/apps/execution-worker');
const lab=resolve('interop');
const env={...process.env,PROBE_GRAPH:process.argv.includes('--local')?'local.json':'definition.json'};
function ready(){
  try{
    execFileSync('temporal',['operator','cluster','health','--address',address],{stdio:'ignore',timeout:3500});
    return true;
  }catch{return false;}
}
async function main(){
  if(!fs.existsSync(resolve(lab,env.PROBE_GRAPH)))throw Error('Missing graph. Run the conversion step.');
  if(!fs.existsSync(resolve(lab,'JavaSide.class')))throw Error('Compile JavaSide first.');
  execFileSync('temporal',['--version'],{stdio:'inherit'});
  let child;
  try {
    if(process.argv.includes('--dev')){
      if(ready())throw Error('A server already exists. Omit --dev to reuse it.');
      child=spawn('temporal',['server','start-dev','--ip','127.0.0.1','--port','18533','--ui-port','18534','--log-level','warn'],{stdio:'inherit',windowsHide:true});
      for(let attempt=0;attempt<40 && child.exitCode===null;attempt++){
        await pause(500);
        if(ready())break;
      }
      if(child.exitCode!==null)throw Error('Failed to launch the isolated server.');
    }
    if(!ready())throw Error('Local Temporal unavailable. Use --dev or start a dev server on '+address);
    const fd=fs.openSync(resolve(lab,'test.log'),'w');
    try{
      execFileSync(process.execPath,['--import','tsx','interop-probe/worker.ts'],{cwd:base,stdio:['ignore',fd,fd],env});
    } catch (e) {
      console.error(fs.readFileSync(resolve(lab,'test.log'),'utf8').slice(-2600));
      throw e;
    }finally{fs.closeSync(fd);}
    execFileSync(process.execPath,['audit.cjs'],{cwd:lab,env,stdio:'inherit'});
    console.log('PASS: success, child failure, deduplicated retry and three replays.');
  }finally{
    if(child && child.exitCode===null)child.kill();
  }
}
main().catch(e=>{console.error(e.message);process.exitCode=1;});
