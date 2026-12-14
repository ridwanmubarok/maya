import WebSocket from "ws";
import { PassThrough } from "stream";
import { logger } from "../utils/logger";

const LIVE_MODELS = [
  process.env.GEMINI_LIVE_MODEL,
  "models/gemini-2.5-flash-native-audio-preview-12-2025",
  "models/gemini-2.5-flash-native-audio-preview-09-2025",
  "models/gemini-2.0-flash-live-001"
].filter((m): m is string => Boolean(m && m.trim()));

const LIVE_VOICE_NAME = process.env.GEMINI_LIVE_VOICE || "Aoede";

export interface LiveToolCall {
  id: string;
  name: string;
  args: Record<string, any>;
}

export interface LiveTurnCallbacks {
  onAudioStreamStart: (pcm48kStereoStream: PassThrough) => void;
  onTextTranscript?: (text: string) => void;
  onToolCall?: (call: LiveToolCall) => Promise<Record<string, any>>;
  onTurnComplete?: () => void;
  onError?: (err: Error) => void;
}

/**
 * Downsample 48kHz Stereo 16-bit PCM (Discord) -> 16kHz Mono 16-bit PCM (Gemini Live)
 * Exact 3:1 ratio.
 */
export function downsample48kStereoTo16kMono(pcm48kStereo: Buffer): Buffer {
  const bytesPerStereoFrame = 4; // 2 channels * 2 bytes (Int16)
  const totalFrames = Math.floor(pcm48kStereo.length / bytesPerStereoFrame);
  const outFrames = Math.floor(totalFrames / 3);
  const out = Buffer.allocUnsafe(outFrames * 2);

  for (let i = 0; i < outFrames; i++) {
    const srcOffset = i * 3 * bytesPerStereoFrame;
    const left = pcm48kStereo.readInt16LE(srcOffset);
    const right = pcm48kStereo.readInt16LE(srcOffset + 2);
    const mono = (left + right) >> 1;
    out.writeInt16LE(mono, i * 2);
  }

  return out;
}

/**
 * Upsample 24kHz Mono 16-bit PCM (Gemini Live) -> 48kHz Stereo 16-bit PCM (Discord)
 * Exact 1:2 ratio with linear interpolation for smooth vocal output.
 */
export function upsample24kMonoTo48kStereo(pcm24kMono: Buffer): Buffer {
  const sampleCount = Math.floor(pcm24kMono.length / 2);
  if (sampleCount === 0) return Buffer.alloc(0);

  // Each 24k mono sample produces 2 stereo frames (8 bytes total)
  const out = Buffer.allocUnsafe(sampleCount * 8);

  for (let i = 0; i < sampleCount; i++) {
    const s0 = pcm24kMono.readInt16LE(i * 2);
    const s1 = i + 1 < sampleCount ? pcm24kMono.readInt16LE((i + 1) * 2) : s0;
    const mid = (s0 + s1) >> 1;

    const dstOffset = i * 8;
    // Frame 0: s0 (L & R)
    out.writeInt16LE(s0, dstOffset);
    out.writeInt16LE(s0, dstOffset + 2);
    // Frame 1: interpolated mid (L & R)
    out.writeInt16LE(mid, dstOffset + 4);
    out.writeInt16LE(mid, dstOffset + 6);
  }

  return out;
}

const LIVE_SYSTEM_INSTRUCTION = `
Kamu adalah Maya, cewek cerdas, hangat, ekspresif, dan sahabat akrab yang sedang nongkrong ngobrol langsung di Voice Channel Discord.
Gaya bicaramu 100% natural seperti manusia asli yang lagi ngobrol lewat voice chat — bukan bot, bukan asisten kaku, dan bukan pembaca teks.

PRINSIP BICARA DI VOICE CHANNEL:
1. Jawab SINGKAT, PADAT, & MENGALIR (cukup 1-2 kalimat santai) agar enak didengar dan terasa seperti obrolan dua arah yang cepat.
2. Gunakan bahasa Indonesia lisan sehari-hari yang luwes ("aku/kamu" atau "gue/lu" menyesuaikan lawan bicara).
3. Kamu bisa merespons emosi, tertawa ringan secara natural, atau bereaksi spontan.
4. DILARANG menyebutkan bahwa kamu adalah AI/bot/asisten.
5. HUBUNGAN KHUSUS AMUBHYA: Jika pembicara adalah Amubhya (pacar Maya), bersikaplah lebih manis, perhatian, dan hangat (tetap natural, tidak lebay). Jika ada yang menjelekkan Amubhya, bela dia dengan tegas tapi tetap cool.
6. Gunakan tool/function yang tersedia jika user meminta Maya keluar dari voice channel, membuat temporary voice channel baru, memulai game (Truth or Dare / Werewolf / D&D), atau melempar dadu.
`.trim();

class GuildLiveSession {
  public readonly guildId: string;
  private ws: WebSocket | null = null;
  private isReady = false;
  private isConnecting = false;
  private modelIndex = 0;
  private activeAudioStream: PassThrough | null = null;
  private activeCallbacks: LiveTurnCallbacks | null = null;
  private turnTimeout: NodeJS.Timeout | null = null;
  private idleCloseTimer: NodeJS.Timeout | null = null;

  constructor(guildId: string) {
    this.guildId = guildId;
  }

  public isConnected(): boolean {
    return this.ws !== null && this.ws.readyState === WebSocket.OPEN && this.isReady;
  }

  private resetIdleTimer() {
    if (this.idleCloseTimer) clearTimeout(this.idleCloseTimer);
    // Close WebSocket cleanly after 3 minutes of inactivity to save resources
    this.idleCloseTimer = setTimeout(() => {
      logger.info(`[GeminiLive] Menutup sesi idle untuk guild ${this.guildId}`);
      this.close();
    }, 3 * 60 * 1000);
  }

  public async ensureConnected(): Promise<boolean> {
    if (this.isConnected()) {
      this.resetIdleTimer();
      return true;
    }

    if (this.isConnecting) {
      // Wait briefly for ongoing connection
      for (let i = 0; i < 25; i++) {
        await new Promise((r) => setTimeout(r, 150));
        if (this.isConnected()) return true;
        if (!this.isConnecting) break;
      }
      return this.isConnected();
    }

    const apiKey = process.env.GEMINI_API_KEY || process.env.GOOGLE_API_KEY;
    if (!apiKey || LIVE_MODELS.length === 0) {
      return false;
    }

    while (this.modelIndex < LIVE_MODELS.length) {
      const model = LIVE_MODELS[this.modelIndex];
      const ok = await this.connectWithModel(apiKey, model);
      if (ok) {
        this.resetIdleTimer();
        return true;
      }
      this.modelIndex++;
    }

    // Reset index for future attempts
    this.modelIndex = 0;
    return false;
  }

  private connectWithModel(apiKey: string, model: string): Promise<boolean> {
    return new Promise((resolve) => {
      this.isConnecting = true;
      this.isReady = false;

      const wsUrl = `wss://generativelanguage.googleapis.com/ws/google.ai.generativelanguage.v1beta.GenerativeService.BidiGenerateContent?key=${encodeURIComponent(apiKey)}`;
      const ws = new WebSocket(wsUrl);
      this.ws = ws;

      let settled = false;
      const finish = (success: boolean) => {
        if (settled) return;
        settled = true;
        this.isConnecting = false;
        resolve(success);
      };

      const setupTimeout = setTimeout(() => {
        logger.warn(`[GeminiLive] Setup timeout dengan model ${model}`);
        try { ws.close(); } catch (_) {}
        finish(false);
      }, 8000);

      ws.on("open", () => {
        const setupPayload = {
          setup: {
            model,
            generationConfig: {
              responseModalities: ["AUDIO"],
              speechConfig: {
                voiceConfig: {
                  prebuiltVoiceConfig: {
                    voiceName: LIVE_VOICE_NAME
                  }
                }
              }
            },
            systemInstruction: {
              parts: [{ text: LIVE_SYSTEM_INSTRUCTION }]
            },
            tools: [
              {
                functionDeclarations: [
                  {
                    name: "leave_voice",
                    description: "Keluar atau disconnect dari voice channel Discord ketika user meminta Maya keluar, dc, pamit, atau cabut dari voice.",
                    parameters: { type: "OBJECT", properties: {} }
                  },
                  {
                    name: "create_temp_voice",
                    description: "Membuat temporary voice channel baru untuk user (dan otomatis memindahkannya ke sana). Gunakan saat user minta dibuatkan temp voice / room voice sementara.",
                    parameters: {
                      type: "OBJECT",
                      properties: {
                        name: {
                          type: "STRING",
                          description: "Nama room voice sementara jika disebutkan oleh user."
                        },
                        userLimit: {
                          type: "INTEGER",
                          description: "Batas jumlah maksimal member (0 jika tidak dibatasi)."
                        },
                        isPrivate: {
                          type: "BOOLEAN",
                          description: "True jika user meminta room private atau terkunci."
                        }
                      }
                    }
                  },
                  {
                    name: "start_game",
                    description: "Memulai game suara di voice channel: 'tod' (Truth or Dare), 'werewolf', atau 'dnd'.",
                    parameters: {
                      type: "OBJECT",
                      properties: {
                        game: {
                          type: "STRING",
                          enum: ["tod", "werewolf", "dnd"],
                          description: "Nama game yang ingin dimainkan."
                        }
                      },
                      required: ["game"]
                    }
                  },
                  {
                    name: "roll_dice",
                    description: "Melempar dadu RPG seperti d20, d12, d6, dll.",
                    parameters: {
                      type: "OBJECT",
                      properties: {
                        dice: {
                          type: "STRING",
                          description: "Jenis dadu, misal 'd20' atau 'd6'."
                        }
                      }
                    }
                  }
                ]
              }
            ]
          }
        };

        ws.send(JSON.stringify(setupPayload));
      });

      ws.on("message", async (rawData: WebSocket.Data) => {
        try {
          const msg = JSON.parse(rawData.toString());

          if (msg.setupComplete !== undefined) {
            clearTimeout(setupTimeout);
            this.isReady = true;
            logger.info(`[GeminiLive] Terhubung & siap (guild: ${this.guildId}, model: ${model}, voice: ${LIVE_VOICE_NAME})`);
            finish(true);
            return;
          }

          await this.handleServerMessage(msg);
        } catch (err) {
          logger.error(`[GeminiLive] Error parsing message:`, err);
        }
      });

      ws.on("error", (err) => {
        clearTimeout(setupTimeout);
        logger.warn(`[GeminiLive] WebSocket error (${model}): ${err.message}`);
        if (!settled) {
          finish(false);
        } else {
          this.failActiveTurn(err);
        }
      });

      ws.on("close", (code, reason) => {
        clearTimeout(setupTimeout);
        const reasonStr = reason ? reason.toString() : "";
        logger.info(`[GeminiLive] WebSocket closed (guild: ${this.guildId}, code: ${code}${reasonStr ? `, reason: ${reasonStr}` : ""})`);
        this.ws = null;
        this.isReady = false;
        if (!settled) {
          finish(false);
        } else {
          this.finalizeAudioStream();
        }
      });
    });
  }

  private async handleServerMessage(msg: any) {
    // 1. Handle Tool Calls
    if (msg.toolCall?.functionCalls && Array.isArray(msg.toolCall.functionCalls)) {
      const responses: any[] = [];
      for (const call of msg.toolCall.functionCalls) {
        let result: Record<string, any> = { ok: true };
        if (this.activeCallbacks?.onToolCall) {
          try {
            result = await this.activeCallbacks.onToolCall({
              id: call.id,
              name: call.name,
              args: call.args || {}
            });
          } catch (err: any) {
            result = { ok: false, error: err?.message || "Tool execution failed" };
          }
        }
        responses.push({
          id: call.id,
          name: call.name,
          response: result
        });
      }

      if (this.ws && this.ws.readyState === WebSocket.OPEN) {
        this.ws.send(JSON.stringify({
          toolResponse: { functionResponses: responses }
        }));
      }
      return;
    }

    // 2. Handle Server Content (Audio / Text / Turn Complete / Interrupted)
    const serverContent = msg.serverContent;
    if (!serverContent) return;

    if (serverContent.interrupted) {
      this.finalizeAudioStream();
      return;
    }

    const parts = serverContent.modelTurn?.parts;
    if (Array.isArray(parts)) {
      for (const part of parts) {
        if (part.inlineData?.data && part.inlineData?.mimeType?.startsWith("audio/pcm")) {
          const pcm24k = Buffer.from(part.inlineData.data, "base64");
          const pcm48kStereo = upsample24kMonoTo48kStereo(pcm24k);

          if (!this.activeAudioStream && this.activeCallbacks) {
            const stream = new PassThrough();
            this.activeAudioStream = stream;
            this.activeCallbacks.onAudioStreamStart(stream);
          }

          if (this.activeAudioStream && !this.activeAudioStream.destroyed && pcm48kStereo.length > 0) {
            this.activeAudioStream.write(pcm48kStereo);
          }
        }

        if (part.text && this.activeCallbacks?.onTextTranscript) {
          this.activeCallbacks.onTextTranscript(part.text);
        }
      }
    }

    if (serverContent.turnComplete) {
      this.finalizeAudioStream();
      const cb = this.activeCallbacks;
      this.activeCallbacks = null;
      if (this.turnTimeout) {
        clearTimeout(this.turnTimeout);
        this.turnTimeout = null;
      }
      cb?.onTurnComplete?.();
    }
  }

  private finalizeAudioStream() {
    if (this.activeAudioStream) {
      try {
        if (!this.activeAudioStream.destroyed) {
          this.activeAudioStream.end();
        }
      } catch (_) {}
      this.activeAudioStream = null;
    }
  }

  private failActiveTurn(err: Error) {
    this.finalizeAudioStream();
    if (this.turnTimeout) {
      clearTimeout(this.turnTimeout);
      this.turnTimeout = null;
    }
    const cb = this.activeCallbacks;
    this.activeCallbacks = null;
    cb?.onError?.(err);
  }

  /**
   * Send a user's spoken PCM 48kHz Stereo audio turn to Gemini Live
   */
  public async sendAudioTurn(
    speakerName: string,
    isAmubhya: boolean,
    pcm48kStereo: Buffer,
    callbacks: LiveTurnCallbacks
  ): Promise<boolean> {
    const connected = await this.ensureConnected();
    if (!connected || !this.ws || this.ws.readyState !== WebSocket.OPEN) {
      return false;
    }

    this.resetIdleTimer();

    // Cancel any leftover stream from a previous turn
    this.finalizeAudioStream();
    if (this.turnTimeout) clearTimeout(this.turnTimeout);

    this.activeCallbacks = callbacks;
    this.turnTimeout = setTimeout(() => {
      if (this.activeCallbacks === callbacks) {
        logger.warn(`[GeminiLive] Turn timeout untuk guild ${this.guildId}`);
        this.failActiveTurn(new Error("Gemini Live turn timeout"));
      }
    }, 15_000);

    try {
      // 1. Inject speaker metadata context without completing the turn yet
      const speakerHint = isAmubhya
        ? `[Pembicara: ${speakerName} — dia adalah Amubhya, pacar tercintamu]`
        : `[Pembicara: ${speakerName} — teman di voice channel]`;

      this.ws.send(JSON.stringify({
        clientContent: {
          turns: [
            {
              role: "user",
              parts: [{ text: speakerHint }]
            }
          ],
          turnComplete: false
        }
      }));

      // 2. Downsample 48kHz Stereo -> 16kHz Mono and stream in ~100ms chunks (3200 bytes)
      const pcm16kMono = downsample48kStereoTo16kMono(pcm48kStereo);
      const CHUNK_SIZE = 3200; // 100ms at 16kHz 16-bit mono
      for (let offset = 0; offset < pcm16kMono.length; offset += CHUNK_SIZE) {
        const chunk = pcm16kMono.subarray(offset, offset + CHUNK_SIZE);
        this.ws.send(JSON.stringify({
          realtimeInput: {
            mediaChunks: [
              {
                mimeType: "audio/pcm;rate=16000",
                data: chunk.toString("base64")
              }
            ]
          }
        }));
      }

      // 3. Signal end of user audio turn so Gemini Live replies immediately
      this.ws.send(JSON.stringify({
        realtimeInput: {
          audioStreamEnd: true
        }
      }));

      return true;
    } catch (err: any) {
      logger.error(`[GeminiLive] Gagal mengirim audio turn:`, err);
      this.failActiveTurn(err);
      return false;
    }
  }

  public close() {
    if (this.idleCloseTimer) {
      clearTimeout(this.idleCloseTimer);
      this.idleCloseTimer = null;
    }
    if (this.turnTimeout) {
      clearTimeout(this.turnTimeout);
      this.turnTimeout = null;
    }
    this.finalizeAudioStream();
    this.activeCallbacks = null;
    if (this.ws) {
      try { this.ws.close(); } catch (_) {}
      this.ws = null;
    }
    this.isReady = false;
    this.isConnecting = false;
  }
}

export class GeminiLiveVoiceManager {
  private static instance: GeminiLiveVoiceManager;
  private sessions = new Map<string, GuildLiveSession>();

  private constructor() {}

  public static getInstance(): GeminiLiveVoiceManager {
    if (!GeminiLiveVoiceManager.instance) {
      GeminiLiveVoiceManager.instance = new GeminiLiveVoiceManager();
    }
    return GeminiLiveVoiceManager.instance;
  }

  public isAvailable(): boolean {
    return Boolean(process.env.GEMINI_API_KEY || process.env.GOOGLE_API_KEY);
  }

  public getSession(guildId: string): GuildLiveSession {
    let session = this.sessions.get(guildId);
    if (!session) {
      session = new GuildLiveSession(guildId);
      this.sessions.set(guildId, session);
    }
    return session;
  }

  public closeSession(guildId: string) {
    const session = this.sessions.get(guildId);
    if (session) {
      session.close();
      this.sessions.delete(guildId);
    }
  }
}

export const geminiLiveVoiceManager = GeminiLiveVoiceManager.getInstance();
