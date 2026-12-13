import { readFile } from 'node:fs/promises';
import { join } from 'node:path';
import { openSync } from 'fontkit';

const root = process.cwd();
const weights = [400,500,600,700];
const glyphs = [...'ҒғӢӣҚқӮӯҲҳҶҷ'];
const layout = await readFile(join(root,'apps/web/src/app/layout.tsx'),'utf8');
const errors = [];

for (const weight of weights) {
  const expectedImport=`@fontsource/fira-sans/${weight}.css`;
  if (!layout.includes(expectedImport)) errors.push(`layout.tsx does not import ${expectedImport}`);
  const fontPath=join(root,'apps/web/node_modules/@fontsource/fira-sans/files',
    `fira-sans-cyrillic-ext-${weight}-normal.woff2`);
  let font;
  try { font=openSync(fontPath); }
  catch (error) { errors.push(`cannot open Fira Sans ${weight}: ${error instanceof Error ? error.message : 'unknown error'}`); continue; }
  for (const glyph of glyphs) {
    if (!font.hasGlyphForCodePoint(glyph.codePointAt(0))) errors.push(`Fira Sans ${weight} is missing ${glyph}`);
  }
}

if (/https?:\/\//.test(layout)) errors.push('layout.tsx loads a remote font; fonts must be self-hosted');

if (errors.length) {
  process.stderr.write(`Tajik glyph gate failed (${errors.length}):\n${errors.map((item)=>`- ${item}`).join('\n')}\n`);
  process.exitCode=1;
} else {
  process.stdout.write(`Tajik glyph gate passed: ${glyphs.join(' ')} in Fira Sans weights ${weights.join(', ')}.\n`);
}
