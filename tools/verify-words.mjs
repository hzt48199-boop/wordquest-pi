// 核对 banks.js 2000 词与源音频文件的对应关系（只读检查，不写文件）。
// 用法：node tools/verify-words.mjs
import fs from 'node:fs';
import path from 'node:path';
import vm from 'node:vm';

const SRC = '/home/hatch/workspace/goals/pi-next/files/word-game-source';
const banksSrc = fs.readFileSync(path.join(SRC, 'minigame/banks.js'), 'utf8');
const sandbox = {};
vm.createContext(sandbox);
vm.runInContext(banksSrc + '\nthis.__BANKS = BANKS;', sandbox);
const BANKS = sandbox.__BANKS;

const BLOCK_LEVELS = 10;
function subpackageName(bankId, levelNo) {
  if (levelNo <= 1) return null;
  const block = Math.floor((levelNo - 1) / BLOCK_LEVELS) + 1;
  return bankId + '-' + block;
}
function audioPath(bankId, levelNo, type, slug) {
  if (levelNo <= 1) return 'minigame/audio/' + bankId + '/' + type + '/' + slug + '.mp3';
  return 'minigame/sub/' + subpackageName(bankId, levelNo) + '/' + type + '/' + slug + '.mp3';
}

let total = 0, missing = [], weirdSlugs = new Set();
for (const [bankId, bank] of Object.entries(BANKS)) {
  console.log(bankId, bank.name, 'words:', bank.words.length);
  bank.words.forEach((w, i) => {
    const levelNo = Math.floor(i / 10) + 1;
    total++;
    if (!/^[a-z0-9' -]+$/i.test(w.w)) weirdSlugs.add(w.w);
    for (const type of ['word', 'example']) {
      const p = path.join(SRC, audioPath(bankId, levelNo, type, w.w));
      if (!fs.existsSync(p)) missing.push(bankId + ' L' + levelNo + ' ' + type + ' ' + w.w);
    }
  });
}
console.log('total words:', total);
console.log('missing audio files:', missing.length);
console.log(missing.slice(0, 20));
console.log('non-plain slugs:', [...weirdSlugs].slice(0, 20));
