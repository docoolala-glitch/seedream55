// 生成独立的静态演示站点 docs/：不需要服务端，也不调用任何模型，可直接用 GitHub Pages 托管。
// 用法：npm run demo
// 它把学生端页面和下面列出的课件复制到 docs/，并生成一个课件画廊首页。
import fs from 'node:fs';
import path from 'node:path';

const ROOT = path.resolve(import.meta.dirname, '..');
const OUT = path.join(ROOT, 'docs');

// 要放进演示站的课件。subject 用来补上早期课件缺少的学科字段。
const DEMOS = [
  { id: 'mwz5b11i2bf6ac' }, // 图解标签：花的结构
  { id: 'mwz5n38s68c0d4' }, // 图解标签：火山的内部结构
  { id: 'mwz5n38673da6f' }, // 过程时间轴：菜豆的一生
  { id: 'mwz5n38q809827' }, // 过程时间轴：蝴蝶的一生
  { id: 'mwymzuu14b6856', subject: '科学' },
  { id: 'mwyngkq51f78f0', subject: '科学' },
  { id: 'mwyo7taie1e20d' },
  { id: 'mwyo7tbb3b595f' },
  { id: 'mwyo7tbd2a3e66' },
  { id: 'mwyodtrof2b591' },
  { id: 'o2testmwynu8sp', subject: '化学' },
  { id: 'mwyodtrm84e9bc' },
  { id: 'mwyodtrq8758a4' },
];
// “框选编辑”实验用到的图片（都在制取氧气那份课件的目录里）
const EDIT_LESSON = 'o2testmwynu8sp';
const EDITS = [
  { file: 'scene.webp', title: '原图', note: '模型第一次生成的装置图。铁夹夹在了试管底部，是错的。' },
  { file: 'edit-clamp.jpg', title: '修正铁夹', note: '框选铁架台和试管，让铁夹改夹在靠近管口处。' },
  { file: 'edit-cotton.jpg', title: '去掉棉花', note: '只框选试管口，去掉棉花，其余画面完全不变。' },
  { file: 'edit-tilt.jpg', title: '试管口朝上', note: '把试管改成管口朝上，导管自动改道接入水槽。' },
];

const esc = (s) => String(s ?? '').replace(/[&<>"]/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' }[c]));

fs.rmSync(OUT, { recursive: true, force: true });
fs.mkdirSync(path.join(OUT, 'lessons'), { recursive: true });
fs.writeFileSync(path.join(OUT, '.nojekyll'), '');
for (const f of ['play.html', 'play.js', 'label.html', 'label.js', 'process.html', 'process.js', 'style.css']) fs.copyFileSync(path.join(ROOT, 'public', f), path.join(OUT, f));

const lessons = [];
for (const demo of DEMOS) {
  const src = path.join(ROOT, 'lessons', demo.id);
  if (!fs.existsSync(path.join(src, 'lesson.json'))) {
    console.warn(`跳过 ${demo.id}：本地没有这份课件`);
    continue;
  }
  const lesson = JSON.parse(fs.readFileSync(path.join(src, 'lesson.json'), 'utf8'));
  if (lesson.status !== 'ready') {
    console.warn(`跳过 ${demo.id}：课件还没有生成完成`);
    continue;
  }
  lesson.subject = lesson.subject || demo.subject || '科学';
  const dst = path.join(OUT, 'lessons', demo.id);
  fs.mkdirSync(dst);
  // 只复制课件实际引用的文件
  const files = lesson.type === 'process' ? lesson.steps.map((s) => s.file) : [lesson.scene, lesson.base, ...lesson.layers.map((l) => l.file)];
  for (const f of new Set(files)) fs.copyFileSync(path.join(src, f), path.join(dst, f));
  fs.writeFileSync(path.join(dst, 'lesson.json'), JSON.stringify(lesson, null, 2));
  lessons.push(lesson);
}

const editDir = path.join(ROOT, 'lessons', EDIT_LESSON);
const edits = EDITS.filter((e) => fs.existsSync(path.join(editDir, e.file)) && fs.existsSync(path.join(OUT, 'lessons', EDIT_LESSON)));
for (const e of edits) fs.copyFileSync(path.join(editDir, e.file), path.join(OUT, 'lessons', EDIT_LESSON, e.file));

// 三类课件各自的页面、规模说明和玩法
const KINDS = {
  scene: (l) => ({ page: 'play.html', size: `${l.layers.filter((x) => x.isObject).length} 个对象`, modes: ['探索', '找一找', ...(l.sort ? ['分一分'] : []), '拼一拼'] }),
  label: (l) => ({ page: 'label.html', size: `${l.labels.length} 个标签`, modes: ['认一认', '填标签'] }),
  process: (l) => ({ page: 'process.html', size: `${l.steps.length} 步`, modes: ['看过程', '排顺序'] }),
};
const card = (l) => {
  const k = (KINDS[l.type] || KINDS.scene)(l);
  return `<a class="panel lesson demo-card" href="${k.page}?id=${l.id}">
      <div class="thumb"><img src="lessons/${l.id}/${l.scene}" alt="" loading="lazy"></div>
      <p class="subject">${esc(l.subject)}</p>
      <h3>${esc(l.title)}</h3>
      <p class="hint">${esc(l.grade)} · ${k.size} · ${k.modes.join(' / ')}</p>
      ${l.sort ? `<p class="hint">分类任务：${esc(l.sort.categories.join(' / '))}</p>` : ''}
    </a>`;
};
const of = (type) => lessons.filter((l) => (l.type || 'scene') === type);
const section = (type, title, text) =>
  of(type).length
    ? `<h2>${title}</h2>
  <p class="hint" style="margin-bottom:12px">${text}</p>
  <div class="grid">
    ${of(type).map(card).join('\n    ')}
  </div>`
    : '';

const html = `<!doctype html>
<html lang="zh-CN">
<head>
<meta charset="utf-8">
<meta name="viewport" content="width=device-width, initial-scale=1">
<title>噜咔博士 · 好奇心实验室</title>
<meta name="description" content="用 Seedream 5.5 的图层拆分、富文本 OCR 和多轮编辑，把 AI 生成的插画变成可以互动的课件。">
<link rel="stylesheet" href="style.css">
<style>
  .demo-hero { padding: 28px 0 8px; }
  .demo-hero h1 { font-size: clamp(28px, 5vw, 40px); }
  .demo-hero p { color: var(--muted); max-width: 46em; margin-top: 8px; font-size: 17px; }
  .notice { margin-top: 16px; padding: 12px 16px; border-radius: var(--radius); background: #fff7e8; border: 1px solid #f1d9a8; color: #6b4a12; font-size: 14px; }
  .steps { display: grid; grid-template-columns: repeat(auto-fit, minmax(200px, 1fr)); gap: 12px; }
  .steps .panel b { display: block; color: var(--brand); margin-bottom: 2px; }
  .steps .panel { font-size: 14px; color: var(--muted); }
  .demo-card { text-decoration: none; color: inherit; transition: transform .15s, border-color .15s; }
  .demo-card:hover { transform: translateY(-2px); border-color: var(--brand); }
  .subject { align-self: flex-start; font-size: 13px; font-weight: 600; color: var(--brand); background: color-mix(in srgb, var(--brand) 14%, #fff); padding: 1px 10px; border-radius: 999px; margin-top: 4px; }
  .edits { display: grid; grid-template-columns: repeat(auto-fit, minmax(230px, 1fr)); gap: 12px; }
  .edits figure { margin: 0; }
  .edits img { width: 100%; display: block; border-radius: 10px; border: 1px solid var(--line); }
  .edits figcaption { font-size: 14px; color: var(--muted); margin-top: 6px; }
  .edits figcaption b { color: var(--ink); }
  footer { margin-top: 36px; color: var(--muted); font-size: 14px; }
  footer a { color: var(--brand); }
</style>
</head>
<body>
<main class="page">
<nav class="brandbar" aria-label="噜咔博士"><a class="brand-logo" href="./"><img src="data:image/png;base64,iVBORw0KGgoAAAANSUhEUgAAAQYAAABeCAIAAABO/S1FAAAAAXNSR0IArs4c6QAAAERlWElmTU0AKgAAAAgAAYdpAAQAAAABAAAAGgAAAAAAA6ABAAMAAAABAAEAAKACAAQAAAABAAABBqADAAQAAAABAAAAXgAAAACMoQ9OAAAglElEQVR4Ae2dB3QVxffH78tLJQEk9CAloiAiVhQVj73/7MfuOeqxH3uvx957b9h7r397x59YsACKFKVLDcGQkPqSvPf/zE4yv327m5cQko2B2cN5zM7OzM7cvd+5Ze5MIolEQuxlKWAp0EiBtMaE/d9SwFJAUcBCwvKBpUASBSwkkshhbywFLCQsD1gKJFHAQiKJHPbGUsBCwvKApUASBSwkkshhbywFLCQsD1gKJFHAQiKJHPbGUsBCwvKApUASBSwkkshhbywFLCQsD1gKJFHAQiKJHPbGUsBCwvKApUASBSwkkshhbywFLCQsD1gKJFHAQiKJHPbGUsBCwvKApUASBSwkkshhbywFLCQsD1gKJFHAQiKJHPbGUiA9NBLE4/GioqJ//vmnrq7O/dJIJJKWlpaenp6ZmdmlS5e8vLycnBxy3GVCSMdisSVLltDD2tpaOtOrV6/+/fvTkxBeHcIrKioqFi5cuHLlSr4CdGZovXv3zsjIaPdXc/5Lda36VxuXepF4RP1KRP3jE6enSUaaZKVJdkTSyfxXXCFBgqNxfvrpp9dff/23337j87iHDvfzbQBDjx49+vXrN2TIkMGDBxcUFAwcODA/Pz8ajboLt1MaPPzyyy+PP/74999/X15eTme22mqr4447bueddybdTi8NrdmysrJPP/302WefnTZtGoCHzrvuuusJJ5yw6aabAv726kZVtZSWy8pKWV4hxVVSGpNKkdqoxNIkkS6RDEnPkpxM6ZYpPbOld4b0Spce6YlcJsgOxka7USSZ0sXFxRdeeOGECROSs4Pv+GZ8rR133HH77bcfPXp0375921toLF269KGHHnrxxRdNh/7666+SkhKmUjpgMjtjgslo6tSpt9xyy6+//qr7//fff0+fPp30xRdfPGDAgLYfVKxGiopl/hKZu1SWrpJaMJCpYJDIkPoMJ5EpcW5rVTpOTpVE06VvtmyYFRmaJQPSJTdNCZIOukKCBCKihXiADvDif51rgw02OOiggw499NBtt90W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" alt="Dr.Look Ai 噜咔博士" width="262" height="94"></a><span class="brand-note">好奇心，开始冒泡。<span aria-hidden="true"> ✦</span></span></nav>
  <header class="demo-hero">
    <div class="hero-copy">
      <span class="eyebrow">DR.LOOK AI · 好奇心实验室</span>
      <h1>让知识<span>好玩起来。</span></h1>
      <p>点一点，发现新世界；动动手，把好奇变成答案。<br>和噜咔博士一起，开启今天的探索！</p>
      <a class="btn primary hero-cta" href="#explore">开始探索 <span aria-hidden="true">↗</span></a>
      <div class="hero-tags"><span>✦ 认一认</span><span>◷ 排一排</span><span>✧ 拼一拼</span></div>
    </div>
    <div class="hero-art" aria-hidden="true"><div class="orbit"></div><span class="art-spark">✦</span><div class="ai-orb">Ai<span>HELLO, CURIOSITY!</span></div><div class="art-pill pill-one">发现 +1 ✨</div><div class="art-pill pill-two">让想象力发光 ↗</div><span class="art-dot"></span></div>
  </header>
  <p class="notice">小提示：课件图片与知识内容由 AI 生成，尚未经过教师审核，部分内容可能有误，请在陪伴与指导下探索。</p>
  <div class="explore-heading" id="explore"><span class="eyebrow">PICK YOUR ADVENTURE</span><h2>今天，你想探索什么？ <span aria-hidden="true">✳</span></h2><p>选一张卡片，让好奇心带路。</p></div>

  ${section('label', '图解标签：图上的字能被认出来、拿下来', 'Seedream 5.5 先画出带文字标注的图解，拆分图层时再用富文本 OCR 认出每个标签的文字和位置。标签被抽走后，学生把名称放回正确的地方。这是 5.5 新增的能力。')}

  ${section('process', '过程时间轴：同一个画面，一步一步变', '第一张图画好后，后面每一步都是在上一张图上做修改。Seedream 5.5 的多轮编辑一致性让场景和视角保持不变，只有该变的在变。可以沿时间轴翻看，也可以给打乱的画面排序。')}

  ${section('scene', '互动场景：把画面里的事物一个个拆出来', '一张场景图里的每个事物都被拆成独立的透明图层，被遮住的部分和底图会自动补全。四种玩法：探索、找一找、分一分、拼一拼。')}

  ${
    edits.length
      ? `<h2>框选编辑：只改指定的地方</h2>
  <p class="hint" style="margin-bottom:12px">同一张“加热高锰酸钾制取氧气”的装置图，用带坐标的提示词做三次局部编辑。编辑区域以外的画面几乎不变，可以用来修正错误，也可以故意制造错误做“找错误”练习。</p>
  <div class="edits">
    ${edits.map((e) => `<figure><img src="lessons/${EDIT_LESSON}/${e.file}" alt="${esc(e.title)}" loading="lazy"><figcaption><b>${esc(e.title)}</b>　${esc(e.note)}</figcaption></figure>`).join('\n    ')}
  </div>`
      : ''
  }

  <h2>是怎么做出来的</h2>
  <div class="steps">
    <div class="panel"><b>1. 策划</b>对话模型按学科和年级，定下要学的内容，写出画面提示词。</div>
    <div class="panel"><b>2. 生图</b>Seedream 5.5 画出场景、带标注的图解，或过程的第一步。</div>
    <div class="panel"><b>3. 加工</b>拆成图层、识别文字，或在上一张图上连续编辑。</div>
    <div class="panel"><b>4. 写卡</b>对话模型看图写名称、知识点、线索和分类。</div>
    <div class="panel"><b>5. 压缩</b>图片转成 WebP，一份课件不到 1 MB。</div>
  </div>

</main>
</body>
</html>
`;
fs.writeFileSync(path.join(OUT, 'index.html'), html);

const size = (dir) => fs.readdirSync(dir, { withFileTypes: true }).reduce((n, e) => n + (e.isDirectory() ? size(path.join(dir, e.name)) : fs.statSync(path.join(dir, e.name)).size), 0);
console.log(`已生成 docs/：${lessons.length} 份课件，共 ${(size(OUT) / 1048576).toFixed(1)} MB`);
