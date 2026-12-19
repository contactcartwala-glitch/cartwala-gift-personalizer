// Run on a Cartwala theme checkout before deploying a new theme.
import {readFile, writeFile, mkdir} from 'node:fs/promises';
import {resolve, dirname} from 'node:path';
import {fileURLToPath} from 'node:url';
const root=process.argv[2];
if (!root) throw Error('Pass the Cartwala theme directory');
const kit=fileURLToPath(new URL('../storefront/advanced-cod/',import.meta.url));
const layout=resolve(root,'layout/theme.liquid');
const html=await readFile(layout,'utf8');
const count=(html.match(/{%-?\s*render\s+['"]cw-cod-review['"]/g)||[]).length;
if(count>1||!/<\/body\s*>/i.test(html)) throw Error('Review layout before installing');
const files=['assets/cw-cod-review.js','assets/cw-cod-review.css','snippets/cw-cod-review.liquid'];
const changes=[];
for(const file of files){
 const target=resolve(root,file), source=await readFile(resolve(kit,file),'utf8');
 let old;
 try {old=await readFile(target,'utf8')} catch(e){if(e.code!=='ENOENT')throw e}
 if(old===source)continue;
 if(old!==undefined&&!process.argv.includes('--replace-cod'))throw Error('Inspect existing '+file+' before using --replace-cod');
 changes.push([target,source]);
}
if(!count)changes.push([layout,html.replace(/<\/body\s*>/i,"{% render 'cw-cod-review', auto_install: true %}\n$&")]);
if(process.argv.includes('--check')&&changes.length)throw Error('COD installation incomplete');
for(const [path,value] of changes){await mkdir(dirname(path),{recursive:true});await writeFile(path,value)}
console.log('Cartwala COD files updated:',changes.length);
