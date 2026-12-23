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
const files=['assets/cw-split-review.js','assets/cw-cod-review.css','snippets/cw-split-review.liquid'];
const changes=[];
for(const file of files){
 const target=resolve(root,file), source=await readFile(resolve(kit,file),'utf8');
 let old;
 try {old=await readFile(target,'utf8')} catch(e){if(e.code!=='ENOENT')throw e}
 if(old===source)continue;
 if(old!==undefined&&!process.argv.includes('--replace-cod'))throw Error('Inspect existing '+file+' before using --replace-cod');
 changes.push([target,source]);
}
const integration="{% comment %}The COD app maintains the legacy render. Only one review may reach the page.{% endcomment %}\n  {% capture cw_split_review %}{% render 'cw-split-review', auto_install: true %}{% endcapture %}\n  {% if cw_split_review contains 'data-cw-cod-review' %}\n    {{ cw_split_review }}\n  {% elsif shop.metafields.cartwala_cod.public_settings.value.enabled %}\n    {% render 'cw-cod-review', auto_install: true %}\n  {% endif %}";
const legacy=/{%-?\s*render\s+['"]cw-cod-review['"][^%]*%}/g;
if (!html.includes(integration)) {
 if (html.includes("cw-split-review")) throw Error("Inspect existing split review before deploying");
 changes.push([layout,count ? html.replace(legacy,()=>integration) : html.replace(/<\/body\s*>/i,()=>integration+"\n</body>")]);
}
// Migrate only recognized Cartwala controls. An unknown cart must be mapped before rollout.
for(const [file,fragment,legacy] of [
 ['sections/main-cart.liquid','prepaid-button.liquid',/^ *<button type="submit" name="checkout" class="btn btn-primary btn-block" data-cw-place-order>Place Order<\/button>\n(?: *<button [^>\n]*data-cw-direct-prepaid[^>\n]*>[^<]*<\/button>\n *<p [^\n]*>Go straight to secure checkout without COD\.<\/p>\n)?/gm],
 ['snippets/cart-drawer.liquid','drawer-buttons.liquid',/^ *<a href="\/checkout" class="btn btn-primary btn-block" data-cw-place-order[^>\n]*>Place Order<\/a>\n/gm]
]){
 const target=resolve(root,file), original=await readFile(target,'utf8');
 const pair=await readFile(resolve(kit,fragment),'utf8');
 const result=original.replace(legacy,()=>pair);
 if(!result.includes(pair.trim()) || ['data-cw-direct-prepaid','data-cw-advanced-cod','data-cw-place-order'].some(attr=>result.split(attr).length!==2))
   throw Error('Map a single prepaid and COD pair before publishing '+file);
 if(result!==original) changes.push([target,result]);
}
if(process.argv.includes('--check')&&changes.length)throw Error('COD installation incomplete');
for(const [path,value] of changes){await mkdir(dirname(path),{recursive:true});await writeFile(path,value)}
console.log('Cartwala COD files updated:',changes.length);
