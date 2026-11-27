// 把项目根目录 .env 里的配置读进环境变量（已有的环境变量优先）。必须在其他模块之前导入。
import fs from 'node:fs';
import path from 'node:path';

try {
  const text = fs.readFileSync(path.resolve(import.meta.dirname, '..', '.env'), 'utf8');
  for (const line of text.split('\n')) {
    const m = /^\s*([A-Z_][A-Z0-9_]*)\s*=\s*(.*?)\s*$/.exec(line);
    if (m && process.env[m[1]] === undefined) process.env[m[1]] = m[2].replace(/^(["'])(.*)\1$/, '$2');
  }
} catch {
  // 没有 .env 文件是正常情况
}
