import 'dotenv/config';
import express from 'express';
import fs from 'fs';
import path from 'path';
import { fileURLToPath } from 'url';
import { GoogleGenAI } from '@google/genai';

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);

const PORT = Number(process.env.PORT) || 3000;

function getAiClient(apiVersion?: string) {
  const apiKey = process.env.GEMINI_API_KEY;
  if (!apiKey) {
    throw Object.assign(new Error('GEMINI_API_KEY is not configured in Settings > Secrets.'), {
      statusCode: 503,
    });
  }
  return new GoogleGenAI({
    apiKey,
    ...(apiVersion ? { apiVersion } : {}),
    httpOptions: { headers: { 'User-Agent': 'aistudio-build' } },
  });
}

function extractFullOutputText(interaction: {
  output_text?: string;
  steps?: Array<{ type?: string; content?: Array<{ type?: string; text?: string }> }>;
}): string {
  if (interaction.steps && interaction.steps.length > 0) {
    let combined = '';
    for (const step of interaction.steps) {
      if (step.type === 'model_output') {
        for (const block of step.content ?? []) {
          if (block.type === 'text' && block.text) {
            combined += block.text;
          }
        }
      }
    }
    if (combined) return combined;
  }
  return interaction.output_text ?? '';
}

function extractThoughtSummary(interaction: {
  steps?: Array<{ type?: string; summary?: Array<{ type?: string; text?: string }> }>;
}): string {
  const parts: string[] = [];
  for (const step of interaction.steps ?? []) {
    if (step.type === 'thought' && Array.isArray(step.summary)) {
      const txt = step.summary
        .filter((c) => c.type === 'text' && c.text)
        .map((c) => c.text)
        .join(' ');
      if (txt) parts.push(txt);
    }
  }
  return parts.join('\n\n');
}

function formatApiError(err: unknown): { status: number; message: string } {
  const anyErr = err as { status?: number; statusCode?: number; message?: string };
  const rawStatus = anyErr?.statusCode ?? anyErr?.status ?? 500;
  const rawMsg = anyErr?.message ?? 'Unexpected upstream API error.';
  if (rawStatus === 403 || rawMsg.includes('PERMISSION_DENIED') || rawMsg.includes('API_KEY_INVALID')) {
    return {
      status: 403,
      message: 'API key missing permission or invalid. Check your key in Settings > Secrets.',
    };
  }
  if (rawStatus === 429 || rawMsg.includes('RESOURCE_EXHAUSTED')) {
    return {
      status: 429,
      message:
        'Quota exhausted or paid API key required for this model. Select a billing-enabled key in Settings > Secrets.',
    };
  }
  return { status: rawStatus >= 400 && rawStatus < 600 ? rawStatus : 500, message: rawMsg };
}

function cosineSim(a: number[], b: number[]): number {
  const len = Math.min(a.length, b.length);
  if (len === 0) return 0;
  let dot = 0;
  let magA = 0;
  let magB = 0;
  for (let i = 0; i < len; i++) {
    dot += a[i] * b[i];
    magA += a[i] * a[i];
    magB += b[i] * b[i];
  }
  if (magA === 0 || magB === 0) return 0;
  return dot / (Math.sqrt(magA) * Math.sqrt(magB));
}

async function startServer() {
  const app = express();
  app.use(express.json({ limit: '2mb' }));

  // 1. Low-latency tactical advisor & diplomatic envoy (gemini-3.5-flash-lite)
  app.post('/api/ai/tactical', async (req, res) => {
    try {
      const { prompt, context } = req.body ?? {};
      if (!prompt || typeof prompt !== 'string') {
        res.status(400).json({ error: 'Prompt is required.' });
        return;
      }
      const ai = getAiClient('v1beta');
      const interaction = await ai.interactions.create({
        model: 'gemini-3.5-flash-lite',
        system_instruction:
          'You are a concise modern warfare operations officer in a real-time World War 3 strategy game. Reply in 2 to 4 crisp bullet points or short sentences with concrete tactical advice based strictly on the theater context provided. Avoid roleplay bloat.',
        input: `Theater Context:\n${JSON.stringify(context ?? {})}\n\nCommand Query:\n${prompt}`,
        generation_config: { thinking_level: 'minimal' },
        store: false,
      });
      res.json({
        model: 'gemini-3.5-flash-lite',
        text: extractFullOutputText(interaction),
      });
    } catch (err) {
      const formatted = formatApiError(err);
      res.status(formatted.status).json({ error: formatted.message });
    }
  });

  // 2. Deep strategic war room analysis (gemini-4-carbon, thinking_level: "high", no max_output_tokens)
  app.post('/api/ai/strategy', async (req, res) => {
    try {
      const { prompt, context } = req.body ?? {};
      if (!prompt || typeof prompt !== 'string') {
        res.status(400).json({ error: 'Prompt is required.' });
        return;
      }
      const ai = getAiClient('v1beta');
      const interaction = await ai.interactions.create({
        model: 'gemini-4-carbon',
        system_instruction:
          'You are the Chief of Joint Operations for a modern global grand strategy campaign. Provide a structured multi-front strategic assessment covering: Priority Front, Force Allocation, Naval/Air Leverage, Research Path, and Diplomatic Posture.',
        input: `Campaign Snapshot:\n${JSON.stringify(context ?? {})}\n\nStrategic Request:\n${prompt}`,
        generation_config: { thinking_level: 'high' },
        store: false,
      });
      res.json({
        model: 'gemini-4-carbon',
        text: extractFullOutputText(interaction),
        thoughtSummary: extractThoughtSummary(interaction),
      });
    } catch (err) {
      const formatted = formatApiError(err);
      res.status(formatted.status).json({ error: formatted.message });
    }
  });

  // 3. Semantic search & match via gemini-embedding-2
  app.post('/api/ai/embed-search', async (req, res) => {
    try {
      const { query, documents } = req.body ?? {};
      if (!query || typeof query !== 'string' || !Array.isArray(documents) || documents.length === 0) {
        res.status(400).json({ error: 'Query and non-empty documents array are required.' });
        return;
      }
      const ai = getAiClient('v1beta');
      const texts = [
        query,
        ...documents.slice(0, 60).map((d: { text?: string; title?: string }) => `${d.title ?? ''}: ${d.text ?? ''}`),
      ];
      const result = await ai.models.embedContent({
        model: 'gemini-embedding-2',
        contents: texts,
      });
      const embeddings = result.embeddings ?? [];
      if (embeddings.length < 2 || !embeddings[0]?.values) {
        res.status(502).json({ error: 'Embedding service returned no vectors.' });
        return;
      }
      const queryVec = embeddings[0].values;
      const scored = documents.slice(0, 60).map((doc: { id: string }, idx: number) => {
        const vec = embeddings[idx + 1]?.values ?? [];
        return {
          id: doc.id,
          score: Number(cosineSim(queryVec, vec).toFixed(4)),
        };
      });
      scored.sort((a: { score: number }, b: { score: number }) => b.score - a.score);
      res.json({ model: 'gemini-embedding-2', results: scored.slice(0, 8) });
    } catch (err) {
      const formatted = formatApiError(err);
      res.status(formatted.status).json({ error: formatted.message });
    }
  });

  // 4. Deep Research agent (deep-research-preview-04-2026)
  app.post('/api/ai/research/start', async (req, res) => {
    try {
      const { topic } = req.body ?? {};
      if (!topic || typeof topic !== 'string') {
        res.status(400).json({ error: 'Research topic is required.' });
        return;
      }
      const ai = getAiClient('v1beta');
      const interaction = await ai.interactions.create({
        agent: 'deep-research-preview-04-2026',
        input: `Compile a concise, cited geopolitical & modern military intelligence briefing on: ${topic}. Focus on strategic geography, naval chokepoints, air defense, and force projection.`,
        agent_config: {
          type: 'deep-research',
          thinking_summaries: 'auto',
        },
        background: true,
      });
      res.json({ interactionId: interaction.id, status: interaction.status });
    } catch (err) {
      const formatted = formatApiError(err);
      res.status(formatted.status).json({ error: formatted.message });
    }
  });

  app.get('/api/ai/research/:id', async (req, res) => {
    try {
      const id = req.params.id;
      if (!id) {
        res.status(400).json({ error: 'Missing interaction ID.' });
        return;
      }
      const ai = getAiClient('v1beta');
      const interaction = await ai.interactions.get(id);
      const citations: Array<{ url: string; title?: string }> = [];
      for (const step of interaction.steps ?? []) {
        if (step.type === 'model_output') {
          for (const block of step.content ?? []) {
            if (block.type === 'text') {
              const anns = (block as { annotations?: Array<{ type?: string; url?: string; title?: string }> }).annotations ?? [];
              for (const ann of anns) {
                if (ann.type === 'url_citation' && ann.url) {
                  citations.push({ url: ann.url, title: ann.title });
                }
              }
            }
          }
        }
      }
      res.json({
        interactionId: interaction.id,
        status: interaction.status,
        text: extractFullOutputText(interaction),
        thoughtSummary: extractThoughtSummary(interaction),
        citations,
        error: Array.isArray(interaction.errors) && interaction.errors.length > 0
          ? String(interaction.errors[0])
          : undefined,
      });
    } catch (err) {
      const formatted = formatApiError(err);
      res.status(formatted.status).json({ error: formatted.message });
    }
  });

  // 5. Genie 4 live interactive battlefield world (models/genie-4, ephemeral auth token)
  app.post('/api/ai/genie-session', async (_req, res) => {
    try {
      const ai = getAiClient('v1beta');
      const interaction = await ai.interactions.create({
        model: 'models/genie-4',
        api_version: 'v1beta',
      });
      const tokenResp = await ai.interactions.authTokens.create(interaction.id, {
        api_version: 'v1beta',
      });
      res.json({
        interactionId: interaction.id,
        authToken: tokenResp.auth_token,
      });
    } catch (err) {
      const formatted = formatApiError(err);
      res.status(formatted.status).json({ error: formatted.message });
    }
  });

  // Static / Vite middleware
  const distDir = path.resolve(__dirname, 'dist');
  const isProd = process.env.NODE_ENV === 'production' && fs.existsSync(distDir);

  if (isProd) {
    app.use(express.static(distDir));
    app.get('*', (_req, res) => {
      res.sendFile(path.join(distDir, 'index.html'));
    });
  } else {
    const { createServer: createViteServer } = await import('vite');
    const vite = await createViteServer({
      server: { middlewareMode: true },
      appType: 'spa',
    });
    app.use(vite.middlewares);
  }

  app.listen(PORT, '0.0.0.0', () => {
    console.log(`Iron Meridian server running on http://localhost:${PORT}`);
  });
}

startServer().catch((err) => {
  console.error('Failed to start server:', err);
  process.exit(1);
});
