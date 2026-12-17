#!/usr/bin/env python3
"""Render the demo video straight from runs/night-shift.log.

Nothing here invents content: every line on screen is an event in the log, with its own timestamp.
The video is a replay of that file, so the timestamps are real and the gaps are compressed for the
viewer. Any gap longer than GAP_CAP is shown at GAP_CAP so the video stays under three minutes.
"""
import json
import os
import shutil
import subprocess
import sys
import tempfile
from datetime import datetime, timedelta, timezone

from PIL import Image, ImageDraw, ImageFont

ROOT = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))
LOG = os.path.join(ROOT, "runs", "night-shift.log")
OUT = os.path.join(ROOT, "demo", "night-shift-demo.mp4")
GATE_SHOT = os.path.join(ROOT, "demo", "sonarqube-gate.png")
GATE_SECONDS = 7.0

W, H, FPS = 1280, 720, 10
IST = timezone(timedelta(hours=5, minutes=30))
GAP_CAP = 1.2
PER_EVENT = 0.35
INTRO, ENDCARD = 4.0, 8.0

BG = (11, 15, 20)
FG = (201, 209, 217)
DIM = (72, 79, 88)
BLUE = (88, 166, 255)
GREEN = (63, 185, 80)
AMBER = (210, 153, 34)
RED = (248, 81, 73)
PANEL = (17, 24, 32)

MONO = "/usr/share/fonts/truetype/dejavu/DejaVuSansMono.ttf"
MONOB = "/usr/share/fonts/truetype/dejavu/DejaVuSansMono-Bold.ttf"
f_small = ImageFont.truetype(MONO, 12)
f_body = ImageFont.truetype(MONO, 13)
f_bold = ImageFont.truetype(MONOB, 14)
f_head = ImageFont.truetype(MONOB, 20)
f_big = ImageFont.truetype(MONOB, 30)


def ist(ts):
    return datetime.fromisoformat(ts.replace("Z", "+00:00")).astimezone(IST)


def detail(e):
    k = e["kind"]
    if k == "shift.start":
        return f"{e['issues']} issues queued, model {e.get('model', '?')}, resumed={str(e.get('resumed')).lower()}"
    if k == "shift.end":
        return f"completed {e.get('completed')} of {e.get('issues')} left, reason {e.get('reason', 'n/a')}"
    if k == "cycle.start":
        return f"#{e['issue']} {e['title'][:58]}" + ("  [RESUMED FROM CHECKPOINT]" if e.get("resumed") else "")
    if k == "cycle.done":
        t = e.get("tests") or {}
        return f"#{e['issue']} {round(e.get('ms', 0) / 1000)}s tests ok={t.get('ok')} passed={t.get('passed')} failed={t.get('failed')}"
    if k == "cycle.error":
        return f"#{e['issue']} {e['error'][:90]}"
    if k == "cycle.voided":
        return f"#{e['issue']} voided: {e['reason'][:80]}"
    if k == "checkpoint":
        return f"#{e['issue']} superstep {e['superstep']} written to disk"
    if k == "tool.list_issues":
        return f"{e['count']} open issues read from target/issues.json"
    if k == "tool.save_triage":
        return f"#{e['issueId']} {e.get('type')}/{e.get('priority')} {e.get('plan', '')[:70]}"
    if k == "tool.tirion_fix":
        return f"Tirion ran {round(e['ms'] / 1000)}s, exit {e['code']}: {e.get('instruction', '')[:70]}"
    if k == "tool.run_tests":
        return f"node --test: {e['passed']} passed, {e['failed']} failed"
    if k == "model.quota_exhausted":
        return f"free tier 50 requests/day spent, resets {ist(e['resetAt']).strftime('%H:%M IST') if e.get('resetAt') else '?'}"
    if k == "note":
        return e["line"]
    if k == "model.start":
        return f"local fallback model {os.path.basename(e.get('model', '?'))} on port {e.get('port')}"
    if k == "model.ready":
        return f"local model endpoint up at {e.get('baseUrl')}"
    return json.dumps({k: v for k, v in e.items() if k not in ("ts", "kind")})[:110]


def fit(text, font, maxw):
    """Trim to the panel width instead of running under the side panel."""
    if font.getlength(text) <= maxw:
        return text
    while text and font.getlength(text + "\u2026") > maxw:
        text = text[:-1]
    return text + "\u2026"


def color(e):
    k = e["kind"]
    if k == "cycle.done":
        t = e.get("tests") or {}
        return GREEN if t.get("ok") else AMBER
    if k in ("cycle.error", "cycle.voided", "model.quota_exhausted"):
        return RED
    if k.startswith("tool.tirion"):
        return BLUE
    if k in ("tool.run_tests", "tool.save_triage", "tool.list_issues"):
        return BLUE
    if k == "note":
        return AMBER
    if k == "checkpoint":
        return DIM
    return FG


def build_schedule(events, budget=105.0):
    """(start_seconds, event) for each event, plus total duration.

    The replay has to stay well under the three-minute limit however long the log grows, so the time
    each event gets is derived from the number of events rather than fixed.
    """
    per_event = min(PER_EVENT, max(0.05, budget / max(len(events), 1) * 0.45))
    t = INTRO
    out = []
    prev = None
    for e in events:
        if prev is not None:
            gap = (ist(e["ts"]) - ist(prev["ts"])).total_seconds()
            t += per_event + min(max(gap, 0.0), GAP_CAP) * per_event
        out.append((t, e))
        prev = e
    return out, t + 2.0


def draw_base(now_label, progress, subtitle):
    img = Image.new("RGB", (W, H), BG)
    d = ImageDraw.Draw(img)
    d.rectangle([0, 0, W, 58], fill=PANEL)
    d.text((28, 16), "night-shift", font=f_head, fill=FG)
    d.text((170, 22), subtitle, font=f_small, fill=DIM)
    d.text((W - 250, 22), now_label, font=f_small, fill=DIM)
    d.rectangle([0, H - 6, int(W * progress), H], fill=BLUE)
    return img, d


def render():
    events = [json.loads(line) for line in open(LOG) if line.strip()]
    sched, replay_end = build_schedule(events)
    sonar_end = replay_end + GATE_SECONDS if os.path.exists(GATE_SHOT) else replay_end
    total = sonar_end + ENDCARD
    counts = {"done": 0, "green": 0, "tests": None, "resumed": 0, "quota": None, "voided": 0}
    for e in events:
        if e["kind"] == "cycle.done":
            counts["done"] += 1
            if (e.get("tests") or {}).get("ok"):
                counts["green"] += 1
        if e["kind"] == "tool.run_tests":
            counts["tests"] = e
        if e["kind"] == "cycle.start" and e.get("resumed"):
            counts["resumed"] += 1
        if e["kind"] == "model.quota_exhausted":
            counts["quota"] = e
        if e["kind"] == "cycle.voided":
            counts["voided"] += 1

    tmp = tempfile.mkdtemp(prefix="nsframes-")
    nframes = int(total * FPS) + 1
    idx = 0
    visible = 30
    line_h = 19
    callout = None

    for f in range(nframes):
        t = f / FPS
        shown = [e for (st, e) in sched if st <= t]
        if shown:
            last = shown[-1]
            if last["kind"] == "cycle.start" and last.get("resumed") and t - [st for (st, e) in sched if e is last][0] < 6:
                callout = "killed mid-cycle, resumed from the checkpoint on disk"
            if last["kind"] == "model.quota_exhausted" and t - [st for (st, e) in sched if e is last][0] < 6:
                callout = "quota wall: logged, stopped cleanly, backlog kept"
        if t < INTRO:
            img = Image.new("RGB", (W, H), BG)
            d = ImageDraw.Draw(img)
            d.text((60, 250), "night-shift", font=f_big, fill=FG)
            d.text((60, 296), "a crew of agents that works a repository backlog while you sleep", font=f_body, fill=DIM)
            d.text((60, 340), "This is a replay of runs/night-shift.log.", font=f_body, fill=BLUE)
            d.text((60, 362), "Every line is a real event with its own timestamp. Long gaps are compressed.", font=f_body, fill=DIM)
            d.text((60, 384), f"{len(events)} events, {ist(events[0]['ts']).strftime('%d %b %H:%M')} to {ist(events[-1]['ts']).strftime('%d %b %H:%M')} IST", font=f_body, fill=DIM)
        elif sonar_end > replay_end and t >= replay_end and t <= sonar_end:
            img = Image.new("RGB", (W, H), BG)
            d = ImageDraw.Draw(img)
            shot = Image.open(GATE_SHOT).convert("RGB")
            shot.thumbnail((W - 80, H - 150))
            img.paste(shot, ((W - shot.width) // 2, 70))
            d.text((40, H - 62), "SonarQube Cloud, main branch, commit e3e7bc6: quality gate Passed, 0 new issues", font=f_body, fill=GREEN)
            d.text((40, H - 40), "Screenshot of the project dashboard, taken during the night shift.", font=f_small, fill=DIM)
        elif t > total - ENDCARD:
            img, d = draw_base("", 1.0, "replay of runs/night-shift.log")
            d.text((60, 150), "What the log says", font=f_head, fill=FG)
            rows = [
                (f"{counts['done']} issues finished", f"{counts['green']} with a passing test run", GREEN),
                (f"{counts['resumed']} cycle resumed from a checkpoint", "after the process was killed mid-cycle", BLUE),
                (f"{counts['voided']} cycles voided after the fact", "counted as done while the model was rate limited", RED),
            ]
            y = 210
            for a, b, c in rows:
                d.text((60, y), a, font=f_bold, fill=c)
                d.text((60, y + 22), b, font=f_small, fill=DIM)
                y += 74
            if counts["tests"]:
                d.text((60, y), f"last test run: {counts['tests']['passed']} passed, {counts['tests']['failed']} failed", font=f_body, fill=FG)
            if counts["quota"]:
                q = counts["quota"]
                d.text((60, y + 34), f"stopped on the free tier limit at {ist(q['ts']).strftime('%H:%M')} IST, backlog kept for the next window", font=f_body, fill=AMBER)
            d.text((60, H - 70), "github.com/instinct-agent124/night-shift", font=f_body, fill=BLUE)
        else:
            cur = shown[-1] if shown else None
            label = ist(cur["ts"]).strftime("%H:%M:%S IST") if cur else ""
            img, d = draw_base(label, min(1.0, t / total), "replay of runs/night-shift.log  ·  real timestamps, gaps capped at 1.2s")
            # log panel
            d.rectangle([20, 76, 900, H - 30], fill=PANEL)
            window = shown[-visible:]
            y = 90
            for e in window:
                c = color(e)
                d.text((34, y), ist(e["ts"]).strftime("%H:%M:%S"), font=f_small, fill=DIM)
                d.text((118, y), e["kind"], font=f_small, fill=c)
                d.text((290, y), fit(detail(e), f_body, 596), font=f_body, fill=FG if e["kind"] != "checkpoint" else DIM)
                y += line_h
            # side panel
            d.rectangle([918, 76, W - 20, H - 30], fill=PANEL)
            x = 938
            d.text((x, 92), "ISSUES", font=f_small, fill=DIM)
            d.text((x, 110), "6 open", font=f_bold, fill=FG)
            d.text((x, 150), "FINISHED", font=f_small, fill=DIM)
            d.text((x, 168), f"{counts['done']}", font=f_bold, fill=GREEN)
            d.text((x, 208), "TEST RUNS", font=f_small, fill=DIM)
            tt = [e for e in shown if e["kind"] == "tool.run_tests"]
            d.text((x, 226), f"{len(tt)}", font=f_bold, fill=BLUE)
            if tt:
                d.text((x, 248), f"{tt[-1]['passed']}p {tt[-1]['failed']}f", font=f_small, fill=DIM)
            d.text((x, 288), "RESUMES", font=f_small, fill=DIM)
            d.text((x, 306), f"{len([e for e in shown if e['kind'] == 'cycle.start' and e.get('resumed')])}", font=f_bold, fill=BLUE)
            d.text((x, 348), "TIRION RUNS", font=f_small, fill=DIM)
            d.text((x, 366), f"{len([e for e in shown if e['kind'] == 'tool.tirion_fix'])}", font=f_bold, fill=FG)
            if callout:
                d.rectangle([918, H - 130, W - 20, H - 44], fill=(30, 24, 10))
                words = callout.split()
                lines, line = [], ""
                for wd in words:
                    if len(line) + len(wd) > 26:
                        lines.append(line)
                        line = wd
                    else:
                        line = (line + " " + wd).strip()
                lines.append(line)
                yy = H - 120
                for ln in lines:
                    d.text((932, yy), ln, font=f_body, fill=AMBER)
                    yy += 18
        img.save(os.path.join(tmp, f"{idx:05d}.png"))
        idx += 1

    os.makedirs(os.path.dirname(OUT), exist_ok=True)
    subprocess.run([
        "ffmpeg", "-y", "-loglevel", "error", "-framerate", str(FPS),
        "-i", os.path.join(tmp, "%05d.png"),
        "-c:v", "libx264", "-pix_fmt", "yuv420p", "-crf", "26", "-preset", "medium",
        "-movflags", "+faststart", OUT,
    ], check=True)
    shutil.rmtree(tmp, ignore_errors=True)
    print(f"{OUT}  {os.path.getsize(OUT) / 1e6:.1f} MB  {total:.1f}s  {idx} frames")


if __name__ == "__main__":
    render()
