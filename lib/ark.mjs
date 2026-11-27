// 火山方舟 API 的最小封装：零依赖，用 node:https 以便支持长耗时请求（图层拆分可能要几分钟）。
import https from 'node:https';
import fs from 'node:fs';
import path from 'node:path';

const BASE = 'https://ark.cn-beijing.volces.com/api/v3';
export const IMAGE_MODEL = process.env.ARK_IMAGE_MODEL || 'doubao-seedream-5-5-261028';
// 场景策划用小模型（快、便宜）；知识卡和分类直接面向学生，对准确性要求高，用 pro 模型。
export const CHAT_MODEL = process.env.ARK_CHAT_MODEL || 'doubao-seed-2-0-mini-260428';
export const CARD_MODEL = process.env.ARK_CARD_MODEL || 'doubao-seed-2-1-pro-260915';

export function apiKey() {
  if (process.env.ARK_API_KEY) return process.env.ARK_API_KEY;
  // 兜底：项目根目录的 .env（ARK_API_KEY=xxx）
  try {
    const env = fs.readFileSync(path.resolve(import.meta.dirname, '..', '.env'), 'utf8');
    const m = env.match(/^\s*ARK_API_KEY\s*=\s*(.+?)\s*$/m);
    if (m) return m[1].replace(/^["']|["']$/g, '');
  } catch {}
  return '';
}

// 只在“连接还没建立”这类错误上重试：此时请求肯定没被服务端处理，重试不会重复计费。
const CONNECT_ERRORS = ['ECONNREFUSED', 'ENOTFOUND', 'EAI_AGAIN', 'EHOSTUNREACH', 'ENETUNREACH'];
const isConnectError = (e) =>
  CONNECT_ERRORS.includes(e.code) || /before secure TLS connection was established/.test(e.message || '');

async function request(url, options) {
  for (let attempt = 1; ; attempt++) {
    try {
      return await requestOnce(url, options);
    } catch (e) {
      if (attempt >= 4 || !isConnectError(e)) throw e;
      await new Promise((r) => setTimeout(r, attempt * 1500));
    }
  }
}

function requestOnce(url, { method = 'GET', headers = {}, body } = {}) {
  return new Promise((resolve, reject) => {
    const req = https.request(url, { method, headers }, (res) => {
      const chunks = [];
      res.on('data', (c) => chunks.push(c));
      res.on('end', () => resolve({ status: res.statusCode, body: Buffer.concat(chunks) }));
      res.on('error', reject);
    });
    req.on('error', reject);
    req.setTimeout(15 * 60 * 1000, () => req.destroy(new Error('请求超时（15 分钟）')));
    if (body) req.write(body);
    req.end();
  });
}

async function arkPost(apiPath, payload) {
  const key = apiKey();
  if (!key) throw new Error('未配置 ARK_API_KEY（环境变量或项目根目录 .env）');
  const res = await request(BASE + apiPath, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${key}` },
    body: JSON.stringify(payload),
  });
  let json;
  try {
    json = JSON.parse(res.body.toString('utf8'));
  } catch {
    throw new Error(`方舟返回了非 JSON 内容（HTTP ${res.status}）`);
  }
  if (res.status >= 300 || json.error) {
    const e = json.error || {};
    throw new Error(`方舟 API 报错（HTTP ${res.status}）：${e.code || ''} ${e.message || ''}`.trim());
  }
  return json;
}

export function generateImage(payload) {
  return arkPost('/images/generations', { model: IMAGE_MODEL, response_format: 'url', ...payload });
}

// 调用对话模型并解析它返回的 JSON 对象。
export async function chatJSON(system, userContent, model = CHAT_MODEL) {
  const json = await arkPost('/chat/completions', {
    model,
    thinking: { type: 'disabled' },
    messages: [
      { role: 'system', content: system },
      { role: 'user', content: userContent },
    ],
  });
  const text = json.choices?.[0]?.message?.content || '';
  const start = text.indexOf('{');
  const end = text.lastIndexOf('}');
  if (start < 0 || end <= start) throw new Error('对话模型没有返回 JSON：' + text.slice(0, 200));
  return JSON.parse(text.slice(start, end + 1));
}

export async function download(url, file) {
  const res = await request(url);
  if (res.status !== 200) throw new Error(`下载图片失败（HTTP ${res.status}）`);
  fs.writeFileSync(file, res.body);
  return res.body;
}

// 读取 PNG 的宽高；不是 PNG 时返回 null。
export function pngSize(buf) {
  if (buf.length < 24 || buf.readUInt32BE(0) !== 0x89504e47) return null;
  return { width: buf.readUInt32BE(16), height: buf.readUInt32BE(20) };
}
