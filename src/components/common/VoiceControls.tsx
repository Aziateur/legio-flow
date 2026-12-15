import React, { useEffect, useRef, useState } from 'react';
import { Mic, MicOff, Volume2, Square } from 'lucide-react';

export type VoiceLang = 'en-US' | 'fr-FR';

const VOICE_LANG_STORAGE_KEY = 'legio_voice_lang_v1';
const VOICE_LANG_EVENT = 'legio_voice_lang_changed';

export const getSavedVoiceLang = (): VoiceLang => {
  try {
    const saved = localStorage.getItem(VOICE_LANG_STORAGE_KEY);
    if (saved === 'fr-FR' || saved === 'en-US') return saved;
  } catch {
    // ignore
  }
  if (typeof navigator !== 'undefined' && navigator.language?.toLowerCase().startsWith('fr')) {
    return 'fr-FR';
  }
  return 'en-US';
};

export const setSavedVoiceLang = (lang: VoiceLang) => {
  try {
    localStorage.setItem(VOICE_LANG_STORAGE_KEY, lang);
  } catch {
    // ignore
  }
  if (typeof window !== 'undefined') {
    window.dispatchEvent(new CustomEvent(VOICE_LANG_EVENT, { detail: lang }));
  }
};

export const useVoiceLang = (): [VoiceLang, (lang: VoiceLang) => void] => {
  const [lang, setLangState] = useState<VoiceLang>(getSavedVoiceLang);

  useEffect(() => {
    const onChange = (e: Event) => {
      const next = (e as CustomEvent<VoiceLang>).detail;
      if (next === 'en-US' || next === 'fr-FR') {
        setLangState(next);
      }
    };
    window.addEventListener(VOICE_LANG_EVENT, onChange);
    return () => window.removeEventListener(VOICE_LANG_EVENT, onChange);
  }, []);

  const update = (next: VoiceLang) => {
    setLangState(next);
    setSavedVoiceLang(next);
  };

  return [lang, update];
};

export const VoiceLangToggle: React.FC<{ className?: string }> = ({ className = '' }) => {
  const [lang, setLang] = useVoiceLang();
  return (
    <button
      type="button"
      onClick={() => setLang(lang === 'en-US' ? 'fr-FR' : 'en-US')}
      title={`Voice language: ${lang === 'en-US' ? 'English' : 'Français'} (click to switch EN ⇄ FR)`}
      className={`px-2 py-1 rounded-lg bg-slate-950 hover:bg-slate-800 text-slate-300 border border-slate-800 font-mono text-[10px] font-extrabold uppercase tracking-wider transition-colors shrink-0 ${className}`}
    >
      {lang === 'en-US' ? 'EN' : 'FR'}
    </button>
  );
};

interface SpeechRecognitionAlternativeLike {
  transcript: string;
}
interface SpeechRecognitionResultLike {
  isFinal: boolean;
  length: number;
  [index: number]: SpeechRecognitionAlternativeLike;
}
interface SpeechRecognitionEventLike {
  resultIndex: number;
  results: {
    length: number;
    [index: number]: SpeechRecognitionResultLike;
  };
}
interface SpeechRecognitionLike {
  lang: string;
  continuous: boolean;
  interimResults: boolean;
  onresult: ((e: SpeechRecognitionEventLike) => void) | null;
  onerror: ((e: { error?: string }) => void) | null;
  onend: (() => void) | null;
  start: () => void;
  stop: () => void;
}

const getSpeechRecognitionCtor = (): (new () => SpeechRecognitionLike) | null => {
  if (typeof window === 'undefined') return null;
  const w = window as unknown as {
    SpeechRecognition?: new () => SpeechRecognitionLike;
    webkitSpeechRecognition?: new () => SpeechRecognitionLike;
  };
  return w.SpeechRecognition || w.webkitSpeechRecognition || null;
};

interface DictateButtonProps {
  onTranscript: (text: string) => void;
  continuous?: boolean;
  size?: 'xs' | 'sm';
  label?: string;
  title?: string;
  className?: string;
}

export const DictateButton: React.FC<DictateButtonProps> = ({
  onTranscript,
  continuous = false,
  size = 'sm',
  label,
  title,
  className = ''
}) => {
  const [lang] = useVoiceLang();
  const [listening, setListening] = useState(false);
  const [errorMsg, setErrorMsg] = useState<string | null>(null);
  const recRef = useRef<SpeechRecognitionLike | null>(null);
  const callbackRef = useRef(onTranscript);
  callbackRef.current = onTranscript;

  useEffect(() => {
    return () => {
      try {
        recRef.current?.stop();
      } catch {
        // ignore
      }
    };
  }, []);

  const stopListening = () => {
    try {
      recRef.current?.stop();
    } catch {
      // ignore
    }
    recRef.current = null;
    setListening(false);
  };

  const toggleListening = () => {
    if (listening) {
      stopListening();
      return;
    }
    const Ctor = getSpeechRecognitionCtor();
    if (!Ctor) {
      setErrorMsg('Voice dictation requires Chrome, Edge, or Safari.');
      setTimeout(() => setErrorMsg(null), 3500);
      return;
    }
    try {
      const rec = new Ctor();
      rec.lang = lang;
      rec.continuous = continuous;
      rec.interimResults = false;
      rec.onresult = (event: SpeechRecognitionEventLike) => {
        const chunks: string[] = [];
        for (let i = event.resultIndex; i < event.results.length; i++) {
          const res = event.results[i];
          if (res?.isFinal && res[0]?.transcript) {
            chunks.push(res[0].transcript.trim());
          }
        }
        const combined = chunks.join(' ').trim();
        if (combined) {
          callbackRef.current(combined);
        }
      };
      rec.onerror = (ev) => {
        if (ev?.error && ev.error !== 'no-speech' && ev.error !== 'aborted') {
          setErrorMsg(
            ev.error === 'not-allowed'
              ? 'Microphone permission denied.'
              : `Voice error: ${ev.error}`
          );
          setTimeout(() => setErrorMsg(null), 3500);
        }
        setListening(false);
        recRef.current = null;
      };
      rec.onend = () => {
        setListening(false);
        recRef.current = null;
      };
      recRef.current = rec;
      rec.start();
      setListening(true);
      setErrorMsg(null);
    } catch {
      setErrorMsg('Could not start microphone.');
      setTimeout(() => setErrorMsg(null), 3000);
      setListening(false);
    }
  };

  const padCls = size === 'xs' ? 'px-1.5 py-1 text-[10px]' : 'px-2.5 py-1.5 text-xs';
  const iconCls = size === 'xs' ? 'w-3 h-3' : 'w-3.5 h-3.5';

  return (
    <span className="relative inline-flex items-center">
      <button
        type="button"
        onClick={toggleListening}
        title={
          errorMsg ||
          title ||
          (listening
            ? `Listening (${lang === 'en-US' ? 'EN' : 'FR'}) — click to stop`
            : `Dictate with voice (${lang === 'en-US' ? 'EN' : 'FR'})`)
        }
        className={`inline-flex items-center space-x-1 rounded-xl border font-bold transition-all shrink-0 ${padCls} ${
          listening
            ? 'bg-rose-500/20 text-rose-300 border-rose-500/50 animate-pulse shadow-sm shadow-rose-500/20'
            : 'bg-slate-950 hover:bg-slate-800 text-slate-400 hover:text-amber-300 border-slate-800 hover:border-amber-500/35'
        } ${className}`}
      >
        {listening ? <MicOff className={iconCls} /> : <Mic className={iconCls} />}
        {(label || listening) && <span>{listening ? 'Stop Mic' : label}</span>}
      </button>
      {errorMsg && (
        <span className="absolute bottom-full right-0 mb-1.5 whitespace-nowrap px-2.5 py-1 rounded-lg bg-rose-950 border border-rose-500/40 text-[10px] font-bold text-rose-200 shadow-xl z-30">
          {errorMsg}
        </span>
      )}
    </span>
  );
};

interface ReadAloudButtonProps {
  getText: () => string;
  label?: string;
  size?: 'xs' | 'sm';
  title?: string;
  className?: string;
}

const chunkTextForSpeech = (raw: string): string[] => {
  const cleaned = raw.replace(/\s+/g, ' ').trim();
  if (!cleaned) return [];
  const sentences = cleaned.split(/(?<=[.!?\n])\s+/);
  const chunks: string[] = [];
  let buf = '';
  for (const s of sentences) {
    if ((buf + ' ' + s).trim().length > 220 && buf) {
      chunks.push(buf.trim());
      buf = s;
    } else {
      buf = buf ? `${buf} ${s}` : s;
    }
  }
  if (buf.trim()) chunks.push(buf.trim());
  return chunks;
};

export const ReadAloudButton: React.FC<ReadAloudButtonProps> = ({
  getText,
  label = 'Listen',
  size = 'sm',
  title,
  className = ''
}) => {
  const [lang] = useVoiceLang();
  const [speaking, setSpeaking] = useState(false);
  const activeRef = useRef(false);

  useEffect(() => {
    return () => {
      if (activeRef.current && typeof window !== 'undefined' && 'speechSynthesis' in window) {
        window.speechSynthesis.cancel();
        activeRef.current = false;
      }
    };
  }, []);

  const stopSpeaking = () => {
    if (typeof window !== 'undefined' && 'speechSynthesis' in window) {
      window.speechSynthesis.cancel();
    }
    activeRef.current = false;
    setSpeaking(false);
  };

  const toggleSpeak = () => {
    if (typeof window === 'undefined' || !('speechSynthesis' in window)) {
      alert('Text-to-speech is not supported in this browser.');
      return;
    }
    if (speaking) {
      stopSpeaking();
      return;
    }
    const text = getText().trim();
    if (!text) return;

    window.speechSynthesis.cancel();
    const chunks = chunkTextForSpeech(text);
    if (chunks.length === 0) return;

    activeRef.current = true;
    setSpeaking(true);

    const voices = window.speechSynthesis.getVoices();
    const langPrefix = lang.slice(0, 2).toLowerCase();
    const preferredVoice =
      voices.find(v => v.lang.toLowerCase().startsWith(langPrefix) && v.localService) ||
      voices.find(v => v.lang.toLowerCase().startsWith(langPrefix)) ||
      null;

    let idx = 0;
    const speakNext = () => {
      if (!activeRef.current || idx >= chunks.length) {
        activeRef.current = false;
        setSpeaking(false);
        return;
      }
      const utter = new SpeechSynthesisUtterance(chunks[idx]);
      utter.lang = lang;
      if (preferredVoice) utter.voice = preferredVoice;
      utter.rate = 1.02;
      utter.onend = () => {
        idx += 1;
        speakNext();
      };
      utter.onerror = () => {
        activeRef.current = false;
        setSpeaking(false);
      };
      window.speechSynthesis.speak(utter);
    };

    speakNext();
  };

  const padCls = size === 'xs' ? 'px-2 py-1 text-[10px]' : 'px-3 py-1.5 text-xs';
  const iconCls = size === 'xs' ? 'w-3 h-3' : 'w-3.5 h-3.5';

  return (
    <button
      type="button"
      onClick={toggleSpeak}
      title={
        title ||
        (speaking
          ? 'Stop reading aloud'
          : `Read this plan aloud (${lang === 'en-US' ? 'English' : 'Français'})`)
      }
      className={`inline-flex items-center space-x-1.5 rounded-xl border font-bold transition-all shrink-0 ${padCls} ${
        speaking
          ? 'bg-cyan-500/20 text-cyan-300 border-cyan-500/45 shadow-sm shadow-cyan-500/15'
          : 'bg-slate-950 hover:bg-slate-800 text-slate-300 hover:text-cyan-300 border-slate-800 hover:border-cyan-500/35'
      } ${className}`}
    >
      {speaking ? <Square className={`${iconCls} fill-current`} /> : <Volume2 className={iconCls} />}
      <span>{speaking ? 'Stop' : label}</span>
    </button>
  );
};
