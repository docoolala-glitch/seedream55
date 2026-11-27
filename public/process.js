// “过程时间轴”课件的学生端：同一个画面的连续几张图。
// 两种玩法：看过程（沿时间轴前后翻看）和排顺序（把打乱的画面排回正确顺序）。
const $ = (id) => document.getElementById(id);
const esc = (s) => String(s ?? '').replace(/[&<>"]/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' }[c]));

const id = new URLSearchParams(location.search).get('id') || '';
const view = $('view');
let lesson;
let steps = [];
let mode = 'watch';
const src = (step) => `lessons/${id}/${step.file}`;

// 各玩法的进度分开保存，切换玩法再回来时还在
const state = { index: 0, playing: null, order: null, picked: null, checked: false, tries: 0 };

init().catch((e) => {
  $('loading').textContent = '课件打不开：' + e.message;
});

async function init() {
  if (!/^[a-z0-9]+$/.test(id)) throw new Error('缺少课件编号');
  const res = await fetch(`lessons/${id}/lesson.json`);
  if (!res.ok) throw new Error('没有找到这份课件');
  lesson = await res.json();
  if (lesson.status !== 'ready' || !Array.isArray(lesson.steps)) throw new Error('课件还没有生成完成');
  steps = lesson.steps;

  document.title = lesson.title;
  $('title').textContent = lesson.title;
  $('intro').textContent = lesson.intro || '';
  for (const s of steps) new Image().src = src(s); // 预加载，翻看时不闪

  $('modes').addEventListener('click', (e) => {
    const btn = e.target.closest('button[data-mode]');
    if (btn) setMode(btn.dataset.mode);
  });
  document.addEventListener('keydown', (e) => {
    if (mode !== 'watch') return;
    if (e.key === 'ArrowRight') go(state.index + 1);
    if (e.key === 'ArrowLeft') go(state.index - 1);
  });
  $('loading').hidden = true;
  $('app').hidden = false;
  setMode('watch');
}

function setMode(next) {
  mode = next;
  stopPlaying();
  for (const btn of $('modes').querySelectorAll('button')) btn.setAttribute('aria-pressed', btn.dataset.mode === mode);
  if (mode === 'watch') showWatch();
  else showOrder();
}

/* ---------- 看过程 ---------- */
function showWatch() {
  view.innerHTML = `
    <div class="layout">
      <div>
        <div class="stage frames" id="frames">
          ${steps.map((s, i) => `<img src="${src(s)}" alt="${esc(s.name)}" data-i="${i}">`).join('')}
          <span class="badge">图片由 AI 生成</span>
        </div>
        <div class="timeline" id="timeline">
          ${steps.map((s, i) => `<button data-i="${i}"><i>${i + 1}</i><span>${esc(s.name)}</span></button>`).join('')}
        </div>
      </div>
      <aside class="side">
        <section class="panel card" id="stepCard"></section>
        <section class="panel card controls">
          <button class="btn" id="prev">上一步</button>
          <button class="btn primary" id="play">播放</button>
          <button class="btn" id="next">下一步</button>
        </section>
      </aside>
    </div>`;
  $('timeline').addEventListener('click', (e) => {
    const btn = e.target.closest('button[data-i]');
    if (btn) go(Number(btn.dataset.i));
  });
  $('prev').addEventListener('click', () => go(state.index - 1));
  $('next').addEventListener('click', () => go(state.index + 1));
  $('play').addEventListener('click', () => (state.playing ? stopPlaying() : startPlaying()));
  renderStep();
}

function go(i, fromPlayer = false) {
  if (i < 0 || i >= steps.length) return;
  if (!fromPlayer) stopPlaying();
  state.index = i;
  renderStep();
}

function renderStep() {
  const step = steps[state.index];
  for (const img of $('frames').querySelectorAll('img')) img.classList.toggle('on', Number(img.dataset.i) === state.index);
  for (const btn of $('timeline').querySelectorAll('button')) {
    const i = Number(btn.dataset.i);
    btn.classList.toggle('on', i === state.index);
    btn.classList.toggle('past', i < state.index);
  }
  $('stepCard').innerHTML = `
    <p class="label">第 ${state.index + 1} / ${steps.length} 步</p>
    <h3>${esc(step.name)}</h3>
    <p>${esc(step.caption)}</p>
    ${step.fact ? `<p class="fact">${esc(step.fact)}</p>` : ''}`;
  $('prev').disabled = state.index === 0;
  $('next').disabled = state.index === steps.length - 1;
}

function startPlaying() {
  if (state.index === steps.length - 1) go(0, true);
  $('play').textContent = '暂停';
  state.playing = setInterval(() => {
    if (state.index >= steps.length - 1) return stopPlaying();
    go(state.index + 1, true);
  }, 2200);
}

function stopPlaying() {
  clearInterval(state.playing);
  state.playing = null;
  const btn = $('play');
  if (btn) btn.textContent = '播放';
}

/* ---------- 排顺序 ---------- */
function shuffled() {
  const a = steps.map((_, i) => i);
  // 打乱到至少有一张不在原位，否则就没得排了
  do {
    for (let i = a.length - 1; i > 0; i--) {
      const j = Math.floor(Math.random() * (i + 1));
      [a[i], a[j]] = [a[j], a[i]];
    }
  } while (a.every((v, i) => v === i));
  return a;
}

function showOrder(restart = false) {
  if (restart || !state.order) {
    state.order = shuffled();
    state.picked = null;
    state.checked = false;
    state.tries = 0;
  }
  const solved = state.checked && state.order.every((v, i) => v === i);
  const right = state.order.filter((v, i) => v === i).length;
  let msg = '这些画面的顺序被打乱了。先点一张，再点另一张，它们就会交换位置。';
  if (state.checked) msg = solved ? `全部排对了！用了 ${state.tries} 次检查。` : `有 ${right} 张在正确的位置，绿色边框的不用动，再调整一下。`;

  view.innerHTML = `
    <section class="panel card">
      <p class="label">排顺序</p>
      <p class="big" role="status">${esc(msg)}</p>
      <div class="order-actions">
        ${solved ? '<button class="btn primary" id="again">再玩一次</button>' : '<button class="btn primary" id="check">检查顺序</button>'}
      </div>
    </section>
    <div class="order-grid" id="orderGrid">
      ${state.order
        .map((stepIndex, pos) => {
          const s = steps[stepIndex];
          const cls = [state.picked === pos ? 'picked' : '', state.checked ? (stepIndex === pos ? 'right' : 'wrong') : ''].join(' ');
          return `<button class="order-item ${cls}" data-pos="${pos}" aria-label="第 ${pos + 1} 个位置">
            <i>${pos + 1}</i>
            <img src="${src(s)}" alt="">
            ${solved ? `<span>${esc(s.name)}</span>` : ''}
          </button>`;
        })
        .join('')}
    </div>`;

  $('orderGrid').addEventListener('click', (e) => {
    const item = e.target.closest('.order-item');
    if (!item || solved) return;
    const pos = Number(item.dataset.pos);
    if (state.picked === null) state.picked = pos;
    else {
      if (state.picked !== pos) {
        [state.order[state.picked], state.order[pos]] = [state.order[pos], state.order[state.picked]];
        state.checked = false; // 动过之后，上次检查的结果就不作数了
      }
      state.picked = null;
    }
    showOrder();
  });
  $('check')?.addEventListener('click', () => {
    state.tries++;
    state.checked = true;
    state.picked = null;
    showOrder();
  });
  $('again')?.addEventListener('click', () => showOrder(true));
}
