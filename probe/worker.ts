import {NativeConnection, Worker, bundleWorkflowCode} from '@temporalio/worker';
import {createActivities} from '@workflowbuilder/temporal';
import {executeTrigger} from '../src/executors/trigger';
import {executeDecision} from '../src/executors/decision';
import {executeDelay} from '../src/executors/delay';
import type {BaseNode} from '@workflowbuilder/temporal';
import {fileURLToPath} from 'node:url';
import {execFile,execFileSync} from 'node:child_process';
import {promisify} from 'node:util';
import {appendFileSync,readFileSync,writeFileSync} from 'node:fs';
import {resolve,delimiter} from 'node:path';
const here = fileURLToPath(new URL('.',import.meta.url));
const lab = resolve(here,'../../../../interop');
const address = '127.0.0.1:18533';
const bundle = await bundleWorkflowCode({workflowsPath:resolve(here,'workflow.ts'),
  workflowInterceptorModules:[resolve(here,'route.ts')]});
const connection = await NativeConnection.connect({address});
const log = (v:unknown)=>appendFileSync(resolve(lab,'events.jsonl'),JSON.stringify(v)+'\n');
writeFileSync(resolve(lab,'events.jsonl'),'');
try {
  type LocalNode = Parameters<typeof executeTrigger>[0] | Parameters<typeof executeDecision>[0]
    | Parameters<typeof executeDelay>[0] | (BaseNode & {type:'fx/validate';config:Record<string,string>});
  const activities = createActivities<LocalNode>({
    executors: {
      'ai-studio/trigger':executeTrigger, 'ai-studio/decision':executeDecision, 'ai-studio/delay':executeDelay,
      'fx/validate': async node => {
        const {rateIndex,fixingDate,rate} = node.config;
        if(!rateIndex || !fixingDate || !rate) throw Error('Missing demo input');
        return {output:{validated:true,rateIndex,date:fixingDate,rate}};
      }
    },
    store: {async emitExecutionEvent(...args){log(['event',...args])},
            async updateExecutionStatus(...args){log(['status',...args])}}
  });
  const worker=await Worker.create({connection,workflowBundle:bundle,taskQueue:'WbFixingV1Lab',activities});
  await worker.runUntil(async()=>{
    try {
      const result = await promisify(execFile)('java',['-cp','.'+delimiter+'lib/*','JavaSide'],{cwd:lab,timeout:120000});
      console.log(result.stdout);
    } catch (e) {const err=e as {stdout:string;stderr:string}; console.error(err.stdout,err.stderr?.slice(-2400));throw e}
  });
} finally { await connection.close(); }
const ids = readFileSync(resolve(lab,'ids.txt'),'utf8').trim().split(/\r?\n/);
for (const pair of ids) {
  const [workflowId,runId] = pair.split(' ');
  const history=JSON.parse(execFileSync('temporal',
    ['workflow','show','--workflow-id',workflowId,'--run-id',runId,'--address',address,'--output','json'],{encoding:'utf8',maxBuffer:12e6}));
  await Worker.runReplayHistory({workflowBundle:bundle},history,workflowId);
  writeFileSync(resolve(lab,runId+'.json'),JSON.stringify(history));
  console.log('REPLAY OK',workflowId,runId);
}
