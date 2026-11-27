// 场景课件原型的本地服务：静态页面 + 课件生成接口。零依赖，`node server.mjs` 即可。
import http from 'node:http';
import fs from 'node:fs';
import path from 'node:path';
import crypto from 'node:crypto';
import { buildLesson, SUBJECTS } from './lib/pipeline.mjs';
import { apiKey } from './lib/ark.mjs';

const ROOT = import.meta.dirname;
const PUBLIC = path.join(ROOT, 'public');
const LESSONS = path.join(ROOT, 'lessons');
const PORT = Number(process.env.PORT) || 5178;
const MIME = {
  '.html': 'text/html; charset=utf-8',
  '.js': 'text/javascript; charset=utf-8',
  '.css': 'text/css; charset=utf-8',
  '.json': 'application/json; charset=utf-8',
  '.png': 'image/png',
  '.jpg': 'image/jpeg',
  '.webp': 'image/webp',
  '.svg': 'image/svg+xml',
};
const GRADES = ['小学低年级', '小学中年级', '小学高年级', '初中'];

fs.mkdirSync(LESSONS, { recursive: true });

const lessonFile = (id) => path.join(LESSONS, id, 'lesson.json');
const readLesson = (id) => JSON.parse(fs.readFileSync(lessonFile(id), 'utf8'));
const writeLesson = (lesson) => fs.writeFileSync(lessonFile(lesson.id), JSON.stringify(lesson, null, 2));

function listLessons() {
  return fs
    .readdirSync(LESSONS)
    .filter((id) => fs.existsSync(lessonFile(id)))
    .map(readLesson)
    .sort((a, b) => b.createdAt - a.createdAt);
}

// 服务重启后，上次没跑完的任务不会继续，标成失败以免页面一直转圈。
for (const l of listLessons()) {
  if (l.status !== 'ready' && l.status !== 'error') {
    l.failedAt = l.status;
    l.error = '生成过程被中断（服务重启）';
    l.status = 'error';
    writeLesson(l);
  }
}

function send(res, status, body, type = 'application/json; charset=utf-8') {
  res.writeHead(status, { 'Content-Type': type, 'Cache-Control': 'no-store' });
  res.end(typeof body === 'string' || Buffer.isBuffer(body) ? body : JSON.stringify(body));
}

function serveFile(res, baseDir, relPath) {
  const file = path.resolve(baseDir, '.' + path.posix.normalize('/' + relPath));
  if (!file.startsWith(baseDir + path.sep) || !fs.existsSync(file) || !fs.statSync(file).isFile()) {
    return send(res, 404, { error: '未找到' });
  }
  send(res, 200, fs.readFileSync(file), MIME[path.extname(file)] || 'application/octet-stream');
}

function readBody(req) {
  return new Promise((resolve, reject) => {
    let size = 0;
    const chunks = [];
    req.on('data', (c) => {
      size += c.length;
      if (size > 1e5) reject(new Error('请求体过大'));
      else chunks.push(c);
    });
    req.on('end', () => resolve(Buffer.concat(chunks).toString('utf8')));
    req.on('error', reject);
  });
}

async function createLesson(req, res) {
  let input;
  try {
    input = JSON.parse(await readBody(req));
  } catch {
    return send(res, 400, { error: '请求格式不正确' });
  }
  const topic = String(input.topic || '').trim().slice(0, 60);
  const subject = Object.hasOwn(SUBJECTS, input.subject) ? input.subject : '科学';
  const grade = GRADES.includes(input.grade) ? input.grade : GRADES[1];
  const count = Math.max(4, Math.min(30, Number(input.count) || 12));
  if (!topic) return send(res, 400, { error: '请填写课件主题' });
  if (!apiKey()) return send(res, 500, { error: '服务端未配置 ARK_API_KEY' });

  const lesson = {
    id: Date.now().toString(36) + crypto.randomBytes(3).toString('hex'),
    subject,
    topic,
    grade,
    count,
    title: topic,
    status: 'planning',
    createdAt: Date.now(),
  };
  fs.mkdirSync(path.join(LESSONS, lesson.id));
  writeLesson(lesson);
  send(res, 200, lesson);
  runLesson(lesson);
}

const running = new Set();

// 在后台跑生成管线；已完成的步骤记在 lesson.done 里，所以对失败的课件再调一次就是续跑。
function runLesson(lesson) {
  running.add(lesson.id);
  buildLesson(lesson, path.join(LESSONS, lesson.id), () => writeLesson(lesson))
    .catch((e) => {
      console.error(`[${lesson.id}] 生成失败：`, e.message);
      lesson.failedAt = lesson.status;
      lesson.status = 'error';
      lesson.error = e.message;
      writeLesson(lesson);
    })
    .finally(() => running.delete(lesson.id));
}

function retryLesson(res, id) {
  if (!fs.existsSync(lessonFile(id))) return send(res, 404, { error: '没有找到这份课件' });
  const lesson = readLesson(id);
  if (lesson.status !== 'error' || running.has(id)) return send(res, 409, { error: '这份课件不需要重试' });
  if (!apiKey()) return send(res, 500, { error: '服务端未配置 ARK_API_KEY' });
  lesson.status = STAGE_ORDER.find((s) => !lesson.done?.[s]) || 'packing';
  writeLesson(lesson);
  send(res, 200, lesson);
  runLesson(lesson);
}
const STAGE_ORDER = ['planning', 'drawing', 'splitting', 'writing', 'packing'];

http
  .createServer(async (req, res) => {
    try {
      const url = new URL(req.url, 'http://localhost');
      const p = decodeURIComponent(url.pathname);

      if (p === '/api/subjects' && req.method === 'GET') return send(res, 200, Object.keys(SUBJECTS));
      if (p === '/api/lessons' && req.method === 'GET') return send(res, 200, listLessons());
      if (p === '/api/lessons' && req.method === 'POST') return await createLesson(req, res);

      const retry = /^\/api\/lessons\/([a-z0-9]+)\/retry$/.exec(p);
      if (retry && req.method === 'POST') return retryLesson(res, retry[1]);

      const m = /^\/lessons\/([a-z0-9]+)\/([\w.-]+)$/.exec(p);
      if (m && req.method === 'GET') return serveFile(res, path.join(LESSONS, m[1]), m[2]);

      if (req.method === 'GET') return serveFile(res, PUBLIC, p === '/' ? 'index.html' : p);
      send(res, 405, { error: '不支持的请求' });
    } catch (e) {
      console.error(e);
      send(res, 500, { error: '服务器内部错误' });
    }
  })
  .listen(PORT, '127.0.0.1', () => {
    console.log(`场景课件原型已启动：http://localhost:${PORT}`);
    if (!apiKey()) console.warn('注意：未检测到 ARK_API_KEY，无法生成新课件。');
  });
