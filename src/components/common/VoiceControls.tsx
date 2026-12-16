import React, { useEffect, useRef, useState } from 'react';
import { Mic, Volume2, Square, Loader2 } from 'lucide-react';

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

interface DictateButtonProps {
  onTranscript: (text: string) => void;
  continuous?: boolean;
  size?: 'xs' | 'sm';
  label?: string;
  title?: string;
  className?: string;
}

const pickAudioMimeType = (): string => {
  if (typeof MediaRecorder === 'undefined') return '';
  const candidates = [
    'audio/webm;codecs=opus',
    'audio/webm',
    'audio/mp4',
    'audio/ogg;codecs=opus'
  ];
  return candidates.find(m => MediaRecorder.isTypeSupported(m)) || '';
};

const formatElapsed = (sec: number): string => {
  const m = Math.floor(sec / 60);
  const s = sec % 60;
  return `${m}:${String(s).padStart(2, '0')}`;
};

export const DictateButton: React.FC<DictateButtonProps> = ({
  onTranscript,
  size = 'sm',
  label,
  title,
  className = ''
}) => {
  const [lang] = useVoiceLang();
  const [status, setStatus] = useState<'idle' | 'recording' | 'transcribing'>('idle');
  const [elapsedSec, setElapsedSec] = useState(0);
  const [errorMsg, setErrorMsg] = useState<string | null>(null);

  const recorderRef = useRef<MediaRecorder | null>(null);
  const streamRef = useRef<MediaStream | null>(null);
  const chunksRef = useRef<BlobPart[]>([]);
  const timerRef = useRef<number | null>(null);
  const callbackRef = useRef(onTranscript);
  const langRef = useRef(lang);
  callbackRef.current = onTranscript;
  langRef.current = lang;

  const showTempError = (msg: string) => {
    setErrorMsg(msg);
    window.setTimeout(() => setErrorMsg(null), 4200);
  };

  const cleanupMedia = () => {
    if (timerRef.current !== null) {
      window.clearInterval(timerRef.current);
      timerRef.current = null;
    }
    if (streamRef.current) {
      streamRef.current.getTracks().forEach(t => t.stop());
      streamRef.current = null;
    }
    recorderRef.current = null;
  };

  useEffect(() => {
    return () => {
      try {
        if (recorderRef.current && recorderRef.current.state !== 'inactive') {
          recorderRef.current.stop();
        }
      } catch {
        // ignore
      }
      cleanupMedia();
    };
  }, []);

  const stopRecording = () => {
    if (recorderRef.current && recorderRef.current.state !== 'inactive') {
      recorderRef.current.stop();
    } else {
      cleanupMedia();
      setStatus('idle');
    }
  };

  const startRecording = async () => {
    if (typeof navigator === 'undefined' || !navigator.mediaDevices?.getUserMedia) {
      showTempError('Microphone recording is not supported in this browser.');
      return;
    }
    if (typeof MediaRecorder === 'undefined') {
      showTempError('Audio recording is not supported in this browser.');
      return;
    }

    try {
      const stream = await navigator.mediaDevices.getUserMedia({ audio: true });
      streamRef.current = stream;
      chunksRef.current = [];

      const mimeType = pickAudioMimeType();
      const recorder = mimeType
        ? new MediaRecorder(stream, { mimeType })
        : new MediaRecorder(stream);

      recorder.ondataavailable = (ev: BlobEvent) => {
        if (ev.data && ev.data.size > 0) {
          chunksRef.current.push(ev.data);
        }
      };

      recorder.onstop = async () => {
        const blobType = recorder.mimeType || mimeType || 'audio/webm';
        const audioBlob = new Blob(chunksRef.current, { type: blobType });
        chunksRef.current = [];
        cleanupMedia();

        if (audioBlob.size < 400) {
          setStatus('idle');
          showTempError('Too short — tap Dictate, speak, then tap Stop.');
          return;
        }

        setStatus('transcribing');
        try {
          const langCode = langRef.current.slice(0, 2);
          const resp = await fetch(`/api/transcribe?lang=${encodeURIComponent(langCode)}`, {
            method: 'POST',
            headers: { 'Content-Type': blobType },
            body: audioBlob
          });
          const data = (await resp.json().catch(() => ({}))) as { text?: string; error?: string };
          if (!resp.ok) {
            throw new Error(data.error || `Transcription failed (${resp.status})`);
          }
          const text = (data.text || '').trim();
          if (text) {
            callbackRef.current(text);
          } else {
            showTempError('No speech heard — try speaking closer to the mic.');
          }
        } catch (err) {
          const msg = err instanceof Error ? err.message : 'Transcription failed';
          showTempError(msg);
        } finally {
          setStatus('idle');
          setElapsedSec(0);
        }
      };

      recorderRef.current = recorder;
      setElapsedSec(0);
      setErrorMsg(null);
      setStatus('recording');
      recorder.start(250);

      timerRef.current = window.setInterval(() => {
        setElapsedSec(prev => {
          const next = prev + 1;
          if (next >= 120) {
            stopRecording();
          }
          return next;
        });
      }, 1000);
    } catch (err) {
      cleanupMedia();
      setStatus('idle');
      const name = err instanceof Error ? err.name : '';
      if (name === 'NotAllowedError' || name === 'PermissionDeniedError') {
        showTempError('Microphone blocked — allow mic access in your browser bar.');
      } else if (name === 'NotFoundError') {
        showTempError('No microphone detected on this device.');
      } else {
        showTempError('Could not start microphone.');
      }
    }
  };

  const handleClick = () => {
    if (status === 'transcribing') return;
    if (status === 'recording') {
      stopRecording();
    } else {
      void startRecording();
    }
  };

  const padCls = size === 'xs' ? 'px-1.5 py-1 text-[10px]' : 'px-2.5 py-1.5 text-xs';
  const iconCls = size === 'xs' ? 'w-3 h-3' : 'w-3.5 h-3.5';

  return (
    <span className="relative inline-flex items-center">
      <button
        type="button"
        onClick={handleClick}
        disabled={status === 'transcribing'}
        title={
          errorMsg ||
          title ||
          (status === 'recording'
            ? `Recording (${lang === 'en-US' ? 'EN' : 'FR'}) — click to stop & transcribe`
            : status === 'transcribing'
            ? 'Transcribing audio with Whisper...'
            : `Dictate with Whisper voice (${lang === 'en-US' ? 'EN' : 'FR'})`)
        }
        className={`inline-flex items-center space-x-1 rounded-xl border font-bold transition-all shrink-0 ${padCls} ${
          status === 'recording'
            ? 'bg-rose-500/20 text-rose-300 border-rose-500/55 shadow-sm shadow-rose-500/20'
            : status === 'transcribing'
            ? 'bg-cyan-500/15 text-cyan-300 border-cyan-500/40 cursor-wait'
            : 'bg-slate-950 hover:bg-slate-800 text-slate-400 hover:text-amber-300 border-slate-800 hover:border-amber-500/35'
        } ${className}`}
      >
        {status === 'recording' ? (
          <>
            <span className="w-2 h-2 rounded-full bg-rose-400 animate-pulse shrink-0" />
            <span className="font-mono">Stop {formatElapsed(elapsedSec)}</span>
          </>
        ) : status === 'transcribing' ? (
          <>
            <Loader2 className={`${iconCls} animate-spin`} />
            <span>Transcribing...</span>
          </>
        ) : (
          <>
            <Mic className={iconCls} />
            {label && <span>{label}</span>}
          </>
        )}
      </button>
      {errorMsg && (
        <span className="absolute bottom-full right-0 mb-1.5 max-w-[260px] whitespace-normal px-2.5 py-1.5 rounded-lg bg-rose-950 border border-rose-500/45 text-[10px] font-bold text-rose-200 shadow-xl z-40">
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
