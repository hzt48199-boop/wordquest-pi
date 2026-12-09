// 把 4000 条单词/例句 MP3 按（词库 × 10 关一块 × 类型）拼成 40 个音频精灵（sprite），
// 每个精灵 100 条，供网页版按起止时间点播；同时产出 index.json 做 seek 索引。
// 用法：node tools/build-sprites.mjs
// 依赖：ffmpeg / ffprobe 在 PATH。
import fs from 'node:fs';
import path from 'node:path';
import vm from 'node:vm';
import { execFile } from 'node:child_process';
import { promisify } from 'node:util';

const run = promisify(execFile);
const SRC = '/home/hatch/workspace/goals/pi-next/files/word-game-source';
const OUT = '/home/hatch/workspace/goals/pi-next/files/pi-app/audio-sprites';
const BLOCK_LEVELS = 10;
const BANKS = ['daily', 'cet46', 'ielts', 'toefl'];

const banksSrc = fs.readFileSync(path.join(SRC, 'minigame/banks.js'), 'utf8');
const sandbox = {};
vm.createContext(sandbox);
vm.runInContext(banksSrc + '\nthis.__BANKS = BANKS;', sandbox);
const BANK_DATA = sandbox.__BANKS;

function clipPath(bankId, levelNo, type, slug) {
  if (levelNo <= 1) return path.join(SRC, 'minigame/audio', bankId, type, slug + '.mp3');
  const block = Math.floor((levelNo - 1) / BLOCK_LEVELS) + 1;
  return path.join(SRC, 'minigame/sub', `${bankId}-${block}`, type, slug + '.mp3');
}

async function duration(file) {
  const { stdout } = await run('ffprobe', ['-v', 'error', '-show_entries', 'format=duration', '-of', 'csv=p=0', file]);
  return parseFloat(stdout.trim());
}

async function main() {
  fs.mkdirSync(OUT, { recursive: true });
  const index = {};
  for (const bankId of BANKS) {
    const words = BANK_DATA[bankId].words;
    for (let block = 1; block <= 5; block++) {
      for (const type of ['word', 'example']) {
        const level0 = (block - 1) * BLOCK_LEVELS + 1;
        const slice = words.slice((level0 - 1) * 10, level0 * 10 + 90);
        // slice 应为本块 100 词
        if (slice.length !== 100) throw new Error(`unexpected slice ${bankId} block ${block}: ${slice.length}`);
        const files = [];
        const clips = {};
        let t = 0;
        for (let i = 0; i < slice.length; i++) {
          const levelNo = level0 + Math.floor(i / 10);
          const slug = slice[i].w;
          const f = clipPath(bankId, levelNo, type, slug);
          if (!fs.existsSync(f)) throw new Error('missing clip: ' + f);
          const d = await duration(f);
          files.push(f);
          clips[slug] = [+t.toFixed(3), +d.toFixed(3)];
          t += d;
        }
        const key = `${bankId}-${block}-${type}`;
        const listFile = path.join(OUT, key + '.txt');
        fs.writeFileSync(listFile, files.map(f => `file '${f.replace(/'/g, "'\\''")}'`).join('\n') + '\n');
        const outFile = path.join(OUT, key + '.mp3');
        await run('ffmpeg', ['-y', '-v', 'error', '-f', 'concat', '-safe', '0', '-i', listFile, '-c', 'copy', outFile]);
        fs.unlinkSync(listFile);
        index[key] = { file: `audio-sprites/${key}.mp3`, clips };
        console.log(key, 'clips=100', 'dur=' + t.toFixed(1) + 's', 'size=' + (fs.statSync(outFile).size / 1024).toFixed(0) + 'KB');
      }
    }
  }
  fs.writeFileSync(path.join(OUT, 'index.json'), JSON.stringify(index));
  const totalMB = fs.readdirSync(OUT).filter(f => f.endsWith('.mp3'))
    .reduce((s, f) => s + fs.statSync(path.join(OUT, f)).size, 0) / 1048576;
  console.log('sprites total:', totalMB.toFixed(1) + 'MB, files:', fs.readdirSync(OUT).length);
}

main().catch(e => { console.error(e); process.exit(1); });
