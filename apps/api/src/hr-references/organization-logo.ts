import { BadRequestException } from '@nestjs/common';
import { SaxesParser } from 'saxes';
import sharp from 'sharp';
import { validateUpload } from '../documents/file-validation';

const MAX_BYTES = 2 * 1024 * 1024;
const SVG_NS = 'http://www.w3.org/2000/svg';
const tags = new Set('svg g defs title desc metadata path rect circle ellipse line polyline polygon text tspan textPath use symbol clipPath mask pattern linearGradient radialGradient stop filter feBlend feColorMatrix feComponentTransfer feComposite feConvolveMatrix feDiffuseLighting feDisplacementMap feDistantLight feDropShadow feFlood feFuncA feFuncB feFuncG feFuncR feGaussianBlur feMerge feMergeNode feMorphology feOffset fePointLight feSpecularLighting feSpotLight feTile feTurbulence style'.split(' '));

function validateSvg(buffer: Buffer): void {
  const xml = new TextDecoder('utf-8', { fatal: true }).decode(buffer);
  const parser = new SaxesParser({ xmlns: true });
  let count = 0;
  let depth = 0;
  const reject = () => { throw new Error('Unsupported SVG content'); };
  // Only local references are allowed. CSS escapes and at-rules cannot obscure URLs.
  const checkValue = (value: string) => {
    if (/[\\@]/.test(value)) reject();
    for (const match of value.matchAll(/url\s*\(([^)]*)\)/gi)) {
      const target = match[1]!.trim().replace(/^['"]|['"]$/g, '');
      if (!/^#[A-Za-z_][\w:.-]*$/.test(target)) reject();
    }
  };
  parser.on('doctype', reject);
  parser.on('processinginstruction', reject);
  parser.on('error', reject);
  parser.on('opentag', (node) => {
    if (++count > 10000 || ++depth > 64 || !tags.has(node.local) || node.uri !== SVG_NS) reject();
    if (count === 1 && node.local !== 'svg') reject();
    for (const attr of Object.values(node.attributes)) {
      if (attr.prefix === 'xmlns' || attr.name === 'xmlns') continue;
      if (/^on/i.test(attr.local) || attr.name === 'xml:base') reject();
      if (attr.local === 'href' && !/^#[A-Za-z_][\w:.-]*$/.test(attr.value)) reject();
      checkValue(attr.value);
    }
  });
  parser.on('closetag', () => { depth--; });
  parser.on('text', checkValue);
  parser.on('cdata', checkValue);
  parser.write(xml).close();
  if (!count) reject();
}

/** SVG is never served as active markup; only the rendered PNG is persisted. */
export async function prepareOrganizationLogo(file: Pick<Express.Multer.File, 'buffer' | 'mimetype' | 'originalname'>): Promise<{ content: Buffer; mime: string }> {
  if (!file.buffer.length || file.buffer.length > MAX_BYTES)
    throw new BadRequestException('Выберите PNG, JPG или SVG размером до 2 МБ');
  const svg = /\.svg$/i.test(file.originalname) && ['image/svg+xml', 'application/octet-stream', ''].includes(file.mimetype);
  if (!svg) {
    if (!['image/png', 'image/jpeg'].includes(file.mimetype))
      throw new BadRequestException('Выберите PNG, JPG или SVG размером до 2 МБ');
    const mime = validateUpload(file.originalname, file.mimetype, file.buffer);
    return { content: file.buffer, mime };
  }
  try {
    validateSvg(file.buffer);
    const content = await sharp(file.buffer, { limitInputPixels: 16_777_216, unlimited: false })
      .resize({ width: 2048, height: 2048, fit: 'inside', withoutEnlargement: true })
      .png().timeout({ seconds: 5 }).toBuffer();
    if (content.length > MAX_BYTES) throw new Error('Rendered logo too large');
    return { content, mime: 'image/png' };
  } catch {
    throw new BadRequestException('Не удалось обработать SVG. Используйте самостоятельный SVG без скриптов, внешних изображений и ссылок либо загрузите PNG.');
  }
}
