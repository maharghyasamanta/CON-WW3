// Browser WebRTC client for Genie 4 (models/genie-4) using server-minted ephemeral tokens.
// NEVER passes GEMINI_API_KEY in the browser.
import { GoogleGenAI } from '@google/genai';

export type GenieControlKey =
  | 'key_w'
  | 'key_a'
  | 'key_s'
  | 'key_d'
  | 'arrow_up'
  | 'arrow_down'
  | 'arrow_left'
  | 'arrow_right';

export interface GenieWorldHandle {
  sendKey: (action: 'key_down' | 'key_up', input: GenieControlKey) => Promise<void>;
  steerWorld: (text: string) => Promise<void>;
  stop: () => Promise<void>;
}

export async function startGenieWorld(
  videoEl: HTMLVideoElement,
  interactionId: string,
  authToken: string,
  worldPrompt: string,
  onError: (message: string) => void,
  onEnded: () => void
): Promise<GenieWorldHandle> {
  const clientAi = new GoogleGenAI({
    apiKey: authToken,
    apiVersion: 'v1beta',
  });

  const session = await clientAi.interactions.connect(interactionId, {
    transport: 'webrtc',
  });
  session.transport.setVideoElement(videoEl);

  const ended = (async () => {
    try {
      for await (const event of session.receive()) {
        if (event.event_type === 'error') {
          onError(event.error?.message ?? 'Genie 4 session error.');
        } else if (event.event_type === 'interaction.completed') {
          onEnded();
        }
      }
    } catch (err) {
      onError(err instanceof Error ? err.message : String(err));
    }
  })();

  await session.send({
    event_type: 'world_setup',
    world_prompt: { text: worldPrompt },
  });

  const sendKey = async (action: 'key_down' | 'key_up', input: GenieControlKey) => {
    await session.send({ event_type: 'user_action', action, input });
  };

  let cooldownUntil = 0;
  const steerWorld = async (text: string) => {
    if (Date.now() < cooldownUntil) return;
    cooldownUntil = Date.now() + 2000;
    for (let i = 0; i < 10; i++) {
      await session.send(text);
      await new Promise((r) => setTimeout(r, 150));
    }
  };

  const stop = async () => {
    try {
      await session.complete();
      await ended;
    } catch {
      session.detach();
    }
  };

  return { sendKey, steerWorld, stop };
}
