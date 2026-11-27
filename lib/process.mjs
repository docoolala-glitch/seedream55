// “过程时间轴”课件：用 Seedream 5.5 的多轮编辑一致性，从同一张图连续编辑出一个过程的各个阶段。
// 每一步都以上一步的结果为输入，所以场景、视角和画风保持不变，只有该变的在变。
import fs from 'node:fs';
import path from 'node:path';
import { chatJSON, CARD_MODEL } from './ark.mjs';
import { drawTo, toWebp, STAGE_WIDTH } from './images.mjs';

const PROCESS_SYSTEM = `你是中小学老师，正在策划一份“过程时间轴”互动课件：用同一个画面的连续几张图，展示一个随时间变化的过程（生长、循环、演变、实验步骤等）。
图片会这样制作：先画出第一步的完整画面，之后每一步都是在上一张图上做局部修改。所以各步必须是同一个场景、同一个视角。
只输出一个 JSON 对象，不要输出其他内容：
{
  "title": "课件标题，12 字以内",
  "intro": "给学生看的一句话导语，30 字以内",
  "basePrompt": "第一步完整画面的中文提示词",
  "steps": [
    { "name": "阶段名称，8 字以内", "caption": "这一步画面里能看到什么，30 字以内", "fact": "这一步涉及的知识，40 字以内", "edit": "" }
  ]
}
要求：
- steps 的数量严格等于老师要求的步数，按时间先后排列；顺序必须有唯一正确答案，相邻两步的画面差别要一眼能看出来。
- basePrompt：16:9 横版，适合该年级的教科书插画风格，色彩明快；写清楚固定不变的场景和视角，以及第一步时主体的状态；画面中不出现任何文字、标签、数字和水印。
- 第一步的 edit 填空字符串。其余各步的 edit 只描述“相对上一张图要改什么”，要具体到形状、颜色、位置和数量，不要重复描述没有变化的部分。
- 要展示的变化必须在画面里看得见：发生在地下、水下、体内或容器内的变化，要用剖面视角把它露出来。
- 从头到尾是同一个主体自身在变化，不能凭空多出一份。例如种子萌发后，子叶就是原来的两瓣种子，画面里不能既有幼苗又留着一粒完整的种子。
- 各步要覆盖这个过程从开始到结束的完整范围；相邻两步之间必须有大而明确的差别，不要把一个小变化拆成两步。
- 内容必须科学、准确，符合课程标准；没有把握的细节不要写。`;

// 过程图要连续生成好几张，每张都要下载再上传给下一步，所以用 1.5K 的 JPEG：
// 足够学生端显示，文件只有 2K PNG 的几分之一，整份课件能快好几分钟。
const SIZE = '1.5K';
const KEEP = '除上述变化外，保持画面的构图、视角、背景和画风完全不变；画面中不出现任何文字。';

export function processSteps(lesson, dir, save) {
  const file = (name) => path.join(dir, name);
  return {
    // 1. 策划各个阶段
    async planning() {
      const plan = await chatJSON(
        PROCESS_SYSTEM,
        `学科：${lesson.subject}\n主题：${lesson.topic}\n年级：${lesson.grade}\n步数：${lesson.count}`,
        CARD_MODEL,
      );
      const steps = Array.isArray(plan.steps) ? plan.steps.filter((s) => s && s.name) : [];
      if (steps.length < 3 || !plan.basePrompt) throw new Error('过程策划结果不完整');
      lesson.title = String(plan.title || lesson.topic).slice(0, 30);
      lesson.intro = String(plan.intro || '');
      lesson.imagePrompt = String(plan.basePrompt);
      lesson.steps = steps.map((s, i) => ({
        id: i + 1,
        name: String(s.name),
        caption: String(s.caption || ''),
        fact: String(s.fact || ''),
        edit: i ? String(s.edit || s.caption || s.name) : '',
      }));
    },

    // 2. 画第一步
    async drawing() {
      await drawTo(dir, 'step-01.jpg', lesson.imagePrompt, null, SIZE);
      lesson.steps[0].file = 'step-01.jpg';
      lesson.scene = 'step-01.jpg';
    },

    // 3. 逐步编辑。每完成一步就保存进度，中途失败时重试会从没画完的那一步接着画。
    async editing() {
      for (let i = 1; i < lesson.steps.length; i++) {
        const step = lesson.steps[i];
        if (step.file) continue;
        lesson.note = `第 ${i + 1} / ${lesson.steps.length} 步`;
        save();
        const prev = fs.readFileSync(file(lesson.steps[i - 1].file));
        const name = `step-${String(i + 1).padStart(2, '0')}.jpg`;
        await drawTo(dir, name, `${step.edit}${/[。！？.!?]$/.test(step.edit) ? '' : '。'}${KEEP}`, `data:image/jpeg;base64,${prev.toString('base64')}`, SIZE);
        step.file = name;
        save();
      }
      delete lesson.note;
    },

    // 4. 压缩图片
    async packing() {
      for (const step of lesson.steps) step.file = await toWebp(dir, step.file, STAGE_WIDTH);
      lesson.scene = lesson.steps[0].file;
      lesson.width = 16;
      lesson.height = 9;
    },
  };
}
