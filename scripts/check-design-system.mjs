import { readFile, readdir } from 'node:fs/promises';
import { extname, join, relative } from 'node:path';

const root = process.cwd();
const cssPath = join(root, 'apps/web/src/app/globals.css');
const sourceRoot = join(root, 'apps/web/src');
const css = await readFile(cssPath, 'utf8');
const errors = [];

function lineOf(source, index) {
  return source.slice(0, index).split('\n').length;
}

function report(file, source, match, message) {
  errors.push(`${relative(root, file)}:${lineOf(source, match.index)} ${message}: ${match[0]}`);
}

const tokenBoundary = css.indexOf('* { box-sizing');
if (tokenBoundary < 0) errors.push('globals.css: token boundary not found');
const componentCss = tokenBoundary < 0 ? css : css.slice(tokenBoundary);

for (const match of componentCss.matchAll(/#[0-9a-f]{3,8}\b|rgba?\([^)]*\)/gi)) {
  report(cssPath, css, {...match,index:(match.index ?? 0)+tokenBoundary}, match[0].startsWith('#')
    ? 'raw color outside the token registry' : 'raw rgb color outside the token registry');
}
for (const match of componentCss.matchAll(/\b(?:\d*\.)?\d+(?:ms|s)\b/gi)) {
  report(cssPath, css, {...match,index:(match.index ?? 0)+tokenBoundary}, 'raw motion duration outside the token registry');
}
for (const match of componentCss.matchAll(/font-family\s*:\s*([^;]+);/gi)) {
  if (!match[1].trim().startsWith('var(')) {
    report(cssPath, css, {...match,index:(match.index ?? 0)+tokenBoundary}, 'font family must reference a design token');
  }
}

const definitions = new Set([...css.matchAll(/(--[a-z0-9-]+)\s*:/gi)].map((match) => match[1]));
for (const match of css.matchAll(/var\((--[a-z0-9-]+)\)/gi)) {
  if (!definitions.has(match[1])) report(cssPath, css, match, 'undefined design token');
}
const requiredTokens = [
  '--font-sans','--font-mono','--color-primary','--color-primary-hover','--color-on-primary',
  '--color-success','--color-warning','--color-danger','--color-background','--color-surface',
  '--color-foreground','--color-muted','--color-muted-foreground','--color-border',
  '--color-border-input-soft','--motion-fast','--motion-normal','--motion-slow','--motion-reduced',
];
for (const token of requiredTokens) if (!definitions.has(token)) errors.push(`globals.css: required token ${token} is missing`);

async function sourceFiles(directory) {
  const entries = await readdir(directory, {withFileTypes:true});
  const files = [];
  for (const entry of entries) {
    const path = join(directory, entry.name);
    if (entry.isDirectory()) files.push(...await sourceFiles(path));
    else if (['.ts','.tsx'].includes(extname(entry.name))) files.push(path);
  }
  return files;
}

for (const file of await sourceFiles(sourceRoot)) {
  const source = await readFile(file, 'utf8');
  for (const match of source.matchAll(/\bstyle\s*=\s*\{\{/g)) report(file, source, match, 'inline styles bypass the design system');
  for (const match of source.matchAll(/#[0-9a-f]{3,8}\b|rgba?\([^)]*\)/gi)) report(file, source, match, 'raw color in component source');
  for (const match of source.matchAll(/className\s*=\s*["'`][^"'`]*\[[^\]]+\][^"'`]*["'`]/g)) {
    report(file, source, match, 'arbitrary Tailwind value is not an approved component variant');
  }
}

if (errors.length) {
  process.stderr.write(`Design-system gate failed (${errors.length}):\n${errors.map((item)=>`- ${item}`).join('\n')}\n`);
  process.exitCode = 1;
} else {
  process.stdout.write(`Design-system gate passed: ${definitions.size} tokens; no raw component colors, motion durations, inline styles, or arbitrary Tailwind values.\n`);
}
