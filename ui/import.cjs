const draftJson = require('./diagram.json');
async function main(){
  const response = await fetch('http://127.0.0.1:18531/api/workflows',{
    method:'POST', headers:{'content-type':'application/json'},
    body:JSON.stringify({name:'Фиксинг · Temporal PoC',draftJson})
  });
  if(!response.ok)throw Error('Create draft: '+response.status);
  const {id}=await response.json();
  console.log('http://127.0.0.1:18542/?workflowId='+id);
}
main().catch(e=>{console.error(e);process.exitCode=1});
