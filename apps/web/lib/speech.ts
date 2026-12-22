// Browser Web Speech API helpers (feature-detected, client-only, zero external secret calls).

interface BrowserSpeechRecognition {
  lang: string
  interimResults: boolean
  maxAlternatives: number
  onresult: ((event: { results: ArrayLike<ArrayLike<{ transcript: string }>> }) => void) | null
  onerror: ((event: { error?: string }) => void) | null
  onend: (() => void) | null
  start: () => void
  stop: () => void
}

type SpeechCtor = new () => BrowserSpeechRecognition

function getSpeechCtor(): SpeechCtor | null {
  if (typeof window === 'undefined') return null
  const win = window as unknown as {
    SpeechRecognition?: SpeechCtor
    webkitSpeechRecognition?: SpeechCtor
  }
  return win.SpeechRecognition ?? win.webkitSpeechRecognition ?? null
}

export function isSpeechRecognitionSupported(): boolean {
  return getSpeechCtor() !== null
}

export function isSpeechSynthesisSupported(): boolean {
  return typeof window !== 'undefined' && 'speechSynthesis' in window
}

export function startVoiceDictation(
  options: {
    lang?: string
    onTranscript: (text: string) => void
    onError: (message: string) => void
    onEnd: () => void
  },
): (() => void) | null {
  const Ctor = getSpeechCtor()
  if (!Ctor) {
    options.onError('Voice input is not supported in this browser.')
    options.onEnd()
    return null
  }

  const recognition = new Ctor()
  recognition.lang = options.lang ?? 'en-NG'
  recognition.interimResults = false
  recognition.maxAlternatives = 1

  recognition.onresult = (event) => {
    const first = event.results?.[0]?.[0]?.transcript
    if (typeof first === 'string' && first.trim()) {
      options.onTranscript(first.trim())
    }
  }
  recognition.onerror = (event) => {
    options.onError(
      event?.error === 'not-allowed'
        ? 'Microphone access was denied.'
        : 'Voice capture could not complete. Try typing instead.',
    )
  }
  recognition.onend = () => {
    options.onEnd()
  }

  recognition.start()
  return () => {
    try {
      recognition.stop()
    } catch {
      // Ignore stop errors if already stopped.
    }
  }
}

export function speakText(text: string, onEnd?: () => void, lang = 'en-NG'): boolean {
  if (!isSpeechSynthesisSupported()) return false
  window.speechSynthesis.cancel()
  const utterance = new SpeechSynthesisUtterance(text.slice(0, 4000))
  utterance.lang = lang
  if (onEnd) {
    utterance.onend = onEnd
    utterance.onerror = onEnd
  }
  window.speechSynthesis.speak(utterance)
  return true
}

export function stopSpeaking(): void {
  if (!isSpeechSynthesisSupported()) return
  window.speechSynthesis.cancel()
}
