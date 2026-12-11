import fs from 'node:fs';
import vm from 'node:vm';
import assert from 'node:assert/strict';
import ts from 'typescript';

let release;
const events = [];
const delayed = new Promise(resolve => { release = resolve; });
class TestFontFace {
  constructor(name, source) { this.name = name; events.push(['source', source]); }
  async load() { await delayed; events.push('loaded'); return this; }
}
const exports = {};
const context = {
  exports, URL, Map, Set, Promise, Error, FontFace: TestFontFace,
  document: { fonts: {
    add(face) { events.push(['registered', face.name]); },
    async load(value) { events.push(['measured-font', value]); },
  } },
};
vm.runInNewContext(ts.transpileModule(fs.readFileSync('app/lib/print-fonts.client.ts', 'utf8'), {
  compilerOptions: { target: ts.ScriptTarget.ES2022, module: ts.ModuleKind.CommonJS },
}).outputText, context);
const config = { customFonts: [
  { name: 'Birthday Script', url: 'https://cdn.shopify.com/files/birthday.ttf' },
  { name: 'Unused', url: 'https://cdn.shopify.com/files/unused.ttf' },
  { name: 'Untrusted', url: 'https://cdn.shopify.com.attacker.example/bad.ttf' },
] };
assert.equal(exports.printFontSources(config, ['Birthday Script', 'Untrusted']).length, 1);
let completed = false;
const pending = exports.loadPrintFonts(config, ['Birthday Script']).then(() => { completed = true; });
await Promise.resolve();
assert.equal(completed, false, 'Print generation must wait for the real font rather than measuring a fallback.');
assert.equal(events.some(event => Array.isArray(event) && event[0] === 'registered'), false);
release(); await pending;
assert.equal(completed, true);
assert(events.some(event => Array.isArray(event) && event[0] === 'measured-font'));
await exports.loadPrintFonts(config, ['Birthday Script']);
assert.equal(events.filter(event => Array.isArray(event) && event[0] === 'source').length, 1, 'Repeated downloads reuse the loaded font.');
assert.match(events[0][1], /\/app\/print-asset\?url=/);
console.log('Print font regression passed: trusted used font only, awaited load, registration, measurement, reuse.');
