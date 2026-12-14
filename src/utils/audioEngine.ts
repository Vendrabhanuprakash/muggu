import {AudioMode} from '../types/muggu';

// Gentle Mohanam / auspicious pentatonic melody frequencies (Hz)
const MELODY_NOTES = [
  261.63, // C4
  329.63, // E4
  392.0,  // G4
  440.0,  // A4
  523.25, // C5
  440.0,  // A4
  392.0,  // G4
  329.63, // E4
  293.66, // D4
  329.63, // E4
  392.0,  // G4
  523.25, // C5
  587.33, // D5
  523.25, // C5
  440.0,  // A4
  392.0,  // G4
];

const BASS_NOTES = [130.81, 130.81, 146.83, 164.81]; // C3, C3, D3, E3

export class PeacefulAudioEngine {
  private ctx: AudioContext | null = null;
  private masterGain: GainNode | null = null;
  private streamDest: MediaStreamAudioDestinationNode | null = null;
  private schedulerId: number | null = null;
  private stepIndex = 0;
  private customBuffer: AudioBuffer | null = null;
  private customSource: AudioBufferSourceNode | null = null;
  private isRunning = false;
  private currentMode: AudioMode = 'builtin';

  private ensureContext() {
    if (!this.ctx) {
      const AudioCtx = window.AudioContext || (window as unknown as {webkitAudioContext: typeof AudioContext}).webkitAudioContext;
      this.ctx = new AudioCtx();
      this.masterGain = this.ctx.createGain();
      this.masterGain.gain.value = 0.28;
      this.masterGain.connect(this.ctx.destination);
      this.streamDest = this.ctx.createMediaStreamDestination();
      this.masterGain.connect(this.streamDest);
    }
    if (this.ctx.state === 'suspended') {
      void this.ctx.resume();
    }
  }

  public async loadCustomAudioFile(file: File): Promise<string> {
    this.ensureContext();
    if (!this.ctx) throw new Error('AudioContext unavailable');
    const arrayBuffer = await file.arrayBuffer();
    this.customBuffer = await this.ctx.decodeAudioData(arrayBuffer);
    return file.name;
  }

  public getExportAudioTrack(): MediaStreamTrack | null {
    if (!this.streamDest) return null;
    const tracks = this.streamDest.stream.getAudioTracks();
    return tracks[0] ?? null;
  }

  public start(mode: AudioMode, forExport = false): MediaStreamTrack | null {
    this.stop();
    this.currentMode = mode;
    if (mode === 'none') return null;

    this.ensureContext();
    if (!this.ctx || !this.masterGain) return null;
    this.isRunning = true;

    if (mode === 'custom' && this.customBuffer) {
      const src = this.ctx.createBufferSource();
      src.buffer = this.customBuffer;
      src.loop = true;
      src.connect(this.masterGain);
      src.start();
      this.customSource = src;
      return forExport ? this.getExportAudioTrack() : null;
    }

    // Built-in gentle electric piano / santoor-like arpeggio
    this.stepIndex = 0;
    const playStep = () => {
      if (!this.isRunning || !this.ctx || !this.masterGain || this.currentMode !== 'builtin') return;
      const now = this.ctx.currentTime;
      const freq = MELODY_NOTES[this.stepIndex % MELODY_NOTES.length];
      this.triggerSoftNote(freq, now, 1.35, 0.22);

      if (this.stepIndex % 4 === 0) {
        const bassFreq = BASS_NOTES[Math.floor(this.stepIndex / 4) % BASS_NOTES.length];
        this.triggerWarmPad(bassFreq, now, 2.2, 0.14);
      }
      this.stepIndex++;
    };

    playStep();
    this.schedulerId = window.setInterval(playStep, 580);

    return forExport ? this.getExportAudioTrack() : null;
  }

  /**
   * Render the full music track offline in milliseconds (no real-time waiting) for fast video export.
   */
  public async renderOfflineTrack(mode: AudioMode, durationSec: number): Promise<AudioBuffer | null> {
    if (mode === 'none') return null;

    const sampleRate = 48000;
    const totalSamples = Math.max(1, Math.ceil(durationSec * sampleRate));
    const offline = new OfflineAudioContext(2, totalSamples, sampleRate);
    const masterGain = offline.createGain();
    masterGain.gain.setValueAtTime(0.28, 0);

    const fadeStart = Math.max(0, durationSec - 1.2);
    if (fadeStart < durationSec) {
      masterGain.gain.setValueAtTime(0.28, fadeStart);
      masterGain.gain.linearRampToValueAtTime(0.001, durationSec);
    }
    masterGain.connect(offline.destination);

    if (mode === 'custom' && this.customBuffer) {
      const src = offline.createBufferSource();
      src.buffer = this.customBuffer;
      src.loop = true;
      src.connect(masterGain);
      src.start(0);
      return offline.startRendering();
    }

    // Schedule built-in Soft Piano arpeggio across the full target video duration
    const stepSec = 0.58;
    const steps = Math.ceil(durationSec / stepSec);
    for (let step = 0; step < steps; step++) {
      const t = step * stepSec;
      const freq = MELODY_NOTES[step % MELODY_NOTES.length];
      this.triggerSoftNoteOn(offline, masterGain, freq, t, 1.35, 0.22);
      if (step % 4 === 0) {
        const bassFreq = BASS_NOTES[Math.floor(step / 4) % BASS_NOTES.length];
        this.triggerWarmPadOn(offline, masterGain, bassFreq, t, 2.2, 0.14);
      }
    }

    return offline.startRendering();
  }

  private triggerSoftNote(freq: number, startTime: number, duration: number, peakGain: number) {
    if (!this.ctx || !this.masterGain) return;
    this.triggerSoftNoteOn(this.ctx, this.masterGain, freq, startTime, duration, peakGain);
  }

  private triggerWarmPad(freq: number, startTime: number, duration: number, peakGain: number) {
    if (!this.ctx || !this.masterGain) return;
    this.triggerWarmPadOn(this.ctx, this.masterGain, freq, startTime, duration, peakGain);
  }

  private triggerSoftNoteOn(
    ctx: BaseAudioContext,
    dest: AudioNode,
    freq: number,
    startTime: number,
    duration: number,
    peakGain: number
  ) {
    const osc1 = ctx.createOscillator();
    const osc2 = ctx.createOscillator();
    const gain = ctx.createGain();
    const filter = ctx.createBiquadFilter();

    osc1.type = 'sine';
    osc1.frequency.setValueAtTime(freq, startTime);

    osc2.type = 'triangle';
    osc2.frequency.setValueAtTime(freq * 2, startTime);

    const harmonicGain = ctx.createGain();
    harmonicGain.gain.setValueAtTime(0.18, startTime);

    filter.type = 'lowpass';
    filter.frequency.setValueAtTime(1600, startTime);
    filter.frequency.exponentialRampToValueAtTime(520, startTime + duration);

    gain.gain.setValueAtTime(0.0001, startTime);
    gain.gain.linearRampToValueAtTime(peakGain, startTime + 0.035);
    gain.gain.exponentialRampToValueAtTime(0.0005, startTime + duration);

    osc1.connect(filter);
    osc2.connect(harmonicGain);
    harmonicGain.connect(filter);
    filter.connect(gain);
    gain.connect(dest);

    osc1.start(startTime);
    osc2.start(startTime);
    osc1.stop(startTime + duration + 0.05);
    osc2.stop(startTime + duration + 0.05);
  }

  private triggerWarmPadOn(
    ctx: BaseAudioContext,
    dest: AudioNode,
    freq: number,
    startTime: number,
    duration: number,
    peakGain: number
  ) {
    const osc = ctx.createOscillator();
    const gain = ctx.createGain();
    osc.type = 'sine';
    osc.frequency.setValueAtTime(freq, startTime);

    gain.gain.setValueAtTime(0.0001, startTime);
    gain.gain.linearRampToValueAtTime(peakGain, startTime + 0.25);
    gain.gain.exponentialRampToValueAtTime(0.0005, startTime + duration);

    osc.connect(gain);
    gain.connect(dest);
    osc.start(startTime);
    osc.stop(startTime + duration + 0.05);
  }

  public stop() {
    this.isRunning = false;
    if (this.schedulerId !== null) {
      clearInterval(this.schedulerId);
      this.schedulerId = null;
    }
    if (this.customSource) {
      try {
        this.customSource.stop();
      } catch {
        // Ignore already stopped
      }
      this.customSource.disconnect();
      this.customSource = null;
    }
  }

  public dispose() {
    this.stop();
    if (this.ctx) {
      void this.ctx.close();
      this.ctx = null;
    }
  }
}
