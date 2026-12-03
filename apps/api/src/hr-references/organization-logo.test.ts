import { test } from 'node:test';
import assert from 'node:assert/strict';
import sharp from 'sharp';
import { prepareOrganizationLogo } from './organization-logo';

const svg = (body: string) => Buffer.from(`<svg xmlns="http://www.w3.org/2000/svg" width="64" height="32">${body}</svg>`);
const file = (buffer: Buffer, mimetype='image/svg+xml') => ({originalname:'brand.svg',mimetype,buffer});

test('SVG becomes a transparent PNG with correct dimensions and colors', async () => {
  const result = await prepareOrganizationLogo(file(svg('<rect width="16" height="16" fill="#ff0000"/>')));
  assert.equal(result.mime,'image/png');
  const meta = await sharp(result.content).metadata();
  assert.equal(meta.width,64); assert.equal(meta.height,32); assert.equal(meta.hasAlpha,true);
  const {data,info} = await sharp(result.content).ensureAlpha().raw().toBuffer({resolveWithObject:true});
  assert.deepEqual([...data.subarray(0,4)],[255,0,0,255]);
  assert.equal(data[(info.width*info.height-1)*4+3],0);
});

test('SVG supports local gradients, CSS, UTF-8 titles and missing browser MIME',async()=>{
  const result = await prepareOrganizationLogo(file(svg('<title>Логотип ТТЛ</title><defs><linearGradient id="g"><stop stop-color="red"/><stop offset="1" stop-color="blue"/></linearGradient></defs><style>.brand { fill: url("#g"); }</style><rect class="brand" width="64" height="32"/>'),''));
  assert.equal((await sharp(result.content).metadata()).format,'png');
});

test('SVG rejects active content, external resources, entities and malformed images',async()=>{
  for(const body of [
    '<script>alert(1)</script>', '<rect onload="alert(1)"/>',
    '<image href="file:///etc/passwd"/>', '<use href="https://example.com/image.svg#x"/>',
    '<rect fill="url(https://example.com/pattern)"/>',
    '<style>@import "https://example.com/style.css";</style>',
    '<foreignObject><div>HTML</div></foreignObject>',
    '<g xml:base="https://example.com/"><use href="#x"/></g>',
    '<rect fill="url(&#104;ttps://example.com/pattern)"/>', '<g>',
  ]) await assert.rejects(prepareOrganizationLogo(file(svg(body))));
  await assert.rejects(prepareOrganizationLogo(file(Buffer.from('<!DOCTYPE svg [<!ENTITY x SYSTEM "file:///etc/passwd">]><svg xmlns="http://www.w3.org/2000/svg">&x;</svg>'))));
  await assert.rejects(prepareOrganizationLogo(file(Buffer.from('<svg xmlns="http://www.w3.org/2000/svg" width="999999" height="999999"/>'))));
});

test('PNG and JPEG remain accepted without changing the uploaded content',async()=>{
  for(const format of ['png','jpeg'] as const){
    const buffer=await sharp({create:{width:8,height:8,channels:3,background:'blue'}})[format]().toBuffer();
    const result=await prepareOrganizationLogo({originalname:`logo.${format}`,mimetype:`image/${format}`,buffer});
    assert.deepEqual(result.content,buffer);assert.equal(result.mime,`image/${format}`);
  }
});
