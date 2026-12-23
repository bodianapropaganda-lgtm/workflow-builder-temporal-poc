// Run from the checkout root. The community/ directory is a dedicated build workspace.
const fs = require('node:fs');
const {execFileSync,spawnSync} = require('node:child_process');
const path = require('node:path');
process.chdir(__dirname);
const rev = 'e06dd7348d173aa90964862e0a3e4a3c85820afc';
if (!fs.existsSync('community')) {
  execFileSync('git',['clone','--no-checkout','https://github.com/synergycodes/workflowbuilder.git','community'],{stdio:'inherit'});
  execFileSync('git',['-C','community','checkout','--detach',rev],{stdio:'inherit'});
}
function git(...args) {return execFileSync('git',['-C','community',...args],{encoding:'utf8'}).trim();}
if (git('rev-parse','HEAD') !== rev) throw Error('Use a dedicated community/ checkout at '+rev);
const patch = path.resolve('patches/loop-core.patch');
if (spawnSync('git',['-C','community','apply','--reverse','--check',patch]).status !== 0) {
  git('apply','--check',patch);
  git('apply',patch);
}
const data = 'community/apps/ai-studio/src/data/';
const palette = data+'node-types.ts';
const current = fs.readFileSync(palette,'utf8');
if (!current.includes("from './fixing-steps'")) {
  const marker = 'export const aiStudioNodeTypes: PaletteItemOrGroup[] = [';
  if (!current.includes(marker)) throw Error('Unexpected palette version');
  fs.writeFileSync(palette, "import { fixingSteps } from './fixing-steps';\n" +
    current.replace(marker,marker+"\n  {label:'Фиксинг', isOpen:true, groupItems:fixingSteps},"));
}
fs.copyFileSync('ui/fixing-steps.ts', data+'fixing-steps.ts');
fs.cpSync('probe','community/apps/execution-worker/interop-probe',{recursive:true});
fs.copyFileSync('ui/convert.ts','community/apps/backend/convert.ts');
console.log('Prepared Workflow Builder '+rev);
