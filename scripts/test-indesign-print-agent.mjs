import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import vm from 'node:vm';

const path = new URL('../apps/indesign-print-agent/ttl_hr_print_agent.jsx', import.meta.url);
const source = readFileSync(path, 'utf8')
  .replace(/^#target.*$/m, '')
  .replace(/try \{ main\(\); \}[\s\S]*$/, '');
new Function(source);

const context = {JSON: undefined};
vm.createContext(context);
vm.runInContext(source, context);

const input = '{"name":"Санҷиш","items":[1,-2.5e2,true,false,null],"escaped":"a\\nb"}';
const parsed = context.parseJsonFallback(input);
assert.equal(parsed.name, 'Санҷиш');
assert.deepEqual(Array.from(parsed.items), [1, -250, true, false, null]);
assert.equal(parsed.escaped, 'a\nb');

const serialized = context.stringifyJsonFallback(parsed, []);
const roundtrip = context.parseJsonFallback(serialized);
assert.equal(roundtrip.name, parsed.name);
assert.equal(roundtrip.escaped, parsed.escaped);
assert.deepEqual(Array.from(roundtrip.items), [1, -250, true, false, null]);

assert.throws(() => context.parseJsonFallback('{"x":1,"x":2}'), /Duplicate object key/);
assert.throws(() => context.parseJsonFallback('{"x":1} trailing'), /Trailing content/);
assert.throws(() => context.parseJsonFallback('"\u0001"'), /Control character/);
const cyclic = {};
cyclic.self = cyclic;
assert.throws(() => context.stringifyJsonFallback(cyclic, []), /cyclic JSON/);

assert.equal(context.safeHttpsUrl('https://hr.madibaev.online/api/v1/photo?id=1&size=2', 'URL'), 'https://hr.madibaev.online/api/v1/photo?id=1&size=2');
assert.throws(() => context.safeHttpsUrl('https://hr.madibaev.online/"&whoami', 'URL'), /safe HTTPS URL/);
assert.throws(() => context.safeHttpsUrl('https://hr.madibaev.online/photo\nwhoami', 'URL'), /safe HTTPS URL/);
assert.equal(context.commandQuote('C:\\Program Files\\curl.exe'), '"C:\\Program Files\\curl.exe"');
assert.throws(() => context.commandQuote('value" & whoami'), /Unsafe Windows command argument/);
assert.throws(() => context.commandQuote('value\r\nwhoami'), /Unsafe Windows command argument/);
assert.throws(() => context.curlGetPhoto({},'https://hr.madibaev.online/photo','bad token',{}), /Photo download token is invalid/);

process.stdout.write('InDesign Print Agent compatibility tests passed.\n');
