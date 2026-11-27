// 三类课件共用的图片操作：图层拆分、压缩成 WebP。
import fs from 'node:fs';
import path from 'node:path';
import sharp from 'sharp';
import { generateImage, download, pngSize } from './ark.mjs';

export const STAGE_WIDTH = 1920; // 学生端画面按这个宽度准备素材

// 把 dir/scene.png 拆成底图和图层并下载到 dir。场景图从本地文件读取，
// 不依赖 24 小时就过期的图片链接，所以隔天重试也可以。
// textRecognition 为 true 时，规整文字图层会带上 OCR 结果（layer.ocr）。
export async function splitLayers(dir, { prompt, maxImages, textRecognition = false }) {
  const scene = fs.readFileSync(path.join(dir, 'scene.png'));
  const res = await generateImage({
    prompt,
    image: `data:image/png;base64,${scene.toString('base64')}`,
    layer_decomposition: true,
    layer_decomposition_options: { max_images: Math.max(2, Math.min(100, maxImages)), text_recognition: textRecognition },
    size: '2K',
    output_format: 'png',
    watermark: false,
  });
  const items = (res.data || []).filter((d) => d.url).sort((a, b) => (a.z_index || 0) - (b.z_index || 0));
  const baseItem = items.find((d) => !d.z_index);
  if (!baseItem || items.length < 2) throw new Error('图层拆分没有返回底图或图层');

  const baseBuf = await download(baseItem.url, path.join(dir, 'base.png'));
  const m = /^(\d+)x(\d+)$/.exec(baseItem.size || '');
  const size = pngSize(baseBuf) || (m && { width: +m[1], height: +m[2] });
  if (!size) throw new Error('无法确定底图尺寸');

  const layers = [];
  await Promise.all(
    items
      .filter((d) => d !== baseItem && d.bounding_box?.normalized?.length === 4)
      .map(async (d) => {
        const file = `layer-${String(d.z_index).padStart(2, '0')}.png`;
        await download(d.url, path.join(dir, file));
        layers.push({
          id: d.z_index,
          file,
          box: d.bounding_box.normalized, // [left, top, right, bottom]，0–1000
          rawName: d.name || '',
          rawDescription: d.description || '',
          ...(d.text_recognition ? { ocr: d.text_recognition } : {}),
        });
      }),
  );
  return { base: 'base.png', ...size, layers: layers.sort((a, b) => a.id - b.id), usage: res.usage || null };
}

// 把 dir 里的一张 PNG / JPEG 转成 WebP 并删除原图，返回新文件名。已经是 WebP 的原样返回。
export async function toWebp(dir, name, width, { alpha = false } = {}) {
  if (name.endsWith('.webp')) return name;
  const out = name.replace(/\.\w+$/, '.webp');
  const src = path.join(dir, name);
  await sharp(src)
    .resize({ width, withoutEnlargement: true })
    .webp(alpha ? { quality: 85, alphaQuality: 90 } : { quality: 82 })
    .toFile(path.join(dir, out));
  fs.rmSync(src);
  return out;
}

// 图层在画面里通常只占一小块，而模型会把它放大到接近 2K，所以按实际显示大小缩小。
// 留 1.5 倍余量，高分屏和点击放大时仍然清晰。
export async function packLayers(dir, lesson) {
  lesson.base = await toWebp(dir, lesson.base, STAGE_WIDTH);
  lesson.scene = await toWebp(dir, lesson.scene, 1280);
  for (const l of lesson.layers) {
    const width = Math.max(96, Math.ceil(((l.box[2] - l.box[0]) / 1000) * STAGE_WIDTH * 1.5));
    l.file = await toWebp(dir, l.file, width, { alpha: true });
  }
}

// 给对话模型看的缩小版图片（data URL），足够辨认内容，请求也小得多。
export async function previewDataUrl(file) {
  const buf = await sharp(file).resize({ width: 1280, withoutEnlargement: true }).jpeg({ quality: 80 }).toBuffer();
  return `data:image/jpeg;base64,${buf.toString('base64')}`;
}

// 文生图并保存为 dir/name（扩展名决定输出格式：.png 或 .jpg）。传入 image 时是对那张图的编辑。
export async function drawTo(dir, name, prompt, image, size = '2K') {
  const request = {
    prompt,
    ...(image ? { image } : {}),
    size,
    output_format: name.endsWith('.png') ? 'png' : 'jpeg',
    background: 'opaque',
    watermark: false,
  };
  // 平台的内容审核偶尔会误拦正常的教学插画（实测“土里的菜豆种子”被判为版权问题）。
  // 同一个提示词每次画出来的图不同，所以被拦时原样再试一次。
  const res = await generateImage(request).catch((e) => {
    if (!/SensitiveContentDetected/.test(e.message)) throw e;
    return generateImage(request);
  });
  const url = res.data?.[0]?.url;
  if (!url) throw new Error('生图没有返回图片');
  return download(url, path.join(dir, name));
}
