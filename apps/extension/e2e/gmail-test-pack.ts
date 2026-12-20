import { encodeBackup, decodeBackup } from '../src/backup/codec';
import { prepareMedia } from '../src/media/prepareMedia';
import type { Snippet } from '@fillin/shared';

/** Synthetic fixture only: alternating blue/yellow 64px GIF; no user assets. */
function animatedGif(): Blob {
  const bytes: number[] = [];
  const put = (...values: number[]) => bytes.push(...values);
  put(
    ...new TextEncoder().encode('GIF89a'),
    64,
    0,
    64,
    0,
    0x80,
    0,
    0,
    36,
    87,
    245,
    241,
    199,
    68,
  );
  put(
    0x21,
    0xff,
    11,
    ...new TextEncoder().encode('NETSCAPE2.0'),
    3,
    1,
    0,
    0,
    0,
  );
  for (const color of [0, 1]) {
    put(0x21, 0xf9, 4, 0, 50, 0, 0, 0, 0x2c, 0, 0, 0, 0, 64, 0, 64, 0, 0, 2);
    const compressed: number[] = [];
    let buffer = 0,
      bits = 0;
    const code = (value: number) => {
      buffer |= value << bits;
      bits += 3;
      while (bits >= 8) {
        compressed.push(buffer & 255);
        buffer >>>= 8;
        bits -= 8;
      }
    };
    for (let pixel = 0; pixel < 64 * 64; pixel++) {
      code(4);
      code(color);
    }
    code(5);
    if (bits) compressed.push(buffer & 255);
    for (let start = 0; start < compressed.length; start += 255) {
      const part = compressed.slice(start, start + 255);
      put(part.length, ...part);
    }
    put(0);
  }
  put(0x3b);
  return new Blob([Uint8Array.from(bytes)], { type: 'image/gif' });
}
export async function createGmailTestPack() {
  const png = await (await fetch(chrome.runtime.getURL('icon48.png'))).blob();
  const bitmap = await createImageBitmap(png);
  let jpeg: Blob;
  try {
    const canvas = new OffscreenCanvas(bitmap.width, bitmap.height);
    canvas.getContext('2d')!.drawImage(bitmap, 0, 0);
    jpeg = await canvas.convertToBlob({ type: 'image/jpeg' });
  } finally {
    bitmap.close();
  }
  const assets = await Promise.all(
    [png, jpeg, animatedGif()].map((blob) => prepareMedia(blob)),
  );
  const now = Date.now();
  const base = { tags: ['fillin-gmail-test'], createdAt: now, updatedAt: now };
  const snippets: Snippet[] = [
    {
      ...base,
      id: 'gmail-test-plain-b72e',
      trigger: '/gmail_plain_b72e',
      content: 'Hello from the synthetic Fillin test.',
    },
    {
      ...base,
      id: 'gmail-test-lines-b72e',
      trigger: '/gmail_lines_b72e',
      content:
        'First synthetic line\nSecond synthetic line 🐴\nThird synthetic line',
    },
    ...assets.map((asset, index): Snippet => ({
      ...base,
      kind: 'media',
      mediaVersion: 1,
      id: `gmail-test-media-${index}-b72e`,
      trigger: `/gmail_${['png', 'jpeg', 'gif'][index]}_b72e`,
      content: '',
      assetId: asset.assetId,
      mime: asset.mime,
      byteSize: asset.byteSize,
      width: asset.width,
      height: asset.height,
      frameCount: asset.frameCount,
      originalFilename: `fillin-gmail-test.${['png', 'jpg', 'gif'][index]}`,
      caption: `Synthetic Fillin ${['PNG', 'JPEG', 'animated GIF'][index]} test.`,
      alt: 'Synthetic Fillin test image',
    })),
  ];
  const zip = await encodeBackup(snippets, assets);
  const decoded = await decodeBackup(zip);
  return {
    bytes: Array.from(new Uint8Array(await zip.arrayBuffer())),
    snippets: decoded.snippets.map((snippet) => ({
      trigger: snippet.trigger,
      kind: snippet.kind ?? 'text',
    })),
    assets: decoded.assets.map((asset) => ({
      assetId: asset.assetId,
      mime: asset.mime,
      frameCount: asset.frameCount,
    })),
  };
}
