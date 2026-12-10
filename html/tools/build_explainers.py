#!/usr/bin/env python3
"""Build self-contained, narrated HTML explainers.

Reads html/src/<name>.src.html (scenes + narration JSON), renders narration with Kokoro
(voice af_heart), embeds the audio as base64 MP3 plus player CSS/JS, and writes html/<name>.html.

Setup (Python 3.10-3.12; Kokoro deps lack wheels for newer):
    brew install espeak-ng ffmpeg
    python3.12 -m venv /tmp/kokoro-venv && /tmp/kokoro-venv/bin/pip install kokoro soundfile
Usage:
    /tmp/kokoro-venv/bin/python html/tools/build_explainers.py            # combined nbo-explainer.html
    /tmp/kokoro-venv/bin/python html/tools/build_explainers.py 02-part1-batch
    python3 html/tools/build_explainers.py --silent                       # layout preview, no TTS
"""
import argparse, base64, hashlib, json, re, subprocess, sys, tempfile, wave
from pathlib import Path

HERE = Path(__file__).resolve().parent.parent  # html/: sources in html/src, output + .tts-cache in html/
SRC, CACHE = HERE / "src", HERE / ".tts-cache"
VOICE, SPEED, SR = "af_heart", 1.0, 24000
GAP_SEG, GAP_SCENE = 0.35, 0.9  # seconds of silence between sentences / scenes

# Display text -> spoken text. Applied only to what Kokoro reads; captions keep the original.
SAY = [
    (r"(?i)\b(route)", r"[\1](/ɹˈWt/)"),  # "rowt" (as in cow), not "root"; Kokoro phoneme override
    (r"(?i)\b(demos)\b", r"[\1](/dˈɛmOz/)"),  # DEH-mohz, not "DEE-moss"
    (r"\bProbaLGBM\b", "Proba L G B M"), (r"\bLightGBM\b", "Light G B M"), (r"\bNBO\b", "N B O"),
    (r"\bUDF(s?)\b", r"U D F\1"), (r"\bAUC\b", "A U C"), (r"\bPII\b", "P I I"), (r"\bAI/BI\b", "A I B I"),
    (r"\bMSK\b", "M S K"), (r"\bIAM\b", "I A M"), (r"\bSDK\b", "S D K"), (r"\bAPI\b", "A P I"),
    (r"\bCU_1\b", "C U 1"), (r"\bxxhash64\b", "X X hash 64"), (r"\bkafkajs\b", "kafka J S"),
    (r"\bOAuth\b", "O auth"), (r"\bJSON\b", "Jason"), (r"\bp50\b", "P fifty"), (r"\bp95\b", "P ninety-five"),
    (r"\bp99\b", "P ninety-nine"), (r"\biOS\b", "i O S"), (r"\bAWS\b", "A W S"), (r"\bISO\b", "I S O"),
    (r"\bUTC\b", "U T C"), (r"\bIDs?\b", "I D"), (r"\bUC\b", "Unity Catalog"),
    (r"_", " "), (r"`", ""), (r"\s+->\s+|→", " to "),
]

def spoken(text):
    for pat, rep in SAY:
        text = re.sub(pat, rep, text)
    return text

_pipe = None
def tts(text):
    """Return mono float32 numpy samples at 24 kHz, cached by text hash."""
    import numpy as np
    key = hashlib.sha1(f"{VOICE}|{SPEED}|{text}".encode()).hexdigest()
    f = CACHE / f"{key}.npy"
    if f.exists():
        return np.load(f)
    global _pipe
    if _pipe is None:
        from kokoro import KPipeline
        _pipe = KPipeline(lang_code="a", repo_id="hexgrad/Kokoro-82M")
    parts = []
    for _, _, audio in _pipe(text, voice=VOICE, speed=SPEED, split_pattern=None):
        parts.append(audio.numpy() if hasattr(audio, "numpy") else np.asarray(audio))
    a = np.concatenate(parts).astype("float32")
    CACHE.mkdir(exist_ok=True)
    np.save(f, a)
    return a

def silent_len(text):  # ~160 wpm estimate for --silent previews
    return max(1.2, len(text.split()) / 2.65)

def narration(src):
    m = re.search(r'<script type="application/json" id="narration">(.*?)</script>', src, re.S)
    return json.loads(m.group(1))["scenes"]

def build(name, silent, outdir=HERE):
    src = (SRC / f"{name}.src.html").read_text()
    write(src, narration(src), silent, Path(outdir) / f"{name}.html")

def write(src, scenes, silent, dst):
    import numpy as np
    chunks, timing, t = [], [], 0.0
    for sc in scenes:
        segs, start = [], t
        for line in sc["say"]:
            a = np.zeros(int(silent_len(line) * SR), "float32") if silent else tts(spoken(line))
            d = len(a) / SR
            segs.append({"t0": round(t, 3), "t1": round(t + d, 3), "text": line})
            chunks += [a, np.zeros(int(GAP_SEG * SR), "float32")]
            t += d + GAP_SEG
        chunks.append(np.zeros(int(GAP_SCENE * SR), "float32"))
        t += GAP_SCENE
        timing.append({"id": sc["id"], "title": sc["title"], "start": round(start, 3), "end": round(t, 3), "segs": segs,
                       **({"part": sc["part"]} if "part" in sc else {})})
        print(f"  {sc['id']:>4} {sc['title'][:40]:<40} {t - start:6.1f}s", file=sys.stderr)
    pcm = (np.clip(np.concatenate(chunks), -1, 1) * 32767).astype("<i2")
    with tempfile.TemporaryDirectory() as td:
        wav, mp3 = Path(td, "a.wav"), Path(td, "a.mp3")
        with wave.open(str(wav), "wb") as w:
            w.setnchannels(1); w.setsampwidth(2); w.setframerate(SR); w.writeframes(pcm.tobytes())
        subprocess.run(["ffmpeg", "-loglevel", "error", "-y", "-i", str(wav), "-ac", "1",
                        "-b:a", "16k" if silent else "40k", str(mp3)], check=True)
        b64 = base64.b64encode(mp3.read_bytes()).decode()
    out = (src.replace("<!--PLAYER_CSS-->", f"<style>{(SRC / 'player.css').read_text()}</style>")
              .replace("<!--PLAYER_JS-->", f"<script>{(SRC / 'player.js').read_text()}</script>")
              .replace("/*TIMING*/null", json.dumps(timing))
              .replace("__AUDIO__", f"data:audio/mpeg;base64,{b64}"))
    dst.write_text(out.replace("__MIN__", str(round(t / 60))))
    print(f"{dst.name}: {t / 60:.1f} min, {dst.stat().st_size / 1e6:.1f} MB", file=sys.stderr)

# One file with all explainers: scenes grouped by part in the side list, one audio track.
COMBINED = "nbo-explainer"
PARTS = [("01-overview", "Overview", "Architecture & business purpose"),
         ("02-part1-batch", "Part 1 · Batch", "Part 1: batch pipeline"),
         ("03-part2-realtime", "Part 2 · Real-time", "Part 2: real-time pipeline")]

def build_combined(silent, outdir=HERE):
    import html as H
    stages, scenes = [], []
    for k, (name, _, _) in enumerate(PARTS):
        src = (SRC / f"{name}.src.html").read_text()
        # stage content up to (not including) the </div> that closes #stage, right before #start
        body = re.search(r'<div id="stage">(.*?)</div>\s*<div id="start">', src, re.S).group(1)
        off = re.search(r'<body[^>]*data-map-off="([^"]*)"', src)
        def tag(m, k=k, off=off):
            # prefix scene ids (each part has s1..sN) and carry the part's map-off set onto every scene
            return (f'<section class="scene" id="p{k + 1}-{m.group(1)}" data-part="{k}"'
                    + (f' data-map-off="{off.group(1)}"' if off else '') + m.group(2))
        body = re.sub(r'<section class="scene" id="(s\d+)"([^>]*>)', tag, body)
        # in-scene links to another part's file become jumps within this file
        for j, (other, _, _) in enumerate(PARTS):
            body = body.replace(f'href="{other}.html"', f'href="#part-{j + 1}" data-part="{j}"')
        stages.append(body)
        scenes += [{**sc, "id": f"p{k + 1}-{sc['id']}", "part": k} for sc in narration(src)]
    shell = (SRC / f"{PARTS[0][0]}.src.html").read_text()
    nav = "".join(f'<a data-part="{k}" href="#part-{k + 1}">{k + 1} · {t}</a>' for k, (_, t, _) in enumerate(PARTS))
    parts_js = json.dumps([{"title": f"{k + 1} · {t}", "sub": sub} for k, (_, t, sub) in enumerate(PARTS)])
    shell = re.sub(r'<title>.*?</title>', '<title>NBO Explainer · Next Best Offer with Feature Views</title>', shell, flags=re.S)
    shell = re.sub(r'<nav>.*?</nav>', f'<nav>{nav}</nav>', shell, flags=re.S)
    shell = re.sub(r'<div class="sub">.*?</div>', f'<div class="sub">{H.escape(PARTS[0][2])}</div>', shell, flags=re.S)
    shell = re.sub(r'<div id="stage">.*?<div id="start">', lambda m: '<div id="stage">' + "\n".join(stages) + '</div>\n<div id="start">', shell, flags=re.S)
    shell = re.sub(r'(<div id="start"><div class="play"></div>)<h1>.*?</h1><p>~\d+ min',
                   r'\1<h1>Next Best Offer · Feature Views</h1><p>Overview · Part 1 · Part 2 · ~__MIN__ min', shell, flags=re.S)
    shell = shell.replace('<script>window.TIMING', f'<script>window.PARTS = {parts_js};</script>\n<script>window.TIMING', 1)
    # narration JSON is not needed at runtime; keep the shell small
    shell = re.sub(r'<script type="application/json" id="narration">.*?</script>', '', shell, flags=re.S)
    write(shell, scenes, silent, Path(outdir) / f"{COMBINED}.html")

if __name__ == "__main__":
    ap = argparse.ArgumentParser()
    ap.add_argument("names", nargs="*")
    ap.add_argument("--out", default=str(HERE), help="output directory")
    ap.add_argument("--silent", action="store_true", help="skip TTS; estimated timings + silence")
    a = ap.parse_args()
    for n in a.names or [COMBINED]:
        build_combined(a.silent, a.out) if n == COMBINED else build(n, a.silent, a.out)
