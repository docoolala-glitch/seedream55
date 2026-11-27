// “图解标签”课件：让 Seedream 5.5 画一张带文字标注的图解，再用图层拆分 + 富文本 OCR
// 把每个标签拆成独立图层，并拿到标签的文字和位置。学生端据此做“标签填空”。
import fs from 'node:fs';
import path from 'node:path';
import { chatJSON, CARD_MODEL } from './ark.mjs';
import { drawTo, splitLayers, packLayers, previewDataUrl } from './images.mjs';

const PLAN_SYSTEM = `你是中小学老师，正在策划一张用于“标签填空”练习的教学图解（结构图、剖面图、示意图）。
图解上的每个结构都有一条引线和一个文字标签；之后会把标签抽走，让学生把名称拖回正确的位置。
只输出一个 JSON 对象，不要输出其他内容：
{
  "title": "课件标题，12 字以内",
  "intro": "给学生看的一句话导语，30 字以内",
  "labels": ["标签1", "标签2", ...],
  "imagePrompt": "给图片生成模型的中文提示词"
}
要求：
- labels 是图解中要标注的结构名称，数量严格等于老师要求的数量，互不相同，每个不超过 6 个字（英语学科用不超过 3 个词的英文），必须是课程标准里的规范名称。
- imagePrompt 必须写清楚：
  1. 16:9 横版，教科书风格的图解，白色背景，扁平矢量插画，主体居中，四周留出空白放标签；
  2. 主体的整体形态，以及每个要标注的结构长什么样、在什么位置，结构关系必须科学、准确；
  3. 每个结构各引出一条细直的黑色引线，引线末端在主体外侧的空白处标注名称，并把所有标签逐个用引号列出；
  4. 标签文字使用规整的黑色黑体字，横排，大小一致，彼此不重叠，也不压在主体上；
  5. 除这些标签外不出现其他任何文字、数字、标题和水印。`;

const CARD_SYSTEM = `你是中小学老师，正在为一张教学图解的每个标签写说明。老师会给你图解图片、主题、年级和标签列表。
只输出一个 JSON 对象，不要输出其他内容：
{ "labels": [ { "text": "标签原文", "fact": "说明", "clue": "提示" } ] }
要求：
- 每个标签都要有一条，text 与输入完全一致。
- fact：这个结构的功能或特点，40 字以内，适合该年级，必须科学、准确，不确定的内容不要写。
- clue：学生放错位置时给的提示，描述它的功能或位置特征，30 字以内，不能出现标签里的字。`;

// 只保留文字里的汉字、字母和数字，用来比较 OCR 结果和计划的标签（OCR 偶尔会把引线识别成“-”）。
const bare = (s) => String(s || '').replace(/[^\p{L}\p{N}]/gu, '').toLowerCase();

export function labelSteps(lesson, dir) {
  return {
    // 1. 策划图解
    async planning() {
      const plan = await chatJSON(
        PLAN_SYSTEM,
        `学科：${lesson.subject}\n主题：${lesson.topic}\n年级：${lesson.grade}\n标签数量：${lesson.count}`,
        CARD_MODEL,
      );
      const labels = Array.isArray(plan.labels) ? [...new Set(plan.labels.map((x) => String(x).trim()).filter(Boolean))] : [];
      if (labels.length < 3 || !plan.imagePrompt) throw new Error('图解策划结果不完整');
      lesson.title = String(plan.title || lesson.topic).slice(0, 30);
      lesson.intro = String(plan.intro || '');
      lesson.objects = labels;
      lesson.imagePrompt = String(plan.imagePrompt);
    },

    // 2. 画带标签的图解
    async drawing() {
      await drawTo(dir, 'scene.png', lesson.imagePrompt);
      lesson.scene = 'scene.png';
    },

    // 3. 把文字标签拆成图层，并识别文字
    async splitting() {
      const split = await splitLayers(dir, {
        prompt: '把图中的每一个文字标签各拆分为一个独立图层（只包含文字本身）；图解主体、所有引线和背景都保留在底图中，不要拆分。',
        maxImages: lesson.count + 6,
        textRecognition: true,
      });
      // 模型拆出来的文字图层不可靠（实测会丢掉紧挨引线的那个字），所以只取 OCR 给出的文字、位置和颜色，
      // 文字由学生端页面自己画出来；文字图层的图片直接丢弃。
      const unused = new Set(lesson.objects);
      const labels = [];
      const others = [];
      for (const l of split.layers) {
        const seen = bare(l.ocr?.text) || bare(/[“"「](.+?)[”"」]/.exec(l.rawName)?.[1]);
        if (!seen) {
          delete l.ocr;
          others.push(l); // 不是文字图层，学生端会把它当作图解的一部分原样显示
          continue;
        }
        // 优先对上计划里的标签；对不上就用识别到的文字（OCR 偶尔会把引线识别成“-”）
        const planned = [...unused].find((p) => seen === bare(p)) || [...unused].find((p) => seen.includes(bare(p)));
        if (planned) unused.delete(planned);
        // 标签实际所在的位置：OCR 给出的各行文字框合并起来，比图层的包围框紧得多
        const lines = (l.ocr?.lines || []).map((x) => x.bounding_box?.normalized).filter((b) => b?.length === 4);
        const style = l.ocr?.lines?.[0]?.runs?.[0]?.style || {};
        labels.push({
          id: l.id,
          text: planned || (l.ocr?.text || '').replace(/^[\s\-—_·.]+|[\s\-—_·.]+$/g, '') || seen,
          slot: lines.length
            ? [Math.min(...lines.map((b) => b[0])), Math.min(...lines.map((b) => b[1])), Math.max(...lines.map((b) => b[2])), Math.max(...lines.map((b) => b[3]))]
            : l.box,
          color: /^#[0-9a-f]{6}$/i.test(style.foreground_color || '') ? style.foreground_color : '#000000',
        });
        fs.rmSync(path.join(dir, l.file), { force: true });
      }
      if (labels.length < 3) throw new Error(`只识别出 ${labels.length} 个文字标签，无法做标签填空`);
      Object.assign(lesson, split, { layers: others, labels });
    },

    // 4. 给每个标签写说明
    async writing() {
      const labels = lesson.labels;
      const out = await chatJSON(
        CARD_SYSTEM,
        [
          { type: 'image_url', image_url: { url: await previewDataUrl(path.join(dir, lesson.scene)) } },
          {
            type: 'text',
            text: `学科：${lesson.subject}\n主题：${lesson.topic}\n年级：${lesson.grade}\n标签列表：${JSON.stringify([...new Set(labels.map((l) => l.text))])}`,
          },
        ],
        CARD_MODEL,
      );
      const cards = Array.isArray(out.labels) ? out.labels : [];
      if (!cards.length) throw new Error('标签说明内容为空');
      for (const l of labels) {
        const c = cards.find((x) => bare(x.text) === bare(l.text));
        l.fact = String(c?.fact || '');
        l.clue = String(c?.clue || '');
      }
    },

    // 5. 压缩图片
    packing: () => packLayers(dir, lesson),
  };
}
