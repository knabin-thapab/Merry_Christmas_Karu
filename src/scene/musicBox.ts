const BACKGROUND_TRACK_URL =
  '/assets/aistudio/tiktok_Jingle_Bells_New_Dance_Trend___CapCut_trending_dance_aidance_viral_mp3-192k_898d6906.mp3';

/**
 * Holiday soundtrack controller playing the uploaded track seamlessly with
 * gentle fade-in, loop, mute/tab pause support, and subtle tap/hug chimes.
 */
export class HolidayMusicBox {
  private audio: HTMLAudioElement | null = null;
  private ctx: AudioContext | null = null;
  private fadeTimerId: number | null = null;
  private isPlaying = false;
  private readonly targetVolume = 0.72;

  constructor() {
    const audio = new Audio(BACKGROUND_TRACK_URL);
    audio.loop = true;
    audio.preload = 'auto';
    audio.volume = 0;
    this.audio = audio;
  }

  private ensureAudioContext(): AudioContext | null {
    if (!this.ctx) {
      const AudioCtx =
        window.AudioContext ||
        (window as unknown as { webkitAudioContext: typeof AudioContext }).webkitAudioContext;
      if (!AudioCtx) return null;
      this.ctx = new AudioCtx();
    }
    if (this.ctx.state === 'suspended') {
      void this.ctx.resume();
    }
    return this.ctx;
  }

  private clearFade(): void {
    if (this.fadeTimerId !== null) {
      window.clearInterval(this.fadeTimerId);
      this.fadeTimerId = null;
    }
  }

  private fadeTo(target: number, durationMs: number, onComplete?: () => void): void {
    const audio = this.audio;
    if (!audio) return;
    this.clearFade();

    const startVol = audio.volume;
    const startTime = performance.now();

    this.fadeTimerId = window.setInterval(() => {
      if (!this.audio) {
        this.clearFade();
        return;
      }
      const progress = Math.min(1, (performance.now() - startTime) / durationMs);
      this.audio.volume = Math.max(0, Math.min(1, startVol + (target - startVol) * progress));
      if (progress >= 1) {
        this.clearFade();
        onComplete?.();
      }
    }, 30);
  }

  private playChime(freq: number, durationSec: number): void {
    if (!this.ctx || this.ctx.state !== 'running') return;
    const now = this.ctx.currentTime;

    const osc = this.ctx.createOscillator();
    const harmonic = this.ctx.createOscillator();
    const gain = this.ctx.createGain();
    const hGain = this.ctx.createGain();

    osc.type = 'sine';
    osc.frequency.setValueAtTime(freq, now);

    harmonic.type = 'triangle';
    harmonic.frequency.setValueAtTime(freq * 2, now);

    gain.gain.setValueAtTime(0.0001, now);
    gain.gain.exponentialRampToValueAtTime(0.045, now + 0.015);
    gain.gain.exponentialRampToValueAtTime(0.0001, now + Math.max(0.65, durationSec * 1.6));

    hGain.gain.setValueAtTime(0.0001, now);
    hGain.gain.exponentialRampToValueAtTime(0.012, now + 0.01);
    hGain.gain.exponentialRampToValueAtTime(0.0001, now + 0.4);

    osc.connect(gain);
    harmonic.connect(hGain);
    hGain.connect(gain);
    gain.connect(this.ctx.destination);

    osc.start(now);
    harmonic.start(now);
    osc.stop(now + Math.max(0.75, durationSec * 1.7));
    harmonic.stop(now + 0.45);
  }

  public start(): void {
    if (this.isPlaying) return;
    this.isPlaying = true;
    this.ensureAudioContext();

    const audio = this.audio;
    if (!audio) return;

    this.clearFade();
    if (audio.paused) {
      audio.volume = 0;
    }

    const playPromise = audio.play();
    if (playPromise && typeof playPromise.then === 'function') {
      playPromise
        .then(() => {
          if (this.isPlaying) {
            this.fadeTo(this.targetVolume, 450);
          }
        })
        .catch(() => {
          this.isPlaying = false;
        });
    } else {
      this.fadeTo(this.targetVolume, 450);
    }
  }

  public playHeartTapChime(): void {
    if (!this.isPlaying) return;
    const ctx = this.ensureAudioContext();
    if (!ctx || ctx.state !== 'running') return;
    this.playChime(783.99, 0.5);
    window.setTimeout(() => this.playChime(1046.5, 0.65), 85);
  }

  public playHugChime(): void {
    if (!this.isPlaying) return;
    const ctx = this.ensureAudioContext();
    if (!ctx || ctx.state !== 'running') return;
    const notes = [523.25, 659.25, 783.99, 1046.5];
    notes.forEach((freq, idx) => {
      window.setTimeout(() => this.playChime(freq, 0.65), idx * 70);
    });
  }

  public stop(): void {
    this.isPlaying = false;
    this.clearFade();
    if (this.audio) {
      this.audio.pause();
    }
  }

  public dispose(): void {
    this.stop();
    if (this.audio) {
      this.audio.src = '';
      this.audio = null;
    }
    if (this.ctx) {
      void this.ctx.close();
      this.ctx = null;
    }
  }
}
