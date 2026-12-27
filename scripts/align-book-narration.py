"""Offline alignment of known narration. Never downloads a model or rewrites text.

Uses 10 ms RMS silence detection plus teacher-forced Whisper attention directly on
exact manuscript tokens (avoiding ASR homophone and Simplified/Traditional mismatches
in Chinese). Falls back cleanly to error exit so callers may degrade to FFmpeg silence
or proportional alignment. Requires openai-whisper, torch and a cached base.pt.
"""
import json
import os
import sys

import numpy as np
import torch
import whisper
from whisper.audio import log_mel_spectrogram, pad_or_trim
from whisper.timing import find_alignment
from whisper.tokenizer import get_tokenizer


def letters(text):
    return "".join(c.lower() for c in text if c.isalnum())


def is_cjk_text(lines):
    return any("\u4e00" <= ch <= "\u9fff" for line in lines for ch in line)


def line_weight(text):
    weight = 0.0
    for ch in text:
        if ch.isalnum() or "\u4e00" <= ch <= "\u9fff":
            weight += 1.0
        elif ch.strip():
            weight += 0.35
    return max(0.5, weight)


def detect_silences(silent, min_frames):
    silences = []
    beginning = None
    for i, quiet in enumerate(np.append(silent, False)):
        if quiet and beginning is None:
            beginning = i
        elif not quiet and beginning is not None:
            if i - beginning >= min_frames:
                silences.append((beginning / 100.0, i / 100.0))
            beginning = None
    return silences


def snap_window_boundary(estimate, lower, upper, major_silences, all_silences):
    for pool in (major_silences, all_silences):
        candidates = [(a, b, (a + b) / 2.0, b - a) for a, b in pool if lower < (a + b) / 2.0 < upper]
        if candidates:
            # Prefer nearby wider pauses (>= 0.25s) within +/-4.5s
            best = min(
                candidates,
                key=lambda item: abs(item[2] - estimate) - (0.6 if item[3] >= 0.25 else 0.0),
            )
            if abs(best[2] - estimate) <= 4.5:
                return best[2]
    return max(lower + 0.05, min(upper - 0.05, estimate))


def align_window(model, tokenizer, audio, lines, start_sec, end_sec):
    tokens, ranges = [], []
    for line in lines:
        encoded = tokenizer.encode(line)
        ranges.append((len(tokens), len(tokens) + len(encoded)))
        tokens.extend(encoded)
    if len(tokens) > 420:
        raise ValueError("单段台词超出语音对齐范围。")
    start_sample = max(0, round(start_sec * 16000))
    end_sample = min(len(audio), round(end_sec * 16000))
    chunk = audio[start_sample:end_sample]
    if len(chunk) < 1600:
        raise ValueError("音频片段过短，无法完成对齐。")
    mel = log_mel_spectrogram(pad_or_trim(chunk), n_mels=model.dims.n_mels)
    words = find_alignment(model, tokenizer, tokens, mel, len(chunk) // 160)
    indexed, index = [], 0
    for word in words:
        indexed.append((index, index + len(word.tokens), word))
        index += len(word.tokens)
    aligned = []
    for a, b in ranges:
        selected = [w for x, y, w in indexed if x < b and y > a and letters(w.word)]
        if not selected:
            # Fallback to any token inside the line range
            selected = [w for x, y, w in indexed if x < b and y > a]
        if not selected:
            raise ValueError("台词对齐结果不完整。")
        probability = float(np.mean([w.probability for w in selected]))
        seg_start = float(start_sec + selected[0].start)
        seg_end = float(start_sec + selected[-1].end)
        if probability < 0.15 or seg_end <= seg_start:
            raise ValueError("台词对齐置信度不足，当前视频保留。")
        aligned.append((seg_start, seg_end, probability))
    return aligned


def align(audio_path, lines, model_path, include_silences=False):
    if not os.path.isfile(model_path):
        raise ValueError("本机没有语音对齐模型，请配置 BOOK_VIDEO_WHISPER_MODEL；不会自动下载或付费。")
    if not lines or len(lines) > 300 or any(not letters(line) for line in lines):
        raise ValueError("台词为空或超过本次对齐范围，请拆分作品。")
    torch.set_num_threads(min(4, os.cpu_count() or 1))
    model = whisper.load_model(model_path, device="cpu")
    audio = whisper.load_audio(audio_path)
    duration = len(audio) / 16000.0
    if duration <= 0 or duration > 1200:
        raise ValueError("自动对齐支持二十分钟以内的整书台词。")

    # 10 ms RMS silence detection upfront
    frame_count = len(audio) // 160
    if frame_count < 10:
        raise ValueError("音频过短，无法对齐。")
    rms = np.sqrt(np.mean(audio[:frame_count * 160].reshape(-1, 160) ** 2, axis=1))
    silent = rms < 10 ** (-38 / 20)
    silences_all = detect_silences(silent, 12)    # >= 120 ms
    silences_major = detect_silences(silent, 18)  # >= 180 ms

    language = "zh" if is_cjk_text(lines) else None
    tokenizer = get_tokenizer(
        model.is_multilingual,
        language=language,
        task="transcribe",
    )

    total_tokens = sum(len(tokenizer.encode(line)) for line in lines)
    forced = []

    if duration <= 28.0 and total_tokens <= 420:
        # Short-audio direct teacher-forced path: zero ASR needed.
        forced = align_window(model, tokenizer, audio, lines, 0.0, duration)
    else:
        # Long-audio silence-windowed teacher-forced path (immune to ASR homophones).
        weights = [line_weight(line) for line in lines]
        total_weight = sum(weights)
        cum_weights = []
        acc = 0.0
        for w in weights:
            acc += w
            cum_weights.append(acc)

        windows = []  # list of (lo_idx, hi_idx)
        lo = 0
        while lo < len(lines):
            prev_w = cum_weights[lo - 1] if lo > 0 else 0.0
            tok_sum = 0
            hi = lo
            while hi < len(lines):
                line_toks = len(tokenizer.encode(lines[hi]))
                est_dur = duration * ((cum_weights[hi] - prev_w) / total_weight)
                if hi > lo and (est_dur > 25.0 or tok_sum + line_toks > 400):
                    break
                tok_sum += line_toks
                hi += 1
            windows.append((lo, hi))
            lo = hi

        boundaries = [0.0]
        for idx in range(len(windows) - 1):
            split_line = windows[idx][1] - 1
            est = duration * (cum_weights[split_line] / total_weight)
            prev_b = boundaries[-1]
            # Keep every window within <= 28.5s when physically possible
            lower = max(prev_b + 0.5, est - 4.5)
            upper = min(duration - 0.5, min(prev_b + 28.5, est + 4.5))
            if upper <= lower:
                boundary = max(prev_b + 0.2, min(duration - 0.2, est))
            else:
                boundary = snap_window_boundary(est, lower, upper, silences_major, silences_all)
            boundaries.append(boundary)
        boundaries.append(duration)

        for idx, (lo_idx, hi_idx) in enumerate(windows):
            w_start = boundaries[idx]
            w_end = boundaries[idx + 1]
            if w_end - w_start > 29.5:
                # Last-resort split if an extreme outlier pause pushed a window wide.
                w_end = min(duration, w_start + 29.0)
            forced.extend(
                align_window(model, tokenizer, audio, lines[lo_idx:hi_idx], w_start, w_end)
            )

    # Snap inter-line cuts into measured silence midpoints when present
    cuts = [0.0]
    for i in range(len(lines) - 1):
        est = (forced[i][1] + forced[i + 1][0]) / 2.0
        lo_bound = max(cuts[-1] + 0.05, forced[i][1] - 0.25)
        hi_bound = min(duration - 0.05, forced[i + 1][0] + 0.25)
        choices = [
            (a + b) / 2.0
            for a, b in silences_all
            if lo_bound <= (a + b) / 2.0 <= hi_bound
        ]
        if choices:
            cut = min(choices, key=lambda x: abs(x - est))
        else:
            cut = max(cuts[-1] + 0.05, min(duration - 0.05, est))
        cuts.append(cut)
    cuts.append(duration)

    result = []
    for i, text in enumerate(lines):
        first = max(0, min(frame_count - 1, round(cuts[i] * 100)))
        last = max(first + 1, min(frame_count, round(cuts[i + 1] * 100)))
        active = np.flatnonzero(~silent[first:last])
        if len(active):
            speech_start = max(cuts[i], (first + int(active[0])) / 100.0)
            speech_end = min(cuts[i + 1], (first + int(active[-1]) + 1) / 100.0)
        else:
            speech_start = max(cuts[i], forced[i][0])
            speech_end = min(cuts[i + 1], max(forced[i][1], speech_start + 0.05))
        result.append({
            "text": text,
            "start": round(speech_start, 3),
            "end": round(max(speech_end, speech_start + 0.05), 3),
            "cutStart": round(max(cuts[i], speech_start - 0.08), 3),
            "cutEnd": round(min(cuts[i + 1], max(speech_end, speech_start + 0.05) + 0.12), 3),
            "probability": round(forced[i][2], 4),
        })

    if include_silences:
        return {
            "duration": round(duration, 3),
            "lines": result,
            "silences": [{"startSec": round(a, 3), "endSec": round(b, 3)} for a, b in silences_all],
        }
    return result


if __name__ == "__main__":
    try:
        with open(sys.argv[1], encoding="utf-8") as fh:
            request = json.load(fh)
        output_data = align(
            request["audioPath"],
            request["lines"],
            request["modelPath"],
            bool(request.get("includeSilences", False)),
        )
        with open(sys.argv[2], "w", encoding="utf-8") as output:
            json.dump(output_data, output, ensure_ascii=False)
    except Exception as error:
        print(str(error), file=sys.stderr)
        sys.exit(1)
