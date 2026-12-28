/** 기기에 설치된 한국어 음성으로 질문을 읽어 주는 TTS 래퍼 (서버 TTS 없음, 선택 기능) */

export function isSpeechSupported(): boolean {
  try {
    return (
      typeof window !== "undefined" &&
      "speechSynthesis" in window &&
      typeof SpeechSynthesisUtterance !== "undefined"
    );
  } catch {
    // 일부 앱 내 브라우저·제한 환경에서는 속성 접근 자체가 막혀 있을 수 있다.
    return false;
  }
}

export function pickKoreanVoice(): SpeechSynthesisVoice | null {
  if (!isSpeechSupported()) return null;
  try {
    const voices = window.speechSynthesis.getVoices() ?? [];
    if (voices.length === 0) return null;
    const ko = voices.filter((v) => v.lang?.toLowerCase().startsWith("ko"));
    if (ko.length === 0) return null;
    return ko.find((v) => v.lang.toLowerCase() === "ko-kr") ?? ko[0];
  } catch {
    return null;
  }
}

export type SpeakOptions = {
  onEnd?: () => void;
  rate?: number;
  pitch?: number;
};

/** 텍스트를 읽어 준다. 지원하지 않으면 false. */
export function speakText(text: string, options: SpeakOptions = {}): boolean {
  if (!isSpeechSupported()) return false;
  const clean = text.trim();
  if (!clean) return false;
  try {
    const synth = window.speechSynthesis;
    synth.cancel();
    const utter = new SpeechSynthesisUtterance(clean);
    utter.lang = "ko-KR";
    utter.rate = options.rate ?? 0.95;
    utter.pitch = options.pitch ?? 1;
    const voice = pickKoreanVoice();
    if (voice) utter.voice = voice;
    if (options.onEnd) utter.onend = () => options.onEnd?.();
    synth.speak(utter);
    return true;
  } catch {
    return false;
  }
}

export function cancelSpeech(): void {
  if (!isSpeechSupported()) return;
  try {
    window.speechSynthesis.cancel();
  } catch {
    // 무시
  }
}
