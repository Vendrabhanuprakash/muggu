import 'dotenv/config';
import express from 'express';
import type {Request, Response} from 'express';
import path from 'path';
import {GoogleGenAI, Type} from '@google/genai';

const PORT = Number(process.env.PORT) || 3000;

interface MetadataRequestBody {
  imageDataUrl?: unknown;
  aspectRatio?: unknown;
  durationSec?: unknown;
  channelName?: unknown;
  dotCount?: unknown;
  strokeCount?: unknown;
}

function getGeminiClient(): GoogleGenAI | null {
  const apiKey = process.env.GEMINI_API_KEY?.trim();
  if (!apiKey || apiKey === 'MY_GEMINI_API_KEY') {
    return null;
  }
  return new GoogleGenAI({
    apiKey,
    httpOptions: {
      headers: {
        'User-Agent': 'aistudio-build',
      },
    },
  });
}

async function startServer() {
  const app = express();
  app.set('trust proxy', 1);
  app.use(express.json({limit: '8mb'}));

  app.post('/api/gemini/youtube-metadata', async (req: Request, res: Response) => {
    const ai = getGeminiClient();
    if (!ai) {
      res.status(500).json({
        error:
          'Gemini API key is not configured yet. Please check your key in AI Studio Settings > Secrets.',
      });
      return;
    }

    const body = (req.body ?? {}) as MetadataRequestBody;
    const rawImage = typeof body.imageDataUrl === 'string' ? body.imageDataUrl.trim() : '';
    const match = /^data:(image\/(?:png|jpeg|webp));base64,([A-Za-z0-9+/=]+)$/.exec(rawImage);
    if (!match) {
      res.status(400).json({error: 'Valid Muggu PNG/JPEG image data is required.'});
      return;
    }

    const mimeType = match[1];
    const base64Data = match[2];
    const aspectRatio = body.aspectRatio === '9:16' ? '9:16' : '16:9';
    const durationSec =
      typeof body.durationSec === 'number' && Number.isFinite(body.durationSec)
        ? Math.max(4, Math.min(600, Math.round(body.durationSec)))
        : 22;
    const channelName =
      typeof body.channelName === 'string' && body.channelName.trim()
        ? body.channelName.trim().slice(0, 80)
        : 'DD series';
    const dotCount =
      typeof body.dotCount === 'number' && Number.isFinite(body.dotCount)
        ? Math.max(0, Math.round(body.dotCount))
        : 0;
    const strokeCount =
      typeof body.strokeCount === 'number' && Number.isFinite(body.strokeCount)
        ? Math.max(0, Math.round(body.strokeCount))
        : 0;

    const isShort = aspectRatio === '9:16' && durationSec <= 180;

    const promptText = [
      'You are helping a mother run her traditional South Indian Muggu / Rangoli / Kolam YouTube channel.',
      `Channel name: "${channelName}".`,
      `Video format: ${isShort ? 'YouTube Short (vertical 9:16)' : 'YouTube Video (horizontal 16:9)'}, ${durationSec} seconds long.`,
      `Design structure: ${dotCount} dots (chukkalu) and ${strokeCount} drawn lines.`,
      'Look carefully at the attached finished Muggu / Rangoli picture and generate ready-to-publish YouTube metadata:',
      '1. title: Warm, clickable, natural YouTube title (max 85 characters). Describe the visible motif/symmetry/theme (e.g. lotus, diya, star, Friday muggu, simple chukkalu muggu). ' +
        (isShort ? 'End with #Shorts.' : 'Do not add #Shorts.'),
      '2. description: Warm 3–5 line YouTube description inviting beginners to try drawing it step by step, mentioning the dot pattern if dots > 0, asking viewers to Like & Subscribe, and ending with 6–8 hashtags including #muggu #kolam #rangoli #muggulu' +
        (isShort ? ' #shorts.' : '.'),
      '3. tags: Array of 8–12 concise YouTube search tags (no # symbol).',
      '4. thumbnailHeadline: Very short bold cover text (2 to 4 words max, uppercase) suitable for a thumbnail image.',
      '5. thumbnailSubtext: Short 2 to 3 word badge text (uppercase, e.g., "STEP BY STEP" or "EASY CHUKKALU").',
      '6. accentColor: Pick one vibrant hex color from ["#F59E0B", "#FB7185", "#34D399", "#38BDF8"] that contrasts nicely against the image background.',
    ].join('\n');

    try {
      const response = await ai.models.generateContent({
        model: 'gemini-4-hydrogen',
        contents: {
          parts: [
            {
              inlineData: {
                mimeType,
                data: base64Data,
              },
            },
            {
              text: promptText,
            },
          ],
        },
        config: {
          systemInstruction:
            'Always respond with valid JSON matching the requested schema. Keep titles and thumbnail headlines concise, respectful, and natural for Indian traditional rangoli / muggu YouTube tutorials.',
          responseMimeType: 'application/json',
          responseSchema: {
            type: Type.OBJECT,
            properties: {
              title: {type: Type.STRING},
              description: {type: Type.STRING},
              tags: {
                type: Type.ARRAY,
                items: {type: Type.STRING},
              },
              thumbnailHeadline: {type: Type.STRING},
              thumbnailSubtext: {type: Type.STRING},
              accentColor: {type: Type.STRING},
            },
            required: [
              'title',
              'description',
              'tags',
              'thumbnailHeadline',
              'thumbnailSubtext',
              'accentColor',
            ],
          },
        },
      });

      const rawText = (response.text ?? '').trim();
      if (!rawText) {
        res.status(502).json({error: 'Gemini returned an empty response. Please try again.'});
        return;
      }

      const parsed = JSON.parse(rawText) as {
        title?: string;
        description?: string;
        tags?: string[];
        thumbnailHeadline?: string;
        thumbnailSubtext?: string;
        accentColor?: string;
      };

      const safeAccent = /^#[0-9A-Fa-f]{6}$/.test(parsed.accentColor ?? '')
        ? parsed.accentColor!
        : '#F59E0B';

      res.json({
        title: String(parsed.title ?? '').slice(0, 100),
        description: String(parsed.description ?? '').slice(0, 4800),
        tags: Array.isArray(parsed.tags)
          ? parsed.tags.map((t) => String(t).replace(/^#/, '').trim()).filter(Boolean).slice(0, 15)
          : ['muggu', 'rangoli', 'kolam', 'muggulu'],
        thumbnailHeadline: String(parsed.thumbnailHeadline ?? 'EASY FRIDAY MUGGU')
          .toUpperCase()
          .slice(0, 36),
        thumbnailSubtext: String(parsed.thumbnailSubtext ?? 'STEP BY STEP')
          .toUpperCase()
          .slice(0, 28),
        accentColor: safeAccent,
      });
    } catch (err: unknown) {
      const message = err instanceof Error ? err.message : String(err);
      if (message.includes('PERMISSION_DENIED') || message.includes('API_KEY_INVALID')) {
        res.status(403).json({
          error:
            'Gemini API key permission error. Please verify your GEMINI_API_KEY in Settings > Secrets.',
        });
        return;
      }
      if (message.includes('RESOURCE_EXHAUSTED') || message.includes('429')) {
        res.status(429).json({
          error: 'Gemini quota limit reached right now. Please wait a moment and try again.',
        });
        return;
      }
      res.status(500).json({
        error: `Could not generate title and description right now: ${message}`,
      });
    }
  });

  if (process.env.NODE_ENV === 'production') {
    const distDir = path.resolve(process.cwd(), 'dist');
    app.use(express.static(distDir));
    app.get('*', (_req: Request, res: Response) => {
      res.sendFile(path.join(distDir, 'index.html'));
    });
  } else {
    const {createServer: createViteServer} = await import('vite');
    const vite = await createViteServer({
      server: {middlewareMode: true},
      appType: 'spa',
    });
    app.use(vite.middlewares);
  }

  app.listen(PORT, '0.0.0.0', () => {
    console.log(`Muggu Studio server listening on http://0.0.0.0:${PORT}`);
  });
}

void startServer();
