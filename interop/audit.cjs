// Run from interop after the exercise.
const fs=require('node:fs'),assert=require('node:assert/strict')
const lines=f=>fs.readFileSync(f,'utf8').trim().split(/\r?\n/)
const pairs=lines('ids.txt').map(l=>l.split(' ')),log=lines('test.log'),ui=lines('events.jsonl').map(JSON.parse)
const payload=p=>JSON.parse(Buffer.from(p.data,'base64').toString('utf8'))
assert.equal(pairs.length,3)
assert.equal(pairs[1][0],pairs[2][0])
assert.equal(new Set(pairs.map(p=>p[1])).size,3)
const pass=log.filter(l=>l.startsWith("PASS "))
assert.equal(pass.length,3)
assert.equal(pass[1].split('children=')[1],pass[2].split('children=')[1])
const audit=pairs.map(([id,run],i)=>{
 const events=JSON.parse(fs.readFileSync(run+'.json','utf8')).events
 const start=events[0].workflowExecutionStartedEventAttributes
 assert.equal(start.workflowId,id)
 assert.equal(start.originalExecutionRunId,run)
 assert.equal(start.workflowType.name,'WbFixingV1Lab')
 assert.equal(start.taskQueue.name,start.workflowType.name)
 assert.equal(start.input.payloads.length,1)
 assert.deepEqual(payload(start.input.payloads[0]).definition,JSON.parse(fs.readFileSync(process.env.PROBE_GRAPH||'definition.json','utf8')))
 const calls=[],counts={}
 for(const e of events){
   const a=e.activityTaskScheduledEventAttributes
   if(!a)continue
   const type=a.activityType.name
   counts[type]=(counts[type]||0)+1
   const node=type==='executeNode'?payload(a.input.payloads[0]).type:undefined
   if(node)assert.ok(['ai-studio/trigger','ai-studio/decision','ai-studio/delay','fx/validate'].includes(node))
   if(['emitEvent','executeNode','updateStatus'].includes(type)){assert.equal(a.taskQueue.name,start.taskQueue.name);continue}
   assert.ok(['Fanout','ChildrenStatus','FinalizeRoot'].includes(type))
   assert.equal(a.taskQueue.name,'FixingIndexProcessLab')
   assert.equal(a.retryPolicy.maximumAttempts,1)
   assert.equal(a.input.payloads.length,1)
   const arg=payload(a.input.payloads[0])
   assert.equal(typeof arg==='string'?arg:arg.rootTaskId,id.slice(5))
   const result=events.find(t=>t.activityTaskCompletedEventAttributes?.scheduledEventId===e.eventId).activityTaskCompletedEventAttributes
   calls.push({event:e.eventId,type,queue:a.taskQueue.name,arg,result:result.result?payload(result.result.payloads[0]):null})
 }
 assert.equal(counts.Fanout,1);assert.equal(counts.FinalizeRoot,1)
 const timers=events.filter(e=>e.timerFiredEventAttributes).length
 assert.equal(counts.ChildrenStatus,timers+1)
 assert.equal(i===2?timers===0:timers>=1,true)
 const status=i===0?'COMPLETED':'FAILED'
 assert.equal(calls.at(-1).arg.status,status)
 assert.equal(events.at(-1).eventType,'EVENT_TYPE_WORKFLOW_EXECUTION_'+status)
 assert.ok(log.some(line=>line.includes('REPLAY OK '+id+' '+run)))
 const wb=ui.filter(r=>r[1]===run)
 assert.equal(wb.at(-1)[2],status.toLowerCase())
 assert.ok(!events.some(e=>e.workflowTaskFailedEventAttributes||e.workflowTaskTimedOutEventAttributes))
 return {test:['ok','failure','retry'][i],id,run,status,timers,historyEvents:events.length,counts,calls,java:pass[i],replay:true,
 url:'http://127.0.0.1:18534/namespaces/default/workflows/'+id+'/'+run+'/history'}
})
fs.writeFileSync('audit.json',JSON.stringify(audit,null,2))
for(const row of audit)console.log(row.test,row.status,row.timers,row.historyEvents,row.counts,row.url)
