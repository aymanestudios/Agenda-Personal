// Síntesis de voz del navegador (Web Speech API). La abstracción completa de voz llega en la Fase 3.

export function isSpeechSynthesisSupported(): boolean {
  return typeof window !== 'undefined' && 'speechSynthesis' in window && 'SpeechSynthesisUtterance' in window;
}

function pickSpanishVoice(): SpeechSynthesisVoice | undefined {
  const voices = window.speechSynthesis.getVoices();
  return voices.find((v) => v.lang === 'es-ES') ?? voices.find((v) => v.lang.startsWith('es'));
}

export function speak(text: string, opts: { rate?: number; onEnd?: () => void } = {}): () => void {
  if (!isSpeechSynthesisSupported()) return () => {};
  window.speechSynthesis.cancel();
  const u = new SpeechSynthesisUtterance(text);
  u.lang = 'es-ES';
  u.rate = opts.rate ?? 1;
  const voice = pickSpanishVoice();
  if (voice) u.voice = voice;
  u.onend = () => opts.onEnd?.();
  u.onerror = () => opts.onEnd?.();
  window.speechSynthesis.speak(u);
  return () => window.speechSynthesis.cancel();
}
