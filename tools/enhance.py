#!/usr/bin/env python3
"""Local speech enhancement for interview recordings (stand-in for Adobe Podcast Enhance).

DeepFilterNet3 splits the recording into speech and background. The output is

    speech_out = (1 - strength) * speech + strength * studio(speech)
    output     = level(speech_out + background * background_level)

Before that, residual noise is removed from the speech (FFT denoiser) and plosives ("p", "b")
are tamed: the band below 180 Hz is turned down only where it suddenly outweighs the voice.
studio() is the voice chain (low cut, body, less mud, presence, air, de-esser, compression). level() evens
out loud and quiet passages with a slow gain curve driven by the separated speech only
(pauses keep their gain, so the background doesn't pump up), then compresses and normalises to the
target loudness with a -1 dBFS limiter (several passes, so loud targets like -8 LUFS land).

  enhance.py input.wav output.wav [--strength 60] [--background 5] [--loudness -8] [--leveling 100]

strength/background/leveling are percent; loudness is LUFS (0 = leave loudness alone).
Prints the output path.
"""
import argparse
import os
import subprocess
import sys
import tempfile
import warnings

warnings.filterwarnings('ignore')

import numpy as np
import soundfile as sf

SR = 48000
CHUNK = 30 * SR          # DeepFilterNet in pieces, so hour-long interviews fit in memory
OVERLAP = SR // 2        # crossfade between pieces
FFMPEG = next((p for p in ('/opt/homebrew/bin/ffmpeg', '/usr/local/bin/ffmpeg') if os.path.exists(p)), 'ffmpeg')
WIN = SR * 4 // 10      # leveling: speech level measured over 400 ms …
HOP = SR // 10           # … every 100 ms
SMOOTH = 1.5             # seconds, time constant of the gain curve
MAX_BOOST, MAX_CUT = 12.0, 10.0
STUDIO = ('highpass=f=75:p=2,equalizer=f=140:t=q:w=1:g=3,equalizer=f=380:t=q:w=1.2:g=-3,'
          'equalizer=f=3200:t=q:w=1.2:g=2.5,highshelf=f=10000:g=2.5,deesser=i=0.5:m=0.5:f=0.5,'
          'acompressor=threshold=-24dB:ratio=3.5:attack=8:release=120:makeup=1')
CLEAN = 'afftdn=nr=14:nf=-50:tn=1'          # residual noise left in DeepFilterNet's speech
CLEAN_DELAY = 1200       # samples afftdn shifts the audio by (measured at 48 kHz), compensated
# Loud targets: before each stage the signal is set to -18 LUFS, so thresholds always mean the same.
BUS = ('acompressor=threshold=-26dB:ratio=4:attack=5:release=100',      # evens out words
       'acompressor=threshold=-14dB:ratio=20:attack=0.1:release=20:detection=peak:knee=4')  # catches peaks
PLOSIVE_HZ = 180         # plosive band
PLOSIVE_DB = 0.0         # low band may exceed the voice band by this much before it is turned down
PLOSIVE_MAX = 24.0       # dB, strongest reduction
PAUSE_DB = 12.0          # pauses between speech are turned down this much (after compression)
HOLD_PRE, HOLD_POST = 0.05, 0.2   # seconds before/after words that still count as speech


def decode(path):
    raw = subprocess.run([FFMPEG, '-v', 'error', '-i', path, '-vn', '-ar', str(SR), '-f', 'f32le', '-acodec',
                          'pcm_f32le', '-'], capture_output=True, check=True).stdout
    ch = int(subprocess.run([FFMPEG.replace('ffmpeg', 'ffprobe'), '-v', 'error', '-select_streams', 'a:0',
                             '-show_entries', 'stream=channels', '-of', 'default=nw=1:nk=1', path],
                            capture_output=True, text=True, check=True).stdout.strip() or 1)
    return np.frombuffer(raw, dtype='<f4').reshape(-1, ch).T.copy()    # [channels, samples]


def separate(audio):
    import torch
    from df.enhance import enhance, init_df
    model, state, _ = init_df(log_level='ERROR')
    n = audio.shape[1]
    speech = np.zeros_like(audio)
    weight = np.zeros(n, dtype=np.float32)
    fade = np.linspace(0, 1, OVERLAP, dtype=np.float32)
    start = 0
    while start < n:
        end = min(n, start + CHUNK)
        part = enhance(model, state, torch.from_numpy(audio[:, start:end])).numpy()
        w = np.ones(end - start, dtype=np.float32)
        if start > 0:
            w[:OVERLAP] = fade[:end - start]
        if end < n:
            w[-OVERLAP:] = fade[::-1]
        speech[:, start:end] += part * w
        weight[start:end] += w
        if end == n:
            break
        start = end - OVERLAP
    return speech / np.maximum(weight, 1e-6)


def ffilter(audio, chain, delay=0):
    """Runs an ffmpeg filter chain over [channels, samples]; output has the same length.
    delay: samples the chain shifts the audio by; removed again so sync stays sample-exact."""
    n = audio.shape[1]
    audio = np.pad(audio, ((0, 0), (0, delay)))
    with tempfile.TemporaryDirectory() as tmp:
        src, dst = os.path.join(tmp, 'in.wav'), os.path.join(tmp, 'out.wav')
        sf.write(src, audio.T, SR, subtype='FLOAT')
        subprocess.run([FFMPEG, '-v', 'error', '-i', src, '-af', chain, '-c:a', 'pcm_f32le', dst], check=True)
        out, _ = sf.read(dst, dtype='float32', always_2d=True)
    out = out.T[:, delay:delay + n]
    return np.pad(out, ((0, 0), (0, n - out.shape[1])))


def studio(speech):
    return ffilter(speech, STUDIO)


def envelope_db(x, win):
    cs = np.concatenate([[0.0], np.cumsum(np.square(x, dtype=np.float64))])
    i = np.arange(len(x))
    lo, hi = np.maximum(i - win // 2, 0), np.minimum(i + win // 2 + 1, len(x))
    return 10 * np.log10((cs[hi] - cs[lo]) / (hi - lo) + 1e-12)


def deplosive(audio):
    """Turns the band below PLOSIVE_HZ down only where it outweighs the voice band (p/b pops)."""
    from scipy.signal import butter, sosfiltfilt
    low_sos = butter(4, PLOSIVE_HZ, 'lowpass', fs=SR, output='sos')
    voice_sos = butter(2, [300, 3000], 'bandpass', fs=SR, output='sos')
    low = sosfiltfilt(low_sos, audio, axis=1).astype(np.float32)   # zero phase: audio - low is exact
    rest = audio - low
    mono_low, mono_voice = low.mean(axis=0), sosfiltfilt(voice_sos, audio.mean(axis=0))
    win = SR // 100                                                 # 10 ms
    excess = envelope_db(mono_low, win) - envelope_db(mono_voice, win) - PLOSIVE_DB
    cut = np.clip(excess, 0, PLOSIVE_MAX).astype(np.float32)
    # instant attack (look-ahead 5 ms), 80 ms release
    cut = np.maximum(cut, np.concatenate([cut[SR // 200:], np.zeros(SR // 200, np.float32)]))
    a = np.exp(-1 / (SR * 0.08))
    from scipy.signal import lfilter
    rel = lfilter([1 - a], [1, -a], cut).astype(np.float32)
    cut = np.maximum(cut, rel)
    return rest + low * 10 ** (-cut / 20)


def speech_gain(speech, amount):
    """Gain curve in dB (per sample) that pulls every speech passage to the same level."""
    mono = np.mean(speech, axis=0)
    n = len(mono)
    starts = np.arange(0, max(1, n - WIN + 1), HOP)
    cs = np.concatenate([[0.0], np.cumsum(np.square(mono, dtype=np.float64))])
    power = (cs[np.minimum(starts + WIN, n)] - cs[starts]) / WIN + 1e-12
    db = 10 * np.log10(power)
    loud = db[db > -60]
    if not len(loud):
        return np.zeros(n, dtype=np.float32)
    # Active speech: within 25 dB of the loud passages. Everything else is a pause.
    active = (db > np.percentile(loud, 90) - 25) & (db > -60)
    if not active.any():
        return np.zeros(n, dtype=np.float32)
    ref = 10 * np.log10(np.mean(power[active]))
    gain = np.clip(ref - db, -MAX_CUT, MAX_BOOST) * amount
    # Pauses hold the gain of the speech around them.
    idx = np.where(active, np.arange(len(db)), -1)
    idx = np.maximum.accumulate(idx)
    first = np.argmax(active)
    idx[idx < 0] = first
    gain = gain[idx]
    # Zero-phase smoothing (forward + backward one-pole), so gain changes are slow and unbiased.
    a = np.exp(-HOP / SR / SMOOTH)
    for seq in (gain, gain[::-1]):
        for i in range(1, len(seq)):
            seq[i] = a * seq[i - 1] + (1 - a) * seq[i]
    centers = starts + WIN // 2
    return np.interp(np.arange(n), centers, gain).astype(np.float32)


def measure(out):
    import pyloudnorm as pyln
    return pyln.Meter(SR).integrated_loudness(out.T if out.shape[0] > 1 else out[0])


def normalise(out, loudness, after=1.0):
    """after: gain applied behind the limiter (pause expander), included in the loudness target."""
    current = measure(out)
    if not np.isfinite(current):
        return out * after
    if loudness > -14:
        # Loud targets: compress first, so the limiter doesn't have to do all the work.
        for stage in BUS:
            current = measure(out)
            if np.isfinite(current):
                out = ffilter(out * 10 ** ((-18 - current) / 20), stage)
    out = deplosive(out)    # compression lifts the low band again; before the limiter keeps peaks safe
    # Limiter eats loudness: raise the gain into the limiter until the limited result hits the target.
    current = measure(out)
    if not np.isfinite(current):
        return out * after
    gain, result = loudness - current, out
    for _ in range(10):
        result = out * 10 ** (gain / 20)
        if np.abs(result).max() > 10 ** (-1 / 20):
            # Peak safety: limiter at -1 dBFS with delay compensation (keeps sync sample-exact).
            result = ffilter(result, 'alimiter=limit=0.89:level=false:latency=1:attack=1:release=15')
        result = result * after
        miss = loudness - measure(result)
        if abs(miss) < 0.3:
            break
        gain += miss
    return result


def pause_gain(speech, n):
    """Gain in dB that turns pauses (no speech in the separated voice) down by PAUSE_DB."""
    mono = np.mean(speech, axis=0)
    starts = np.arange(0, max(1, len(mono) - WIN + 1), HOP)
    cs = np.concatenate([[0.0], np.cumsum(np.square(mono, dtype=np.float64))])
    db = 10 * np.log10((cs[np.minimum(starts + WIN, len(mono))] - cs[starts]) / WIN + 1e-12)
    loud = db[db > -60]
    if not len(loud):
        return np.zeros(n, dtype=np.float32)
    active = (db > np.percentile(loud, 90) - 25).astype(np.float32)
    pre, post = int(HOLD_PRE * SR / HOP), int(HOLD_POST * SR / HOP)
    active = np.convolve(active, np.ones(post + 1))[:len(active)]            # hold after words
    active = np.convolve(active, np.ones(pre + 1))[pre:pre + len(active)] > 0  # open before words
    gain = np.where(active, 0.0, -PAUSE_DB)
    a = np.exp(-HOP / SR / 0.15)
    for seq in (gain, gain[::-1]):
        for i in range(1, len(seq)):
            seq[i] = max(seq[i], a * seq[i - 1] + (1 - a) * seq[i]) if seq[i] < 0 else seq[i]
    gain = np.maximum(gain, -PAUSE_DB)
    return np.interp(np.arange(n), starts + WIN // 2, gain).astype(np.float32)


def rms(x):
    return float(np.sqrt(np.mean(np.square(x)))) or 1e-9


def process(src, dst, strength, background, loudness=-18, leveling=100):
    audio = decode(src)
    speech = separate(audio)
    noise = audio - speech
    speech = ffilter(speech, CLEAN, CLEAN_DELAY)
    s = strength / 100
    voice = speech
    if s:
        processed = studio(speech)
        voice = (1 - s) * speech + s * processed * (rms(speech) / rms(processed))
    out = deplosive(voice + noise * (background / 100))
    if leveling:
        out = out * 10 ** (speech_gain(speech, leveling / 100) / 20)
    after = 10 ** (pause_gain(speech, out.shape[1]) / 20) if PAUSE_DB else 1.0
    out = normalise(out, loudness, after) if loudness else out * after
    peak = np.abs(out).max()
    if peak > 0.99:
        out *= 0.99 / peak
    # Write next to the target under a hidden name, so Footage Sync never imports a half-written file.
    tmp = os.path.join(os.path.dirname(dst), '.' + os.path.basename(dst) + '.part')
    os.makedirs(os.path.dirname(dst), exist_ok=True)
    with tempfile.TemporaryDirectory() as work:
        raw = os.path.join(work, 'out.wav')
        sf.write(raw, out.T, SR, subtype='FLOAT')
        # Carry over the recorder's metadata (BWF timecode, scene/take), so timecode sync keeps working.
        subprocess.run([FFMPEG, '-v', 'error', '-y', '-i', raw, '-i', src, '-map', '0:a', '-map_metadata', '1',
                        '-write_bext', '1', '-c:a', 'pcm_s24le', '-f', 'wav', tmp], check=True)
    os.replace(tmp, dst)


def main():
    p = argparse.ArgumentParser(description=__doc__, formatter_class=argparse.RawDescriptionHelpFormatter)
    p.add_argument('input')
    p.add_argument('output')
    p.add_argument('--strength', type=float, default=60)
    p.add_argument('--background', type=float, default=5)
    p.add_argument('--loudness', type=float, default=-8)
    p.add_argument('--leveling', type=float, default=100)
    a = p.parse_args()
    try:
        process(a.input, a.output, a.strength, a.background, a.loudness, a.leveling)
    except Exception as e:
        print(f'Fehler: {e}', file=sys.stderr)
        sys.exit(1)
    print(a.output)


if __name__ == '__main__':
    main()
