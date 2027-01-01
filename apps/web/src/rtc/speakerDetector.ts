/**
 * Client-side Web Audio API AnalyserNode active-speaker detector.
 * Strictly instantiated ONLY after the user clicks "Join video call" and a live
 * microphone track exists.
 */
export class LocalSpeakerDetector {
  private audioCtx: AudioContext | null = null;
  private analyser: AnalyserNode | null = null;
  private source: MediaStreamAudioSourceNode | null = null;
  private timer: ReturnType<typeof setInterval> | null = null;
  private speaking = false;
  private lastAboveAt = 0;
  private readonly onSpeakingChange: (speaking: boolean) => void;

  constructor(onSpeakingChange: (speaking: boolean) => void) {
    this.onSpeakingChange = onSpeakingChange;
  }

  start(track: MediaStreamTrack | null | undefined): void {
    this.stop();
    if (!track || track.readyState !== 'live') return;
    if (typeof window === 'undefined' || typeof AudioContext === 'undefined') return;

    try {
      const ctx = new AudioContext();
      const stream = new MediaStream([track]);
      const source = ctx.createMediaStreamSource(stream);
      const analyser = ctx.createAnalyser();
      analyser.fftSize = 256;
      source.connect(analyser);

      const data = new Uint8Array(analyser.fftSize);
      this.audioCtx = ctx;
      this.source = source;
      this.analyser = analyser;

      this.timer = globalThis.setInterval(() => {
        if (!this.analyser) return;
        this.analyser.getByteTimeDomainData(data);
        let sumSq = 0;
        for (let i = 0; i < data.length; i += 1) {
          const v = (data[i]! - 128) / 128;
          sumSq += v * v;
        }
        const rms = Math.sqrt(sumSq / data.length);
        const now = Date.now();
        if (rms > 0.026) {
          this.lastAboveAt = now;
          if (!this.speaking) {
            this.speaking = true;
            this.onSpeakingChange(true);
          }
        } else if (this.speaking && now - this.lastAboveAt > 550) {
          this.speaking = false;
          this.onSpeakingChange(false);
        }
      }, 180);
    } catch {
      this.stop();
    }
  }

  stop(): void {
    if (this.timer !== null) {
      globalThis.clearInterval(this.timer);
      this.timer = null;
    }
    try {
      this.source?.disconnect();
    } catch {
      // Ignore teardown errors
    }
    this.source = null;
    this.analyser = null;
    if (this.audioCtx) {
      void this.audioCtx.close().catch(() => {});
      this.audioCtx = null;
    }
    if (this.speaking) {
      this.speaking = false;
      this.onSpeakingChange(false);
    }
  }
}
