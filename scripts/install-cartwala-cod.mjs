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
// Keep native full payment outside the COD dialog on Cartwala-style cart forms.
const cartPath=resolve(root,'sections/main-cart.liquid');
let cart='';
try {cart=await readFile(cartPath,'utf8')} catch(e){if(e.code!=='ENOENT')throw e}
const button=/<button\b[^>]*name=["']checkout["'][^>]*data-cw-place-order[^>]*>[^<]*<\/button>/gi;
if(!cart.includes('data-cw-direct-prepaid')){
 if((cart.match(button)||[]).length===1)changes.push([cartPath,cart.replace(button,m=>m+'\n'+"          <button type=\"submit\" name=\"checkout\" class=\"btn btn-block\" data-cw-direct-prepaid style=\"margin-top:12px;background:#fff;color:#222;border:1px solid #444\">Pay online (Prepaid)</button>\n          <p style=\"font-size:.85rem;margin:6px 0 0;text-align:center\">Go straight to secure checkout without COD.</p>")]);
 else throw Error('Map the native prepaid button to the custom cart form before publishing. See storefront/advanced-cod/prepaid-button.liquid.');
}
if(process.argv.includes('--check')&&changes.length)throw Error('COD installation incomplete');
for(const [path,value] of changes){await mkdir(dirname(path),{recursive:true});await writeFile(path,value)}
console.log('Cartwala COD files updated:',changes.length);
