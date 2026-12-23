// Execute from community/apps/backend with node --import tsx convert.ts
import {readFileSync, writeFileSync} from 'node:fs';
import {resolve} from 'node:path';
import {admittedSnapshotSchema} from './src/domain/mapper/snapshot-schema';
import {mapToExecutionModel} from './src/domain/mapper/from-integration-data';
const root = resolve('../../..');
const base = JSON.parse(readFileSync(resolve(root,'interop/definition.json'),'utf8'));
const id = process.argv[2];
let raw;
if (id) {
  if (!/^[\da-f-]{36}$/i.test(id)) throw Error('Expected a workflow UUID');
  const response = await fetch('http://127.0.0.1:18531/api/workflows/'+id);
  if (!response.ok) throw Error('Read draft: '+response.status);
  raw = (await response.json()).draftJson;
} else {
  raw = JSON.parse(readFileSync(resolve(root,'ui/diagram.json'),'utf8'));
}
const graph = mapToExecutionModel(id || base.workflowId, admittedSnapshotSchema.parse(raw));
writeFileSync(resolve(root,'interop/local.json'),JSON.stringify(graph,null,2));
console.log('Converted',graph.nodes.length,'nodes and',graph.edges.length,'edges to interop/local.json');
