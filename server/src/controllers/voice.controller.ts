import { Response } from "express";
import { AuthenticatedRequest } from "../middleware/authenticate";
import { ElevenLabsClient } from '@elevenlabs/elevenlabs-js';
import fs from "fs";

function splitTtsChunks(text: string, maxLength = 200): string[] {
  const normalized = text.trim().replace(/\s+/g, ' ');
  if (!normalized) return [];
  if (normalized.length <= maxLength) return [normalized];

  const chunks: string[] = [];
  let remaining = normalized;

  while (remaining.length > maxLength) {
    const window = remaining.slice(0, maxLength + 1);
    let splitIdx = Math.max(
      window.lastIndexOf('. '),
      window.lastIndexOf('! '),
      window.lastIndexOf('? '),
      window.lastIndexOf(', '),
      window.lastIndexOf(' ')
    );
    if (splitIdx <= 0) splitIdx = maxLength;
    chunks.push(remaining.slice(0, splitIdx).trim());
    remaining = remaining.slice(splitIdx).trim();
  }
  if (remaining) chunks.push(remaining);
  return chunks;
}

async function fetchGoogleTtsAudioBuffer(text: string, lang = 'en'): Promise<Buffer> {
  const chunks = splitTtsChunks(text, 200);
  if (chunks.length === 0) {
    throw new Error('TTS input text is empty');
  }

  const buffers: Buffer[] = [];
  for (const chunk of chunks) {
    const payload = JSON.stringify([
      [['jQ1olc', JSON.stringify([chunk, lang, null, 'null']), null, 'generic']],
    ]);

    const response = await fetch('https://translate.google.com/_/TranslateWebserverUi/data/batchexecute', {
      method: 'POST',
      headers: {
        'Content-Type': 'application/x-www-form-urlencoded;charset=UTF-8',
      },
      body: `f.req=${encodeURIComponent(payload)}`,
      signal: AbortSignal.timeout(10000),
    });

    if (!response.ok) {
      throw new Error(`Google TTS request failed with status ${response.status}`);
    }

    const raw = await response.text();
    let encodedAudio: string | null = null;

    for (const line of raw.split('\n')) {
      const trimmed = line.trim();
      if (!trimmed.startsWith('[[')) continue;
      try {
        const parsedLine = JSON.parse(trimmed);
        const wrbEntry = Array.isArray(parsedLine)
          ? parsedLine.find((item: any) => Array.isArray(item) && item[0] === 'wrb.fr' && typeof item[2] === 'string')
          : null;
        if (wrbEntry) {
          const inner = JSON.parse(wrbEntry[2]);
          if (Array.isArray(inner) && typeof inner[0] === 'string') {
            encodedAudio = inner[0];
            break;
          }
        }
      } catch {
        // Ignore non-payload lines in batchexecute stream
      }
    }

    if (!encodedAudio) {
      throw new Error('Failed to parse Google TTS audio payload');
    }

    buffers.push(Buffer.from(encodedAudio, 'base64'));
  }

  return Buffer.concat(buffers);
}

export class VoiceController {
  static async synthesize(req: AuthenticatedRequest, res: Response) {
    const text = req.body.text || req.query.text;
    const voice_id = req.body.voice_id || req.query.voiceId || 'pNInz6obpgDQGcFmaJgB';
    const responseFormat = String(req.body.format || req.query.format || '').toLowerCase();

    if (!text || typeof text !== 'string') {
      return res.status(400).json({ error: "Text is required" });
    }
    const trimmedText = text.trim();
    if (!trimmedText || trimmedText.length > 2500) {
      return res.status(400).json({ error: "Text must be between 1 and 2500 characters" });
    }
    const sanitizedVoiceId = String(voice_id).trim();
    if (!/^[a-zA-Z0-9_-]{8,64}$/.test(sanitizedVoiceId)) {
      return res.status(400).json({ error: "Invalid voice identifier" });
    }

    try {
      const elevenlabs = new ElevenLabsClient({
        apiKey: process.env.ELEVENLABS_API_KEY || "", 
      });

      const audioStream = await elevenlabs.textToSpeech.stream(
        sanitizedVoiceId,
        {
          text: trimmedText,
          modelId: 'eleven_turbo_v2_5',
          outputFormat: 'mp3_44100_128',
        }
      );

      // Buffer stream chunks so Android WebView receives exact Content-Length & finite audio.duration
      const chunks: Buffer[] = [];
      for await (const chunk of audioStream) {
        chunks.push(Buffer.isBuffer(chunk) ? chunk : Buffer.from(chunk));
      }
      const finalAudio = Buffer.concat(chunks);
      if (finalAudio.length === 0) {
        throw new Error("ElevenLabs returned empty audio buffer");
      }

      if (responseFormat === 'json') {
        res.set({
          'Cache-Control': 'no-store',
          'X-TTS-Provider': 'elevenlabs',
          'Access-Control-Expose-Headers': 'X-TTS-Provider',
        });
        return res.status(200).json({
          audioBase64: finalAudio.toString('base64'),
          mimeType: 'audio/mpeg',
          provider: 'elevenlabs',
        });
      }

      res.set({
        'Content-Type': 'audio/mpeg',
        'Content-Length': finalAudio.length.toString(),
        'Accept-Ranges': 'bytes',
        'Cache-Control': 'no-store',
        'X-TTS-Provider': 'elevenlabs',
        'Access-Control-Expose-Headers': 'X-TTS-Provider',
      });
      res.status(200).send(finalAudio);
    } catch (error: any) {
      const isQuota = error?.statusCode === 401 ||
                      error?.body?.detail?.code === 'quota_exceeded' ||
                      String(error?.message || '').toLowerCase().includes('quota');
      if (isQuota) {
        console.warn(`[VoiceController] ElevenLabs quota exhausted (${error?.body?.detail?.message || 'credits depleted'}). Gracefully falling back to Google TTS.`);
      } else {
        console.warn(`[VoiceController] ElevenLabs TTS error (${error?.message || 'unknown'}). Falling back to Google TTS.`);
      }
      try {
        const finalBuffer = await fetchGoogleTtsAudioBuffer(text, 'en');

        if (responseFormat === 'json') {
          res.set({
            'Cache-Control': 'no-store',
            'X-TTS-Provider': 'google-tts',
            'Access-Control-Expose-Headers': 'X-TTS-Provider',
          });
          return res.status(200).json({
            audioBase64: finalBuffer.toString('base64'),
            mimeType: 'audio/mpeg',
            provider: 'google-tts',
          });
        }
        
        res.set({
          'Content-Type': 'audio/mpeg',
          'Content-Length': finalBuffer.length.toString(),
          'Accept-Ranges': 'bytes',
          'Cache-Control': 'no-store',
          'X-TTS-Provider': 'google-tts',
          'Access-Control-Expose-Headers': 'X-TTS-Provider',
        });
        
        res.status(200).send(finalBuffer);
      } catch (fallbackError) {
        console.error("Google TTS fallback generation failed:", fallbackError);
        if (!res.headersSent) {
          res.status(500).json({ error: "TTS synthesis failed entirely" });
        } else {
          res.end();
        }
      }
    }
  }

  static async transcribe(req: AuthenticatedRequest, res: Response) {
    if (!req.file) {
      return res.status(400).json({ error: "Audio file is required" });
    }

    try {
      const elevenlabs = new ElevenLabsClient({
        apiKey: process.env.ELEVENLABS_API_KEY || "", 
      });

      const response = await elevenlabs.speechToText.convert({
        file: fs.createReadStream(req.file.path),
        modelId: "scribe_v2"
      });

      res.json({ text: response.text });
    } catch (error) {
      console.error("ElevenLabs STT Error:", error);
      res.status(500).json({ error: "STT transcription failed" });
    } finally {
      if (req.file?.path) {
        fs.unlink(req.file.path, (err) => {
          if (err && err.code !== "ENOENT") console.error("Error deleting temp file:", err);
        });
      }
    }
  }
}








