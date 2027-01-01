let speechActive = false;

export function setSpeechActive(active: boolean): void {
  speechActive = active;
}

export function isSpeechActive(): boolean {
  if (speechActive) return true;
  if (typeof window !== "undefined" && "speechSynthesis" in window) {
    try {
      return Boolean(window.speechSynthesis.speaking);
    } catch {
      return false;
    }
  }
  return false;
}
