// audio.js — Real-time /s/ detector using Web Audio API
// Heuristics based on spectral energy bands, spectral centroid, peakiness, and Zero-Crossing Rate (ZCR).
// Target distinctions:
// - Correct /s/: strong, concentrated fricative noise in 5–8 kHz
// - Interdental /s/ (~[θ]): diffuse, weaker high-frequency energy; energy concentrated 2–5 kHz
// Implementation notes:
// - We poll AnalyserNode at ~60 Hz (per animation frame), FFT=2048 for ~20–25 ms windows.
// - Convert dB spectrum to linear power; precompute band bin ranges for speed.
// - Latency: rendering + analyser polling typically < ~50 ms on modern devices.
// - A 1 s grace window keeps movement going through brief pauses.
// IMPORTANT: thresholds are conservative and may need calibration per room/mic/child.

export class AudioSDetector {
  constructor({ graceMs = 1000, onState }) {
    this.ctx = null;
    this.src = null;
    this.an = null;
    this.freq = null;
    this.time = null;
    this.sampleRate = 48000; // will be updated after context created
    this.graceMs = graceMs;
    this.onState = onState || (()=>{});

    this.lastCorrectTs = 0;
    this.lastHeardTs = 0;
    this.state = 'idle'; // idle | correct | interdental | noise | silence | mic-fail
    this.enabled = false;
    this._freqIdx = null;
  }

  async start() {
    if (!navigator.mediaDevices?.getUserMedia) {
      this._setState('mic-fail');
      throw new Error('getUserMedia לא זמין בדפדפן זה.');
    }
    try {
      this.ctx = new (window.AudioContext || window.webkitAudioContext)();
      await this.ctx.resume();

      const stream = await navigator.mediaDevices.getUserMedia({
        audio: {
          echoCancellation: false,
          noiseSuppression: false,
          autoGainControl: false,
          channelCount: 1,
          latency: 0
        }
      });
      this.src = this.ctx.createMediaStreamSource(stream);

      this.an = this.ctx.createAnalyser();
      this.an.fftSize = 2048;
      this.an.smoothingTimeConstant = 0.15; // keep responsive yet stable
      this.sampleRate = this.ctx.sampleRate;

      this.freq = new Float32Array(this.an.frequencyBinCount); // dB
      this.time = new Float32Array(this.an.fftSize); // waveform

      this.src.connect(this.an);

      // Precompute bin indices for bands
      this._freqIdx = this._makeFreqIndexer();
      this.enabled = true;
      this._setState('silence');
    } catch (err) {
      console.error(err);
      this._setState('mic-fail');
      throw err;
    }
  }

  stop() {
    this.enabled = false;
    try { this.src?.disconnect(); } catch {}
    try { this.ctx?.close(); } catch {}
    this._setState('idle');
  }

  // Map Hz to analyser bin index
  _makeFreqIndexer() {
    const nyquist = this.sampleRate / 2;
    const n = this.an.frequencyBinCount;
    const hzPerBin = nyquist / n;
    const toIdx = (hz) => Math.max(0, Math.min(n - 1, Math.round(hz / hzPerBin)));

    return {
      toIdx, n, hzPerBin, nyquist,
      bands: {
        low:   [toIdx(0),     toIdx(2000)],   // 0–2 kHz
        mid:   [toIdx(2000),  toIdx(5000)],   // 2–5 kHz
        high:  [toIdx(5000),  toIdx(8000)],   // 5–8 kHz (sibilant focus)
        noise: [toIdx(0),     toIdx(10000)]   // broad band for peak search
      }
    };
  }

  // Compute energy in [i0, i1) over linear power units
  _bandEnergyLinear(dbArr, i0, i1) {
    let sum = 0;
    for (let i = i0; i < i1; i++) {
      // dB to linear power; clamp floor at -120 dB
      const db = Math.max(-120, dbArr[i]);
      sum += Math.pow(10, db / 10);
    }
    return sum / Math.max(1, i1 - i0); // mean power
  }

  _spectralCentroid(dbArr) {
    const { n, hzPerBin } = this._freqIdx;
    let num = 0, den = 0;
    for (let i = 0; i < n; i++) {
      const p = Math.pow(10, Math.max(-120, dbArr[i]) / 10);
      const f = i * hzPerBin;
      num += f * p;
      den += p;
    }
    return den > 0 ? num / den : 0;
  }

  _peakiness(dbArr, i0, i1) {
    // Peak / mean in band
    let peakDb = -200;
    let sum = 0;
    let count = 0;
    for (let i = i0; i < i1; i++) {
      const v = Math.max(-120, dbArr[i]);
      if (v > peakDb) peakDb = v;
      sum += Math.pow(10, v / 10);
      count++;
    }
    const meanLin = sum / Math.max(1, count);
    const peakLin = Math.pow(10, peakDb / 10);
    return meanLin > 0 ? peakLin / meanLin : 0;
  }

  _rmsDb(timeArr) {
    let sum = 0;
    for (let i = 0; i < timeArr.length; i++) {
      const v = timeArr[i];
      sum += v * v;
    }
    const rms = Math.sqrt(sum / timeArr.length);
    const db = 20 * Math.log10(rms + 1e-12);
    return db;
  }

  _zcr(timeArr) {
    let zc = 0;
    let prev = timeArr[0];
    for (let i = 1; i < timeArr.length; i++) {
      const cur = timeArr[i];
      if ((prev >= 0 && cur < 0) || (prev < 0 && cur >= 0)) zc++;
      prev = cur;
    }
    return zc / timeArr.length; // normalized
  }

  /** Run one detection step; returns {state, moving} */
  step(nowMs) {
    if (!this.enabled) {
      return { state: 'idle', moving: false };
    }
    this.an.getFloatFrequencyData(this.freq);
    this.an.getFloatTimeDomainData(this.time);

    const rmsDb = this._rmsDb(this.time);
    const zcr = this._zcr(this.time);

    const { bands } = this._freqIdx;
    const lowE  = this._bandEnergyLinear(this.freq, bands.low[0], bands.low[1]);
    const midE  = this._bandEnergyLinear(this.freq, bands.mid[0], bands.mid[1]);
    const highE = this._bandEnergyLinear(this.freq, bands.high[0], bands.high[1]);
    const totalE = lowE + midE + highE + 1e-9;

    const centroid = this._spectralCentroid(this.freq);
    const peakinessHigh = this._peakiness(this.freq, bands.high[0], bands.high[1]);

    // Heuristic thresholds (tweakable)
    const SILENCE_DB = -55;          // below this -> silence
    const MIN_RMS_FOR_ACTIVITY = -48; // ignore very quiet input
    const MIN_ZCR = 0.04;            // fricatives show higher ZCR
    const HI_SHARE = highE / totalE; // proportion of high-band energy
    const MID_SHARE = midE / totalE;

    let cls = 'noise';

    if (rmsDb < SILENCE_DB) {
      cls = 'silence';
    } else {
      // Candidate: correct /s/
      const isCorrectS =
        HI_SHARE > 0.55 &&
        centroid > 5000 &&
        zcr > MIN_ZCR &&
        peakinessHigh > 2.5 &&
        rmsDb > MIN_RMS_FOR_ACTIVITY;

      // Candidate: interdental /s/ (~theta-like)
      const isInterdental =
        MID_SHARE > HI_SHARE &&
        centroid >= 2000 && centroid < 5000 &&
        rmsDb > MIN_RMS_FOR_ACTIVITY * 0.9; // allow slightly quieter

      if (isCorrectS) cls = 'correct';
      else if (isInterdental) cls = 'interdental';
      else cls = 'noise';
    }

    if (cls !== 'silence') this.lastHeardTs = nowMs;
    if (cls === 'correct') this.lastCorrectTs = nowMs;

    // Grace window for movement
    const moving = (nowMs - this.lastCorrectTs) < this.graceMs;

    // Debounce noise during grace: keep state display as 'correct' while moving, else show actual
    const displayState = moving ? 'correct' : cls;

    if (displayState !== this.state) {
      this._setState(displayState);
    }

    return { state: displayState, moving };
  }

  _setState(s) {
    this.state = s;
    this.onState?.(s);
  }
}
