/** Web Audio API 오실레이터로 만드는 짧은 종료 차임 (오디오 파일 없음) */
type AudioContextCtor = typeof AudioContext;

function getAudioContextCtor(): AudioContextCtor | null {
  if (typeof window === "undefined") return null;
  const w = window as unknown as { AudioContext?: AudioContextCtor; webkitAudioContext?: AudioContextCtor };
  return w.AudioContext ?? w.webkitAudioContext ?? null;
}

export function isChimeSupported(): boolean {
  return getAudioContextCtor() !== null;
}

/** 두 음(880Hz → 660Hz)의 짧은 차임. 재생에 성공하면 true. */
export function playChime(): boolean {
  const Ctor = getAudioContextCtor();
  if (!Ctor) return false;
  try {
    const ctx = new Ctor();
    const start = ctx.currentTime + 0.02;
    const notes = [880, 660];
    notes.forEach((freq, i) => {
      const osc = ctx.createOscillator();
      const gain = ctx.createGain();
      osc.type = "sine";
      osc.frequency.value = freq;
      const t0 = start + i * 0.24;
      gain.gain.setValueAtTime(0.0001, t0);
      gain.gain.exponentialRampToValueAtTime(0.18, t0 + 0.02);
      gain.gain.exponentialRampToValueAtTime(0.0001, t0 + 0.2);
      osc.connect(gain);
      gain.connect(ctx.destination);
      osc.start(t0);
      osc.stop(t0 + 0.22);
    });
    setTimeout(() => {
      try {
        void ctx.close();
      } catch {
        // 무시
      }
    }, 800);
    return true;
  } catch {
    return false;
  }
}
