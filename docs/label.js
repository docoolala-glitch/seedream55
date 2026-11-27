// “图解标签”课件的学生端。底图是去掉了文字的图解；每个标签的文字、位置和颜色来自 OCR，由页面自己画出来。
// 两种玩法：认一认（点标签看说明）和填标签（标签被抽走，把名称放回正确的位置）。
const $ = (id) => document.getElementById(id);
const esc = (s) => String(s ?? '').replace(/[&<>"]/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' }[c]));
const shuffle = (arr) => {
  const a = [...arr];
  for (let i = a.length - 1; i > 0; i--) {
    const j = Math.floor(Math.random() * (i + 1));
    [a[i], a[j]] = [a[j], a[i]];
  }
  return a;
};

const id = new URLSearchParams(location.search).get('id') || '';
const stage = $('stage');
const side = $('side');
let lesson;
let labels = [];
let mode = 'study';
// 两种玩法的进度分开保存，切换玩法再回来时还在
const state = { current: null, seen: new Set(), filled: null, order: null, missed: null, picked: null, msg: null };

init().catch((e) => {
  $('loading').textContent = '课件打不开：' + e.message;
});

async function init() {
  if (!/^[a-z0-9]+$/.test(id)) throw new Error('缺少课件编号');
  const res = await fetch(`lessons/${id}/lesson.json`);
  if (!res.ok) throw new Error('没有找到这份课件');
  lesson = await res.json();
  if (lesson.status !== 'ready') throw new Error('课件还没有生成完成');
  labels = lesson.labels;

  document.title = lesson.title;
  $('title').textContent = lesson.title;
  $('intro').textContent = lesson.intro || '';
  stage.style.aspectRatio = `${lesson.width} / ${lesson.height}`;

  const pct = ([l, t, r, b], pad = 0) =>
    `left:${(l - pad) / 10}%;top:${(t - pad) / 10}%;width:${(r - l + pad * 2) / 10}%;height:${(b - t + pad * 2) / 10}%`;
  stage.insertAdjacentHTML(
    'afterbegin',
    `<img class="base" src="lessons/${id}/${lesson.base}" alt="">` +
      lesson.layers.map((l) => `<img class="layer" data-id="${l.id}" src="lessons/${id}/${l.file}" alt="" style="${pct(l.box)}">`).join('') +
      // 每个标签是一个“槽位”按钮，位置取 OCR 给出的文字框，四周留一点边
      labels.map((l) => `<button class="slot" data-id="${l.id}" style="${pct(l.slot, 8)};--ink:${l.color || '#000'}"></button>`).join(''),
  );
  for (const l of labels) {
    l.slotEl = stage.querySelector(`.slot[data-id="${l.id}"]`);
  }

  stage.addEventListener('click', (e) => {
    const slot = e.target.closest('.slot');
    if (!slot) return;
    const label = labels.find((l) => l.id === Number(slot.dataset.id));
    if (mode === 'study') studyClick(label);
    else if (state.picked) place(state.picked, label);
    else say('bad', '先在右边选一个名称，再点它应该在的位置。');
  });
  $('modes').addEventListener('click', (e) => {
    const btn = e.target.closest('button[data-mode]');
    if (btn) setMode(btn.dataset.mode);
  });
  $('loading').hidden = true;
  $('app').hidden = false;
  setMode('study');
}

function setMode(next, restart = false) {
  mode = next;
  for (const btn of $('modes').querySelectorAll('button')) btn.setAttribute('aria-pressed', btn.dataset.mode === mode);
  stage.dataset.mode = mode;
  if (mode === 'study') showStudy();
  else showFill(restart);
}

/* ---------- 认一认 ---------- */
function showStudy() {
  for (const l of labels) {
    l.slotEl.className = 'slot text' + (state.current === l ? ' active' : '');
    l.slotEl.innerHTML = `<span>${esc(l.text)}</span>`;
    l.slotEl.setAttribute('aria-label', l.text);
  }
  const cur = state.current;
  side.innerHTML = `
    <section class="panel card">
      ${
        cur
          ? `<p class="label">你点的是</p><h3>${esc(cur.text)}</h3><p>${esc(cur.fact || '')}</p>`
          : `<p class="label">认一认</p><p class="big">点一点图上的名称，看看每个部分是做什么的。</p>`
      }
    </section>
    <section class="panel card">
      <p class="label">已看过 ${state.seen.size} / ${labels.length}</p>
      <div class="progress"><i style="width:${(state.seen.size / labels.length) * 100}%"></i></div>
      ${state.seen.size === labels.length ? '<button class="btn primary" id="goFill">都记住了，去填标签</button>' : ''}
    </section>`;
  $('goFill')?.addEventListener('click', () => setMode('fill'));
}

function studyClick(label) {
  state.current = label;
  state.seen.add(label.id);
  showStudy();
}

/* ---------- 填标签 ---------- */
function showFill(restart) {
  if (restart || !state.filled) {
    state.filled = new Set();
    state.missed = new Map(); // 每个名称放错的次数
    state.order = shuffle(labels);
    state.picked = null;
    state.msg = { cls: '', text: '图上的名称都被拿走了。选一个名称，再点它应该在的位置；也可以直接拖过去。' };
  }
  for (const l of labels) {
    const done = state.filled.has(l.id);
    l.slotEl.className = 'slot ' + (done ? 'text done' : 'empty');
    l.slotEl.innerHTML = `<span>${done ? esc(l.text) : '？'}</span>`;
    l.slotEl.setAttribute('aria-label', done ? l.text : '空位');
  }
  const left = state.order.filter((l) => !state.filled.has(l.id));
  const firstTry = labels.filter((l) => state.filled.has(l.id) && !state.missed.get(l.id)).length;
  const hint = state.picked && (state.missed.get(state.picked.id) || 0) >= 2 ? state.picked.clue : '';
  side.innerHTML = `
    <section class="panel card">
      <p class="label">填标签 · 已放对 ${state.filled.size} / ${labels.length}</p>
      <div class="progress"><i style="width:${(state.filled.size / labels.length) * 100}%"></i></div>
      <p class="feedback ${state.msg.cls}" id="fillMsg" role="status">${esc(state.msg.text)}</p>
      ${hint ? `<p class="hint">提示：${esc(hint)}</p>` : ''}
      <div class="chips-tray" id="tray">
        ${left.map((l) => `<button class="word ${state.picked === l ? 'picked' : ''}" data-id="${l.id}">${esc(l.text)}</button>`).join('')}
      </div>
      ${left.length ? '' : `<p class="big">一次就放对了 ${firstTry} / ${labels.length} 个。</p><button class="btn primary" id="again">再玩一次</button>`}
    </section>`;
  $('tray').addEventListener('pointerdown', startDrag);
  $('again')?.addEventListener('click', () => setMode('fill', true));
}

function say(cls, text) {
  state.msg = { cls, text };
  showFill();
}

// 把名称 label 放到 target 这个槽位上
function place(label, target) {
  if (state.filled.has(target.id)) return;
  // 图上可能有两个相同的名称，文字一样就算对
  if (label.text === target.text) {
    // 托盘里显示的是“还没填上的槽位”对应的名称，所以同名的两个标签不管先拿哪一个，剩下的都对得上
    state.filled.add(target.id);
    state.picked = null;
    say('good', `对了！${target.fact || target.text}`);
    target.slotEl.classList.add('pop');
  } else {
    state.missed.set(label.id, (state.missed.get(label.id) || 0) + 1);
    state.picked = label;
    target.slotEl.classList.remove('nope');
    void target.slotEl.offsetWidth;
    say('bad', `「${label.text}」不在这里，再看看引线指着哪儿。`);
    target.slotEl.classList.add('nope');
  }
}

// 名称既可以点选，也可以拖到槽位上。移动不到几像素就松手的算点选。
function startDrag(e) {
  const chip = e.target.closest('.word');
  if (!chip) return;
  const label = labels.find((l) => l.id === Number(chip.dataset.id));
  const start = { x: e.clientX, y: e.clientY };
  let ghost = null;

  const move = (ev) => {
    if (!ghost && Math.hypot(ev.clientX - start.x, ev.clientY - start.y) > 6) {
      ghost = document.createElement('div');
      ghost.className = 'word ghost-word';
      ghost.textContent = label.text;
      document.body.append(ghost);
      chip.style.opacity = '0.3';
    }
    if (ghost) {
      ev.preventDefault();
      ghost.style.left = ev.clientX + 'px';
      ghost.style.top = ev.clientY + 'px';
    }
  };
  const end = (ev) => {
    window.removeEventListener('pointermove', move);
    window.removeEventListener('pointerup', end);
    window.removeEventListener('pointercancel', end);
    if (!ghost) {
      // 点选：再点一次同一个就取消
      state.picked = state.picked === label ? null : label;
      return showFill();
    }
    ghost.remove();
    chip.style.opacity = '';
    if (ev.type !== 'pointerup') return;
    const target = labels.find((l) => {
      const r = l.slotEl.getBoundingClientRect();
      return !state.filled.has(l.id) && ev.clientX >= r.left && ev.clientX <= r.right && ev.clientY >= r.top && ev.clientY <= r.bottom;
    });
    if (target) place(label, target);
  };
  window.addEventListener('pointermove', move, { passive: false });
  window.addEventListener('pointerup', end);
  window.addEventListener('pointercancel', end);
}
