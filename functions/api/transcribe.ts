interface Env {
  AI: {
    run: (
      model: string,
      input: Record<string, unknown>
    ) => Promise<{ text?: string; vtt?: string }>;
  };
}

interface PagesContext {
  request: Request;
  env: Env;
}

const MAX_AUDIO_BYTES = 12 * 1024 * 1024; // 12 MB safety cap

function uint8ToBase64(bytes: Uint8Array): string {
  const CHUNK = 0x8000;
  let binary = '';
  for (let i = 0; i < bytes.length; i += CHUNK) {
    const slice = bytes.subarray(i, Math.min(i + CHUNK, bytes.length));
    binary += String.fromCharCode(...slice);
  }
  return btoa(binary);
}

const corsHeaders = {
  'Access-Control-Allow-Origin': '*',
  'Access-Control-Allow-Methods': 'POST, OPTIONS',
  'Access-Control-Allow-Headers': 'Content-Type'
};

export const onRequestOptions = async (): Promise<Response> => {
  return new Response(null, { status: 204, headers: corsHeaders });
};

export const onRequestPost = async (context: PagesContext): Promise<Response> => {
  try {
    if (!context.env?.AI) {
      return Response.json(
        { error: 'Workers AI binding is not configured on this deployment.' },
        { status: 500, headers: corsHeaders }
      );
    }

    const url = new URL(context.request.url);
    const rawLang = (url.searchParams.get('lang') || '').trim().toLowerCase();
    const lang = rawLang ? rawLang.slice(0, 2) : undefined;

    const arrayBuffer = await context.request.arrayBuffer();
    if (!arrayBuffer || arrayBuffer.byteLength < 256) {
      return Response.json(
        { error: 'Recording was empty or too short.' },
        { status: 400, headers: corsHeaders }
      );
    }
    if (arrayBuffer.byteLength > MAX_AUDIO_BYTES) {
      return Response.json(
        { error: 'Recording is too long (max ~2 minutes).' },
        { status: 413, headers: corsHeaders }
      );
    }

    const bytes = new Uint8Array(arrayBuffer);
    let text = '';

    // Primary: Whisper Large v3 Turbo (fast, accurate, multilingual EN/FR, expects base64 audio)
    try {
      const base64Audio = uint8ToBase64(bytes);
      const res = await context.env.AI.run('@cf/openai/whisper-large-v3-turbo', {
        audio: base64Audio,
        task: 'transcribe',
        ...(lang ? { language: lang } : {})
      });
      text = (res?.text || '').trim();
    } catch {
      // Fallback: Classic Whisper (expects byte array)
      const fallbackRes = await context.env.AI.run('@cf/openai/whisper', {
        audio: Array.from(bytes)
      });
      text = (fallbackRes?.text || '').trim();
    }

    return Response.json({ text }, { status: 200, headers: corsHeaders });
  } catch (err) {
    const msg = err instanceof Error ? err.message : 'Transcription failed';
    return Response.json(
      { error: msg },
      { status: 500, headers: corsHeaders }
    );
  }
};
