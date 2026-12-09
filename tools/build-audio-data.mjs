// 把 audio-sprites/*.mp3 转成 audio-data/<key>.js（base64 内嵌）。
// 原因：GitHub 连接器的 push_files 只接受 UTF-8 文本（单次快照 ≤16 MiB），
// 二进制 mp3 推不进仓库；改走 base64 分块后，GitHub Pages 也能正常发音。
// 播放时 game.js 优先用内嵌分块（按需加载、解码成 blob URL），
// mp3 文件仍保留作本机开发与 Vercel 等可托管二进制的部署的兜底。
// 用法：node tools/build-audio-data.mjs
import fs from 'node:fs';
import path from 'node:path';

const ROOT = path.resolve(path.dirname(new URL(import.meta.url).pathname), '..');
const SPR = path.join(ROOT, 'audio-sprites');
const OUT = path.join(ROOT, 'audio-data');
fs.mkdirSync(OUT, { recursive: true });

const files = fs.readdirSync(SPR).filter((f) => f.endsWith('.mp3')).sort();
let total = 0;
for (const f of files) {
  const key = f.replace(/\.mp3$/, '');
  const b64 = fs.readFileSync(path.join(SPR, f)).toString('base64');
  const js = 'window.__SPRITE_DATA=window.__SPRITE_DATA||{};\nwindow.__SPRITE_DATA["' + key + '"]="' + b64 + '";\n';
  fs.writeFileSync(path.join(OUT, key + '.js'), js);
  total += js.length;
  console.log(key, (fs.statSync(path.join(SPR, f)).size / 1024).toFixed(0) + 'KB ->', (js.length / 1024).toFixed(0) + 'KB');
}
console.log('files:', files.length, 'total js:', (total / 1024 / 1024).toFixed(2) + 'MB');
