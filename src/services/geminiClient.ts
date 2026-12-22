import { IntelCorpusEntry } from '../game/types';

export async function fastTacticalAdvice(
  prompt: string,
  context: Record<string, unknown>
): Promise<{ model: string; text: string }> {
  const resp = await fetch('/api/ai/tactical', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ prompt, context }),
  });
  const data = (await resp.json()) as { model?: string; text?: string; error?: string };
  if (!resp.ok) throw new Error(data.error ?? `HTTP ${resp.status}`);
  return { model: data.model ?? 'gemini-3.5-flash-lite', text: data.text ?? '' };
}

export async function deepStrategyAdvice(
  context: Record<string, unknown>
): Promise<{ model: string; text: string; thoughtSummary?: string }> {
  const resp = await fetch('/api/ai/strategy', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({
      prompt: 'Evaluate current strategic theater and recommend winning operations.',
      context,
    }),
  });
  const data = (await resp.json()) as {
    model?: string;
    text?: string;
    thoughtSummary?: string;
    error?: string;
  };
  if (!resp.ok) throw new Error(data.error ?? `HTTP ${resp.status}`);
  return {
    model: data.model ?? 'gemini-4-carbon',
    text: data.text ?? '',
    thoughtSummary: data.thoughtSummary,
  };
}

export async function semanticIntelSearch(
  query: string,
  documents: IntelCorpusEntry[]
): Promise<{ results: Array<{ id: string; score: number }> }> {
  const resp = await fetch('/api/ai/embed-search', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({
      query,
      documents: documents.map((d) => ({ id: d.id, title: d.title, text: d.text })),
    }),
  });
  const data = (await resp.json()) as {
    results?: Array<{ id: string; score: number }>;
    error?: string;
  };
  if (!resp.ok) throw new Error(data.error ?? `HTTP ${resp.status}`);
  return { results: data.results ?? [] };
}

export async function fetchLiveGlobalBriefing(topic: string): Promise<{ text: string }> {
  const startResp = await fetch('/api/ai/research/start', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ topic }),
  });
  const started = (await startResp.json()) as {
    interactionId?: string;
    status?: string;
    error?: string;
  };
  if (!startResp.ok || !started.interactionId) {
    throw new Error(started.error ?? `HTTP ${startResp.status}`);
  }

  for (let i = 0; i < 20; i++) {
    await new Promise((r) => setTimeout(r, 1500));
    const pollResp = await fetch(`/api/ai/research/${encodeURIComponent(started.interactionId)}`);
    const pollData = (await pollResp.json()) as {
      status?: string;
      text?: string;
      error?: string;
    };
    if (!pollResp.ok) throw new Error(pollData.error ?? `HTTP ${pollResp.status}`);
    if (pollData.status === 'completed' || pollData.text) {
      return { text: pollData.text ?? '' };
    }
    if (pollData.status === 'failed' || pollData.error) {
      throw new Error(pollData.error ?? 'Deep Research job failed.');
    }
  }
  throw new Error('Deep Research job timed out.');
}

export async function requestGenieSession(): Promise<{
  interactionId: string;
  authToken: string;
  message?: string;
  status?: string;
}> {
  const resp = await fetch('/api/ai/genie-session', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
  });
  const data = (await resp.json()) as {
    interactionId?: string;
    authToken?: string;
    error?: string;
  };
  if (!resp.ok || !data.interactionId || !data.authToken) {
    throw new Error(data.error ?? `HTTP ${resp.status}`);
  }
  return {
    interactionId: data.interactionId,
    authToken: data.authToken,
    status: 'ready',
    message: `Genie session ${data.interactionId} initialized.`,
  };
}
