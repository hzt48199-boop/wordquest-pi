#!/usr/bin/env python3
"""补齐源音频缺失的 12 条：private / secret / secretary 六词 ×（单词常速 + 例句慢速）。
与原脚本同管线：edge-tts en-US-AriaNeural，word +0%，example -30%，
ffmpeg 去首尾静音 + 单声道 + 24kbps MP3。写回源树 minigame/sub/<库>-<块>/<类型>/。
用法：python3 tools/regen-missing-audio.py
"""
import asyncio
import json
import os
import subprocess
import sys

import edge_tts

# 复用 lesson_audio.py 里已实证的代理 + 证书 + WebSocket 握手补丁
sys.path.insert(0, "/home/hatch/workspace/tools/edge-tts")
from lesson_audio import ensure_trust_store, patch_aiohttp_handshake, proxy_url

SRC = "/home/hatch/workspace/goals/pi-next/files/word-game-source"
VOICE = "en-US-AriaNeural"
MISSING = [
    ("cet46", 13, "private"), ("cet46", 41, "secret"),
    ("ielts", 22, "private"), ("ielts", 47, "secretary"),
    ("toefl", 7, "private"), ("toefl", 21, "secret"),
]
BLOCK_LEVELS = 10


def load_banks():
    with open(os.path.join(SRC, "minigame/banks.js"), encoding="utf-8") as f:
        text = f.read()
    marker = "\nif (typeof module"
    if marker in text:
        text = text[:text.index(marker)]
    start = text.index("{")
    end = text.rindex("}")
    return json.loads(text[start:end + 1])


def subpackage_name(bank_id, level_no):
    block = (level_no - 1) // BLOCK_LEVELS + 1
    return f"{bank_id}-{block}"


def ffmpeg_process(raw_path, out_path):
    tmp = out_path + ".tmp.mp3"
    cmd = [
        "ffmpeg", "-y", "-v", "error", "-i", raw_path,
        "-af", ("silenceremove=start_periods=1:start_threshold=-50dB:"
                "start_silence=0.1:stop_periods=-1:stop_threshold=-50dB:stop_silence=0.1"),
        "-ac", "1", "-b:a", "24k", tmp,
    ]
    subprocess.run(cmd, check=True)
    os.replace(tmp, out_path)


async def synth_one(kind, bank, word, text, rate, out_path):
    raw_path = f"/tmp/synth-raw/{bank}-{kind}-{word}.mp3"
    os.makedirs("/tmp/synth-raw", exist_ok=True)
    for attempt in range(3):
        try:
            comm = edge_tts.Communicate(text, VOICE, rate=rate, proxy=proxy_url())
            await comm.save(raw_path)
            break
        except Exception as e:
            if attempt == 2:
                return ("fail", bank, kind, word, repr(e)[:200])
            await asyncio.sleep(2 * (attempt + 1))
    try:
        await asyncio.to_thread(ffmpeg_process, raw_path, out_path)
    except Exception as e:
        return ("fail", bank, kind, word, f"ffmpeg: {e!r}"[:200])
    finally:
        try:
            os.remove(raw_path)
        except OSError:
            pass
    return ("ok", bank, kind, word)


async def main():
    banks = load_banks()
    jobs = []
    for bank_id, level_no, word in MISSING:
        entry = banks[bank_id]["words"][(level_no - 1) * 10: level_no * 10]
        hit = [w for w in entry if w["w"] == word]
        if not hit:
            print("NOT IN LEVEL", bank_id, level_no, word)
            continue
        w = hit[0]
        sub = subpackage_name(bank_id, level_no)
        for kind, text, rate in (("word", w["w"], "+0%"), ("example", w["ex"], "-30%")):
            out_dir = os.path.join(SRC, "minigame/sub", sub, kind)
            os.makedirs(out_dir, exist_ok=True)
            out_path = os.path.join(out_dir, word + ".mp3")
            jobs.append((kind, bank_id, word, text, rate, out_path))
    sem = asyncio.Semaphore(4)
    results = []
    async def run(j):
        async with sem:
            return await synth_one(*j)
    for r in await asyncio.gather(*[run(j) for j in jobs]):
        results.append(r)
        print(r)
    ok = sum(1 for r in results if r[0] == "ok")
    print(f"DONE ok={ok}/{len(results)}")
    return 0 if ok == len(results) else 1


if __name__ == "__main__":
    ensure_trust_store()
    patch_aiohttp_handshake()
    sys.exit(asyncio.run(main()))
