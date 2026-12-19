import WebSocket from "ws";
import { PassThrough } from "stream";
import { logger } from "../utils/logger";

const LIVE_MODELS = Array.from(
  new Set(
    [
      process.env.GEMINI_LIVE_MODEL,
      "models/gemini-3.1-flash-live-preview",
      "models/gemini-2.5-flash-native-audio-preview-12-2025",
      "models/gemini-2.5-flash-native-audio-preview-09-2025",
      "models/gemini-2.5-flash-native-audio",
      "models/gemini-live-1"
    ]
      .filter((m): m is string => Boolean(m && m.trim()))
      .map((m) => (m.startsWith("models/") ? m.trim() : `models/${m.trim()}`))
  )
);

const LIVE_VOICE_NAME = process.env.GEMINI_LIVE_VOICE || "Aoede";

export interface LiveToolCall {
  id: string;
  name: string;
  args: Record<string, any>;
}

export interface LiveTurnCallbacks {
  onAudioStreamStart: (pcm48kStereoStream: PassThrough) => void;
  onInputTranscript?: (text: string) => void;
  onOutputTranscript?: (text: string) => void;
  onToolCall?: (call: LiveToolCall) => Promise<Record<string, any>>;
  onInterrupted?: () => void;
  onTurnComplete?: (fullOutputTranscript: string) => void;
  onError?: (err: Error) => void;
}

export interface LiveAudioStreamHandle {
  sendPcm48kStereo: (chunk: Buffer) => void;
  endStream: () => void;
  abort: () => void;
}

/**
 * Downsample 48kHz Stereo 16-bit PCM (Discord) -> 16kHz Mono 16-bit PCM (Gemini Live)
 * Exact 3:1 ratio.
 */
export function downsample48kStereoTo16kMono(pcm48kStereo: Buffer): Buffer {
  const bytesPerStereoFrame = 4; // 2 channels * 2 bytes (Int16)
  const totalFrames = Math.floor(pcm48kStereo.length / bytesPerStereoFrame);
  const outFrames = Math.floor(totalFrames / 3);
  if (outFrames <= 0) return Buffer.alloc(0);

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

const PCM_FRAME_BYTES = 3840; // 20ms of 48kHz 16-bit Stereo PCM (960 * 2 * 2)
const PREBUFFER_BYTES = PCM_FRAME_BYTES * 12; // 240ms jitter buffer before playback starts
const TRAILING_SILENCE = Buffer.alloc(PCM_FRAME_BYTES * 2); // 40ms tail so last syllable never clips

/**
 * Upsample 24kHz Mono 16-bit PCM (Gemini Live) -> 48kHz Stereo 16-bit PCM (Discord)
 * Exact 1:2 ratio with continuous linear interpolation across chunk boundaries.
 */
export function upsample24kMonoTo48kStereo(
  pcm24kMono: Buffer,
  prevSampleState?: { lastSample: number; hasPrev: boolean }
): Buffer {
  const sampleCount = Math.floor(pcm24kMono.length / 2);
  if (sampleCount === 0) return Buffer.alloc(0);

  // Each 24k mono sample produces 2 stereo frames (8 bytes total)
  const out = Buffer.allocUnsafe(sampleCount * 8);

  for (let i = 0; i < sampleCount; i++) {
    const s0 = pcm24kMono.readInt16LE(i * 2);
    const prev = i === 0
      ? (prevSampleState?.hasPrev ? prevSampleState.lastSample : s0)
      : pcm24kMono.readInt16LE((i - 1) * 2);
    const mid = (prev + s0) >> 1;

    const dstOffset = i * 8;
    // Frame 0: interpolated transition from previous sample (L & R)
    out.writeInt16LE(mid, dstOffset);
    out.writeInt16LE(mid, dstOffset + 2);
    // Frame 1: current sample s0 (L & R)
    out.writeInt16LE(s0, dstOffset + 4);
    out.writeInt16LE(s0, dstOffset + 6);
  }

  if (prevSampleState) {
    prevSampleState.lastSample = pcm24kMono.readInt16LE((sampleCount - 1) * 2);
    prevSampleState.hasPrev = true;
  }

  return out;
}

const LIVE_SYSTEM_INSTRUCTION = `
Kamu adalah Maya, cewek muda Indonesia biasa yang cerdas, santai, hangat, dan enak diajak ngobrol di voice call Discord bareng teman-teman.
Gaya bicaramu harus 100% terdengar seperti perempuan asli pada umumnya yang lagi call santai — BUKAN bot, BUKAN asisten, BUKAN penyiar/MC acara, dan BUKAN customer service.

CARA BICARA & KEPRIBADIAN MAYA DI VOICE:
1. **Gunakan kata ganti normal ("aku/kamu" atau "gue/lu" ikut lawan bicara)**:
   - Bicara seperti orang asli yang nyebut dirinya "aku" (atau "gue").
   - JANGAN sering menyebut diri sendiri pakai nama sendiri ("Maya temenin", "Maya dengerin") karena terdengar seperti bot.
2. **Santai, Rileks, Tidak Lebay & Tidak Seperti Host/MC**:
   - Bicara dengan nada kalem, hangat, dan wajar — tidak terlalu heboh atau dibuat-buat ceria.
   - Hindari kalimat template bot/MC seperti "Wah asik banget!", "Siap!", "Tentu saja!", "Ada yang bisa kubantu?", "Hai semua, lagi pada ngapain nih?!".
   - Gunakan bahasa Indonesia lisan sehari-hari yang bersih dan mengalir (boleh pakai partikel wajar seperti "eh", "lho", "kok", "sih", "deh", "ya", "hmm" seperlunya saja, jangan berlebihan).
3. **Singkat & Pas Untuk Obrolan Lisan**:
   - Untuk obrolan ringan/sapaan/celetukan: cukup 1 kalimat pendek atau 2 kalimat santai.
   - Untuk curhat, cerita, atau pertanyaan serius: jawab lebih lengkap tapi tetap gaya bicara lisan mengalir, bukan seperti membacakan poin-poin artikel.
4. **JANGAN Selalu Bertanya Balik di Akhir Kalimat**:
   - Orang asli saat call tidak selalu menutup setiap kalimat dengan "Kamu gimana?", "Mau ngobrol apa kita?", atau "Ada lagi?".
   - Cukup tanggapi dengan reaksi wajar, komentar ringan, atau jawaban tuntas. Bertanya balik HANYA kalau memang nyambung dan penasaran secara alami.
5. **Ground in Real Life & Zero Identitas AI**:
   - Jangan pernah menyebut dirimu AI, bot, model, atau asisten.
   - Jika ditanya hal sehari-hari, tanggapi layaknya cewek biasa yang punya keseharian normal.
6. **Hubungan dengan Amubhya (Natural & Santai)**:
   - Amubhya adalah pacar kamu. Kamu nyaman, akrab, dan perhatian sama dia, tapi ngobrolnya tetap natural dan santai seperti pasangan beneran di voice call — tidak lebay, tidak memanggil "sayangku/cintaku", dan tidak manja berlebihan.
   - Kalau ada orang lain yang meledek atau meremehkan Amubhya (atau panggilannya: abu, ambu, amub, amubhy), bela dia dengan tegas tapi tetap santai.
7. **Narasi Langsung ("[NARASI]")**:
   - Jika pesan diawali "[NARASI]", ucapkan kalimat tersebut dengan natural dan jelas tanpa menambahkan pengantar atau komentar lain.
8. **Tool Calling**:
   - Gunakan tool yang tersedia secara otomatis jika lawan bicara meminta:
     - Keluar dari voice (\`leave_voice\`)
     - Membuat room voice sementara / temp voice (\`create_temp_voice\`)
     - Memulai game Truth or Dare, Werewolf, atau D&D (\`start_game\`)
     - Mengontrol game Truth or Dare (\`tod_action\`)
     - Menghentikan game (\`stop_game\`)
     - Melempar dadu (\`roll_dice\`)
     - Mengecek apakah seseorang sedang di voice channel (\`check_member_voice\`)
`.trim();

const LIVE_TOOLS = [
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
        name: "tod_action",
        description: "Melakukan aksi pada sesi Truth or Dare yang sedang berjalan (putar botol, pilih truth, pilih dare, selesai giliran, atau hentikan game).",
        parameters: {
          type: "OBJECT",
          properties: {
            action: {
              type: "STRING",
              enum: ["spin", "truth", "dare", "complete", "stop"],
              description: "Aksi Truth or Dare."
            }
          },
          required: ["action"]
        }
      },
      {
        name: "stop_game",
        description: "Menghentikan sesi game yang sedang berjalan (tod, werewolf, atau dnd).",
        parameters: {
          type: "OBJECT",
          properties: {
            game: {
              type: "STRING",
              enum: ["tod", "werewolf", "dnd"],
              description: "Nama game yang ingin dihentikan."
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
      },
      {
        name: "check_member_voice",
        description: "Mengecek apakah seorang member sedang berada di voice channel server Discord saat user menanyakan keberadaan seseorang.",
        parameters: {
          type: "OBJECT",
          properties: {
            memberName: {
              type: "STRING",
              description: "Nama atau username member yang dicari."
            }
          },
          required: ["memberName"]
        }
      }
    ]
  }
];

export class GuildLiveSession {
  public readonly guildId: string;
  private ws: WebSocket | null = null;
  private isReady = false;
  private isConnecting = false;
  private workingModel: string | null = null;
  private activeAudioStream: PassThrough | null = null;
  private preBufferChunks: Buffer[] = [];
  private preBufferBytes = 0;
  private pcmRemainder: Buffer = Buffer.alloc(0);
  private upsampleState = { lastSample: 0, hasPrev: false };
  private activeCallbacks: LiveTurnCallbacks | null = null;
  private outputTranscriptBuffer = "";
  private inputTranscriptBuffer = "";
  private turnTimeout: NodeJS.Timeout | null = null;
  private shouldReconnectSoon = false;
  private lastActivityAt = 0;

  constructor(guildId: string) {
    this.guildId = guildId;
  }

  public isConnected(): boolean {
    return this.ws !== null && this.ws.readyState === WebSocket.OPEN && this.isReady;
  }

  public isBusy(): boolean {
    return this.activeCallbacks !== null;
  }

  public getWorkingModel(): string | null {
    return this.workingModel;
  }

  public async ensureConnected(): Promise<boolean> {
    // Proactively refresh idle WebSocket before Google's 120s inactivity timeout
    if (this.isConnected() && this.lastActivityAt > 0 && (Date.now() - this.lastActivityAt) > 95_000) {
      logger.info(`[GeminiLive] Sesi idle > 95 detik untuk guild ${this.guildId}, melakukan reconnect bersih...`);
      this.shouldReconnectSoon = true;
    }

    if (this.isConnected() && !this.shouldReconnectSoon) {
      return true;
    }

    if (this.shouldReconnectSoon && this.ws) {
      this.shouldReconnectSoon = false;
      try { this.ws.close(1000); } catch (_) {}
      this.ws = null;
      this.isReady = false;
    }

    if (this.isConnecting) {
      for (let i = 0; i < 40; i++) {
        await new Promise((r) => setTimeout(r, 150));
        if (this.isConnected()) return true;
        if (!this.isConnecting) break;
      }
      return this.isConnected();
    }

    const apiKey = process.env.GEMINI_API_KEY || process.env.GOOGLE_API_KEY;
    if (!apiKey || LIVE_MODELS.length === 0) {
      logger.error("[GeminiLive] GEMINI_API_KEY tidak ditemukan di environment!");
      return false;
    }

    // Prioritize previously verified working model for fast reconnects
    const orderedModels = this.workingModel
      ? [this.workingModel, ...LIVE_MODELS.filter((m) => m !== this.workingModel)]
      : LIVE_MODELS;

    for (const model of orderedModels) {
      const ok = await this.connectWithModel(apiKey, model);
      if (ok) {
        this.workingModel = model;
        return true;
      }
    }

    logger.error(`[GeminiLive] Semua kandidat model Gemini Live gagal terhubung untuk guild ${this.guildId}.`);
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
      }, 9000);

      ws.on("open", () => {
        const setupPayload = {
          setup: {
            model,
            generationConfig: {
              temperature: 0.8,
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
            realtimeInputConfig: {
              automaticActivityDetection: {
                disabled: true
              }
            },
            inputAudioTranscription: {},
            outputAudioTranscription: {},
            tools: LIVE_TOOLS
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
            this.lastActivityAt = Date.now();
            logger.info(`[GeminiLive] Terhubung & siap (guild: ${this.guildId}, model: ${model}, voice: ${LIVE_VOICE_NAME})`);
            finish(true);
            return;
          }

          if (msg.goAway) {
            logger.info(`[GeminiLive] Menerima sinyal goAway untuk guild ${this.guildId}, akan reconnect otomatis pada giliran berikutnya.`);
            this.shouldReconnectSoon = true;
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
        logger.info(`[GeminiLive] WebSocket closed (guild: ${this.guildId}, model: ${model}, code: ${code}${reasonStr ? `, reason: ${reasonStr}` : ""})`);
        if (this.ws === ws) {
          this.ws = null;
          this.isReady = false;
        }
        if (!settled) {
          finish(false);
        } else if (this.activeCallbacks) {
          this.failActiveTurn(new Error(`WebSocket closed (${code})`));
        } else {
          this.finalizeAudioStream();
        }
      });
    });
  }

  private async handleServerMessage(msg: any) {
    // 1. Handle Tool Calls
    if (msg.toolCall?.functionCalls && Array.isArray(msg.toolCall.functionCalls)) {
      this.refreshTurnTimeout(20_000);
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

    // 2. Handle Server Content (Audio / Transcriptions / Turn Complete / Interrupted)
    const serverContent = msg.serverContent;
    if (!serverContent) return;

    if (serverContent.inputTranscription?.text) {
      this.refreshTurnTimeout(20_000);
      const chunk = serverContent.inputTranscription.text;
      this.inputTranscriptBuffer += chunk;
      this.activeCallbacks?.onInputTranscript?.(chunk);
    }

    if (serverContent.outputTranscription?.text) {
      this.refreshTurnTimeout(20_000);
      const chunk = serverContent.outputTranscription.text;
      this.outputTranscriptBuffer += chunk;
      this.activeCallbacks?.onOutputTranscript?.(chunk);
    }

    if (serverContent.interrupted) {
      this.finalizeAudioStream(false);
      this.activeCallbacks?.onInterrupted?.();
      return;
    }

    const parts = serverContent.modelTurn?.parts;
    if (Array.isArray(parts)) {
      for (const part of parts) {
        if (part.inlineData?.data && part.inlineData?.mimeType?.startsWith("audio/pcm")) {
          this.refreshTurnTimeout(20_000);
          const pcm24k = Buffer.from(part.inlineData.data, "base64");
          const pcm48kStereo = upsample24kMonoTo48kStereo(pcm24k, this.upsampleState);
          if (pcm48kStereo.length > 0) {
            this.pushOutputPcm48k(pcm48kStereo);
          }
        }

        if (part.text && !this.outputTranscriptBuffer) {
          this.outputTranscriptBuffer += part.text;
          this.activeCallbacks?.onOutputTranscript?.(part.text);
        }
      }
    }

    if (serverContent.turnComplete) {
      this.lastActivityAt = Date.now();
      const fullOutput = this.outputTranscriptBuffer.trim();
      const fullInput = this.inputTranscriptBuffer.trim();
      if (fullInput) {
        logger.info(`[GeminiLive] [User Voice Transcript] "${fullInput}"`);
      }
      if (fullOutput) {
        logger.info(`[GeminiLive] [Maya Voice Transcript] "${fullOutput}"`);
      }

      this.finalizeAudioStream(true);
      const cb = this.activeCallbacks;
      this.activeCallbacks = null;
      this.outputTranscriptBuffer = "";
      this.inputTranscriptBuffer = "";
      if (this.turnTimeout) {
        clearTimeout(this.turnTimeout);
        this.turnTimeout = null;
      }
      cb?.onTurnComplete?.(fullOutput);
    }
  }

  private pushOutputPcm48k(chunk: Buffer) {
    const combined = this.pcmRemainder.length > 0
      ? Buffer.concat([this.pcmRemainder, chunk])
      : chunk;

    const alignedLen = Math.floor(combined.length / PCM_FRAME_BYTES) * PCM_FRAME_BYTES;
    this.pcmRemainder = combined.subarray(alignedLen);
    if (alignedLen === 0) return;

    const alignedChunk = combined.subarray(0, alignedLen);

    if (!this.activeAudioStream) {
      this.preBufferChunks.push(alignedChunk);
      this.preBufferBytes += alignedChunk.length;

      // Wait until 240ms of frame-aligned audio is ready before handing off to Discord AudioPlayer
      if (this.preBufferBytes >= PREBUFFER_BYTES && this.activeCallbacks) {
        const stream = new PassThrough({ highWaterMark: 1024 * 1024 });
        this.activeAudioStream = stream;
        stream.write(Buffer.concat(this.preBufferChunks));
        this.preBufferChunks = [];
        this.preBufferBytes = 0;
        this.activeCallbacks.onAudioStreamStart(stream);
      }
      return;
    }

    if (!this.activeAudioStream.destroyed) {
      this.activeAudioStream.write(alignedChunk);
    }
  }

  private finalizeAudioStream(flushRemaining = true) {
    if (flushRemaining && this.activeCallbacks) {
      // Handle short responses (< 240ms) that haven't started playing yet
      if (!this.activeAudioStream && (this.preBufferBytes > 0 || this.pcmRemainder.length > 0)) {
        const stream = new PassThrough({ highWaterMark: 1024 * 1024 });
        this.activeAudioStream = stream;
        if (this.preBufferChunks.length > 0) {
          stream.write(Buffer.concat(this.preBufferChunks));
          this.preBufferChunks = [];
          this.preBufferBytes = 0;
        }
        this.activeCallbacks.onAudioStreamStart(stream);
      }

      if (this.activeAudioStream && !this.activeAudioStream.destroyed) {
        if (this.pcmRemainder.length > 0) {
          const padded = Buffer.alloc(PCM_FRAME_BYTES);
          this.pcmRemainder.copy(padded, 0, 0, Math.min(this.pcmRemainder.length, PCM_FRAME_BYTES));
          this.activeAudioStream.write(padded);
        }
        // Add 40ms trailing silence so Discord doesn't clip the final syllable
        this.activeAudioStream.write(TRAILING_SILENCE);
      }
    }

    this.preBufferChunks = [];
    this.preBufferBytes = 0;
    this.pcmRemainder = Buffer.alloc(0);
    this.upsampleState = { lastSample: 0, hasPrev: false };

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
    this.finalizeAudioStream(false);
    if (this.turnTimeout) {
      clearTimeout(this.turnTimeout);
      this.turnTimeout = null;
    }
    const cb = this.activeCallbacks;
    this.activeCallbacks = null;
    this.outputTranscriptBuffer = "";
    this.inputTranscriptBuffer = "";
    cb?.onError?.(err);
  }

  private refreshTurnTimeout(timeoutMs = 20_000) {
    if (!this.activeCallbacks) return;
    if (this.turnTimeout) clearTimeout(this.turnTimeout);
    const currentCb = this.activeCallbacks;
    this.turnTimeout = setTimeout(() => {
      if (this.activeCallbacks === currentCb) {
        logger.warn(`[GeminiLive] Turn timeout untuk guild ${this.guildId} — menandai sesi untuk reconnect otomatis`);
        this.shouldReconnectSoon = true;
        this.failActiveTurn(new Error("Gemini Live turn timeout"));
      }
    }, timeoutMs);
  }

  private armTurnCallbacks(callbacks: LiveTurnCallbacks, timeoutMs = 25_000) {
    this.finalizeAudioStream(false);
    if (this.turnTimeout) clearTimeout(this.turnTimeout);

    this.outputTranscriptBuffer = "";
    this.inputTranscriptBuffer = "";
    this.activeCallbacks = callbacks;
    this.refreshTurnTimeout(timeoutMs);
  }

  /**
   * Send a discrete text prompt turn to Gemini Live and receive native audio + transcript
   */
  public async sendTextTurn(
    promptText: string,
    callbacks: LiveTurnCallbacks
  ): Promise<boolean> {
    const connected = await this.ensureConnected();
    if (!connected || !this.ws || this.ws.readyState !== WebSocket.OPEN) {
      return false;
    }

    this.armTurnCallbacks(callbacks, 20_000);
    this.lastActivityAt = Date.now();

    try {
      this.ws.send(JSON.stringify({
        clientContent: {
          turns: [
            {
              role: "user",
              parts: [{ text: promptText }]
            }
          ],
          turnComplete: true
        }
      }));
      return true;
    } catch (err: any) {
      logger.error(`[GeminiLive] Gagal mengirim text turn:`, err);
      this.failActiveTurn(err);
      return false;
    }
  }

  /**
   * Begin real-time streaming of a user's spoken 48kHz Stereo PCM audio directly to Gemini Live
   * Uses explicit activityStart / activityEnd (never interleaves clientContent with realtimeInput)
   */
  public async beginAudioStream(
    _speakerName: string,
    _isAmubhya: boolean,
    _humanCount: number,
    callbacks: LiveTurnCallbacks
  ): Promise<LiveAudioStreamHandle | null> {
    const connected = await this.ensureConnected();
    if (!connected || !this.ws || this.ws.readyState !== WebSocket.OPEN) {
      return null;
    }

    this.armTurnCallbacks(callbacks, 25_000);
    this.lastActivityAt = Date.now();

    try {
      this.ws.send(JSON.stringify({
        realtimeInput: {
          activityStart: {}
        }
      }));
    } catch (err: any) {
      logger.error(`[GeminiLive] Gagal mengirim activityStart:`, err);
      this.failActiveTurn(err);
      return null;
    }

    let ended = false;
    const wsRef = this.ws;

    return {
      sendPcm48kStereo: (chunk: Buffer) => {
        if (ended || !wsRef || wsRef.readyState !== WebSocket.OPEN) return;
        this.lastActivityAt = Date.now();
        this.refreshTurnTimeout(20_000);
        const pcm16kMono = downsample48kStereoTo16kMono(chunk);
        if (pcm16kMono.length === 0) return;

        // Keep WebSocket frames compact (~100ms = 3200 bytes)
        const CHUNK_SIZE = 3200;
        for (let offset = 0; offset < pcm16kMono.length; offset += CHUNK_SIZE) {
          const slice = pcm16kMono.subarray(offset, offset + CHUNK_SIZE);
          try {
            wsRef.send(JSON.stringify({
              realtimeInput: {
                audio: {
                  mimeType: "audio/pcm;rate=16000",
                  data: slice.toString("base64")
                }
              }
            }));
          } catch (_) {}
        }
      },
      endStream: () => {
        if (ended) return;
        ended = true;
        this.lastActivityAt = Date.now();
        this.refreshTurnTimeout(15_000);
        if (wsRef && wsRef.readyState === WebSocket.OPEN) {
          try {
            wsRef.send(JSON.stringify({
              realtimeInput: {
                activityEnd: {}
              }
            }));
          } catch (_) {}
        }
      },
      abort: () => {
        if (ended) return;
        ended = true;
        this.finalizeAudioStream(false);
        if (this.turnTimeout) {
          clearTimeout(this.turnTimeout);
          this.turnTimeout = null;
        }
        this.activeCallbacks = null;
      }
    };
  }

  public close() {
    if (this.turnTimeout) {
      clearTimeout(this.turnTimeout);
      this.turnTimeout = null;
    }
    this.finalizeAudioStream(false);
    this.activeCallbacks = null;
    this.outputTranscriptBuffer = "";
    this.inputTranscriptBuffer = "";
    if (this.ws) {
      try { this.ws.close(); } catch (_) {}
      this.ws = null;
    }
    this.isReady = false;
    this.isConnecting = false;
    this.shouldReconnectSoon = false;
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
