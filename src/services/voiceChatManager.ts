import {
  VoiceBasedChannel,
  User,
  Client,
  Guild,
  Status,
  VoiceState
} from "discord.js";
import {
  joinVoiceChannel,
  createAudioPlayer,
  createAudioResource,
  AudioPlayerStatus,
  VoiceConnection,
  VoiceConnectionStatus,
  entersState,
  AudioPlayer,
  NoSubscriberBehavior,
  StreamType,
  DiscordGatewayAdapterCreator,
  DiscordGatewayAdapterLibraryMethods
} from "@discordjs/voice";
import { Readable } from "stream";
import { voiceReceiverManager } from "./voiceReceiverManager";
import { geminiLiveVoiceManager } from "./geminiLiveVoice";
import { logger } from "../utils/logger";

// Configure ffmpeg-static binary path for prism-media if available
try {
  // eslint-disable-next-line @typescript-eslint/no-var-requires
  const ffmpegStatic = require("ffmpeg-static");
  if (ffmpegStatic) {
    process.env.FFMPEG_PATH = ffmpegStatic;
  }
} catch (_) {}

// --- RESILIENT DISCORD.JS VOICE GATEWAY ADAPTER ---
const adapters = new Map<string, DiscordGatewayAdapterLibraryMethods>();
const trackedClients = new Set<Client>();

function trackClient(client: Client) {
  if (trackedClients.has(client)) return;
  trackedClients.add(client);

  client.on("raw", (packet: any) => {
    if (!packet || !packet.t || !packet.d) return;

    if (packet.t === "VOICE_SERVER_UPDATE") {
      const payload = packet.d;
      logger.info(`[Voice Gateway] VOICE_SERVER_UPDATE received for guild ${payload.guild_id} (endpoint: ${payload.endpoint})`);
      adapters.get(payload.guild_id)?.onVoiceServerUpdate(payload);
    }

    if (packet.t === "VOICE_STATE_UPDATE") {
      const payload = packet.d;
      if (payload.guild_id && payload.user_id === client.user?.id) {
        logger.info(`[Voice Gateway] VOICE_STATE_UPDATE for Maya (channel_id: ${payload.channel_id})`);
        adapters.get(payload.guild_id)?.onVoiceStateUpdate(payload);
      }
    }
  });

  client.on("shardDisconnect", (_, shardId) => {
    for (const [guildId, adapter] of adapters.entries()) {
      if (client.guilds.cache.get(guildId)?.shardId === shardId) {
        adapter.destroy();
      }
    }
  });
}

function createDiscordJSAdapter(guild: Guild): DiscordGatewayAdapterCreator {
  return (methods) => {
    adapters.set(guild.id, methods);
    trackClient(guild.client);
    return {
      sendPayload(data) {
        if (guild.shard.status === Status.Ready) {
          guild.shard.send(data);
          return true;
        }
        return false;
      },
      destroy() {
        adapters.delete(guild.id);
      }
    };
  };
}

interface LiveQueueItem {
  prompt: string;
  label: string;
  resolve?: (transcript: string) => void;
}

export interface GuildVoiceSession {
  guildId: string;
  channelId: string;
  channelName: string;
  channel: VoiceBasedChannel;
  connection: VoiceConnection;
  player: AudioPlayer;
  isSpeaking: boolean;
  lastSpeechEndedAt: number;
  queue: LiveQueueItem[];
  joinedAt: number;
  lastActivityTimestamp: number;
  lastIcebreakerTimestamp: number;
}

/**
 * Helper to detect if a text is insulting/badmouthing Amubhya or his nicknames (abu, ambu, amub, amubhy)
 */
export function isAmubhyaInsult(text: string): boolean {
  const lower = text.toLowerCase();
  const namePattern = /(amubhya|amubhy|amubh|amub|ambu|\babu\b|mubhya)/i;
  const insultPattern = /(jelek|buruk|jahat|bodoh|goblok|tolol|noob|cupu|bego|lemah|bau|payah|cacat|benci|ireng|gila|sinting|sampah|culun|najis|hina|burik|miskin|anjing|babi|monyet)/i;
  return namePattern.test(lower) && insultPattern.test(lower);
}

function getWibTimeOfDay(): string {
  const hour = (new Date().getUTCHours() + 7) % 24;
  if (hour >= 4 && hour < 11) return "pagi";
  if (hour >= 11 && hour < 15) return "siang";
  if (hour >= 15 && hour < 18) return "sore";
  return "malam";
}

export class VoiceChatManager {
  private static instance: VoiceChatManager;
  private sessions = new Map<string, GuildVoiceSession>();
  private userGreetingCooldown = new Map<string, number>();
  private emptyChannelTimers = new Map<string, NodeJS.Timeout>();
  private icebreakerTimer: NodeJS.Timeout | null = null;

  private constructor() {
    this.startIcebreakerScheduler();
  }

  public static getInstance(): VoiceChatManager {
    if (!VoiceChatManager.instance) {
      VoiceChatManager.instance = new VoiceChatManager();
    }
    return VoiceChatManager.instance;
  }

  public getSession(guildId: string): GuildVoiceSession | undefined {
    return this.sessions.get(guildId);
  }

  public isConnected(guildId: string): boolean {
    const session = this.sessions.get(guildId);
    return !!session && session.connection.state.status !== VoiceConnectionStatus.Destroyed;
  }

  /**
   * Join a Voice Channel and initialize a live Gemini Live WebSocket session immediately
   */
  public async join(channel: VoiceBasedChannel): Promise<boolean> {
    const guildId = channel.guild.id;

    try {
      const existing = this.sessions.get(guildId);
      if (existing && existing.channelId === channel.id && existing.connection.state.status === VoiceConnectionStatus.Ready) {
        await geminiLiveVoiceManager.getSession(guildId).ensureConnected();
        return true;
      }

      if (existing) {
        await this.leave(guildId, false);
      }

      const connection = joinVoiceChannel({
        channelId: channel.id,
        guildId: channel.guild.id,
        adapterCreator: createDiscordJSAdapter(channel.guild),
        selfDeaf: false,
        selfMute: false,
        debug: true
      });

      const player = createAudioPlayer({
        behaviors: {
          noSubscriber: NoSubscriberBehavior.Play,
          maxMissedFrames: 250
        }
      });

      const session: GuildVoiceSession = {
        guildId,
        channelId: channel.id,
        channelName: channel.name,
        channel,
        connection,
        player,
        isSpeaking: false,
        lastSpeechEndedAt: 0,
        queue: [],
        joinedAt: Date.now(),
        lastActivityTimestamp: Date.now(),
        lastIcebreakerTimestamp: Date.now()
      };

      this.sessions.set(guildId, session);

      player.on(AudioPlayerStatus.Idle, () => {
        if (session.isSpeaking) {
          session.isSpeaking = false;
          session.lastSpeechEndedAt = Date.now();
          if (session.queue.length > 0) {
            this.processQueue(guildId);
          }
        }
      });

      player.on("error", (error: any) => {
        if (error?.code === "ERR_STREAM_PREMATURE_CLOSE" || error?.message?.includes("Premature close")) {
          return;
        }
        logger.error(`VoiceChatManager: Audio Player error in guild ${guildId}:`, error);
        if (session.isSpeaking) {
          session.isSpeaking = false;
          session.lastSpeechEndedAt = Date.now();
          this.processQueue(guildId);
        }
      });

      player.on("stateChange", (oldState, newState) => {
        logger.info(`[Audio Player] ${channel.name}: ${oldState.status} -> ${newState.status}`);
      });

      connection.on("stateChange", (oldState, newState) => {
        logger.info(`[Voice Connection] ${channel.name}: ${oldState.status} -> ${newState.status}`);
      });

      connection.on("debug", (msg) => {
        logger.info(`[Voice Debug] ${channel.name}: ${msg}`);
      });

      connection.on(VoiceConnectionStatus.Disconnected, async () => {
        try {
          await Promise.race([
            entersState(connection, VoiceConnectionStatus.Signalling, 5000),
            entersState(connection, VoiceConnectionStatus.Connecting, 5000)
          ]);
        } catch (_) {
          this.leave(guildId, false);
        }
      });

      connection.on(VoiceConnectionStatus.Destroyed, () => {
        this.sessions.delete(guildId);
        geminiLiveVoiceManager.closeSession(guildId);
      });

      connection.subscribe(player);

      // Connect Gemini Live in parallel with Discord UDP handshake for instant readiness
      const liveConnectPromise = geminiLiveVoiceManager.getSession(guildId).ensureConnected();

      try {
        try {
          await entersState(connection, VoiceConnectionStatus.Ready, 8_000);
        } catch (_) {
          if (connection.state.status === VoiceConnectionStatus.Signalling) {
            logger.info(`VoiceChatManager: Koneksi tertahan di Signalling, memicu handshake ulang...`);
            connection.rejoin({
              channelId: channel.id,
              selfDeaf: false,
              selfMute: false
            });
          }
          await entersState(connection, VoiceConnectionStatus.Ready, 15_000);
        }

        const liveReady = await liveConnectPromise;
        logger.info(`VoiceChatManager: Maya terhubung di Voice Channel "${channel.name}" (${guildId}) [GeminiLive: ${liveReady ? "READY" : "FAILED"}]`);

        // Attach real-time Gemini Live voice receiver
        voiceReceiverManager.attach(guildId, connection, channel.client);

        // Greet channel members natively via Gemini Live (only if at least 1 human is present)
        if (liveReady) {
          const timeStr = getWibTimeOfDay();
          const humanMembers = Array.from(channel.members.filter((m) => !m.user.bot).values());

          if (humanMembers.length === 1) {
            const solo = humanMembers[0];
            const soloName = solo.displayName || solo.user.username;
            const isAmubhya =
              solo.id === "939847522971709450" ||
              /(amubhya|amubhy|amubh|amub|ambu|\babu\b|mubhya)/i.test(solo.user.username) ||
              /(amubhya|amubhy|amubh|amub|ambu|\babu\b|mubhya)/i.test(solo.displayName);

            const soloPrompt = isAmubhya
              ? `Kamu baru masuk voice call "${channel.name}" (waktu ${timeStr}), di sini cuma ada Amubhya (${soloName}) sendirian. Sapa dia santai dan akrab seperti cewek yang baru join call sama pacarnya — cukup 1 kalimat pendek, jangan lebay dan jangan bilang "hai semua".`
              : `Kamu baru masuk voice call "${channel.name}" (waktu ${timeStr}), di sini cuma ada ${soloName} sendirian. Sapa dia santai dan natural seperti teman biasa yang baru masuk call — cukup 1 kalimat pendek, jangan bilang "hai semua".`;

            this.enqueuePromptTurn(guildId, soloPrompt, `Join Greeting (Solo: ${soloName})`);
          } else if (humanMembers.length > 1) {
            const humanNames = humanMembers
              .map((m) => m.displayName || m.user.username)
              .slice(0, 5);

            this.enqueuePromptTurn(
              guildId,
              `Kamu baru masuk voice call "${channel.name}" (waktu ${timeStr}), di dalam sudah ada ${humanNames.join(", ")}. Sapa mereka santai dan natural seperti cewek biasa yang baru gabung nongkrong di call — cukup 1 kalimat pendek, jangan seperti MC atau host acara.`,
              "Join Greeting"
            );
          }
        }
      } catch (err) {
        logger.warn(`VoiceChatManager: Voice connection in ${channel.name} belum mencapai Ready dalam 20s (Status: ${connection.state.status}).`);
        voiceReceiverManager.attach(guildId, connection, channel.client);
      }

      return true;
    } catch (err) {
      logger.error(`VoiceChatManager: Gagal bergabung di Voice Channel ${channel.name}:`, err);
      return false;
    }
  }

  /**
   * Leave Voice Channel cleanly (with optional Gemini Live goodbye)
   */
  public async leave(guildId: string, speakGoodbye = true): Promise<boolean> {
    const session = this.sessions.get(guildId);
    if (!session) return false;

    const timer = this.emptyChannelTimers.get(guildId);
    if (timer) {
      clearTimeout(timer);
      this.emptyChannelTimers.delete(guildId);
    }

    // Clear queued items so goodbye plays immediately
    for (const item of session.queue) {
      item.resolve?.("");
    }
    session.queue = [];

    if (
      speakGoodbye &&
      session.connection.state.status === VoiceConnectionStatus.Ready &&
      geminiLiveVoiceManager.isAvailable()
    ) {
      try {
        session.player.stop();
        session.isSpeaking = false;

        const liveSession = geminiLiveVoiceManager.getSession(guildId);
        let audioStarted = false;

        const goodbyePromise = new Promise<void>((resolve) => {
          const safetyTimeout = setTimeout(() => {
            cleanup();
            resolve();
          }, 10_000);

          const onStateChange = (oldState: any, newState: any) => {
            if (oldState.status === AudioPlayerStatus.Playing && newState.status === AudioPlayerStatus.Idle) {
              cleanup();
              resolve();
            }
          };

          const cleanup = () => {
            clearTimeout(safetyTimeout);
            session.player.off("stateChange", onStateChange);
          };

          session.player.on("stateChange", onStateChange);

          liveSession.sendTextTurn(
            "Kamu mau keluar dari voice call sekarang. Pamit singkat dan santai aja seperti cewek biasa yang mau cabut dari call (1 kalimat pendek, natural, tidak kaku).",
            {
              onAudioStreamStart: (pcmStream) => {
                audioStarted = true;
                this.playRawPcmStream(guildId, pcmStream).catch(() => {});
              },
              onTurnComplete: () => {
                if (!audioStarted) {
                  cleanup();
                  resolve();
                }
              },
              onError: () => {
                cleanup();
                resolve();
              }
            }
          ).then((sent) => {
            if (!sent) {
              cleanup();
              resolve();
            }
          }).catch(() => {
            cleanup();
            resolve();
          });
        });

        await goodbyePromise;
        await new Promise((r) => setTimeout(r, 350));
      } catch (err) {
        logger.warn("VoiceChatManager: Gagal memutar audio pamit Gemini Live:", err);
      }
    }

    try {
      session.player.stop();
      session.connection.destroy();
    } catch (_) {}

    this.sessions.delete(guildId);
    geminiLiveVoiceManager.closeSession(guildId);
    logger.info(`VoiceChatManager: Maya keluar dari Voice Channel guild ${guildId}`);
    return true;
  }

  /**
   * Interrupt current audio playback (for live barge-in when a user speaks over Maya)
   */
  public interruptPlayback(guildId: string) {
    const session = this.sessions.get(guildId);
    if (!session) return;
    if (session.isSpeaking || session.player.state.status !== AudioPlayerStatus.Idle) {
      session.isSpeaking = false;
      try {
        session.player.stop(true);
      } catch (_) {}
      logger.info(`[GeminiLive] Barge-in: Memotong audio Maya di "${session.channelName}" agar langsung mendengar user.`);
    }
  }

  /**
   * Handle user joining/leaving a voice channel where Maya is present (Gemini Live Greeting & Auto-Disconnect)
   */
  public async handleMemberJoin(oldState: VoiceState, newState: VoiceState) {
    const member = newState.member || oldState.member;
    if (!member || member.user.bot) return;

    const guildId = newState.guild.id || oldState.guild.id;
    const session = this.sessions.get(guildId);
    if (!session || session.connection.state.status !== VoiceConnectionStatus.Ready) return;

    // 1. Check if member left or switched out of Maya's active voice channel
    if (oldState.channelId === session.channelId && newState.channelId !== session.channelId) {
      const remainingHumans = session.channel.members.filter((m) => !m.user.bot);
      if (remainingHumans.size === 0) {
        if (!this.emptyChannelTimers.has(guildId)) {
          logger.info(`VoiceChatManager: Maya sendirian di voice channel "${session.channelName}" (${guildId}). Memulai timer auto-disconnect 2 menit...`);
          const emptyTimer = setTimeout(async () => {
            this.emptyChannelTimers.delete(guildId);
            const currSession = this.sessions.get(guildId);
            if (currSession) {
              const currentHumans = currSession.channel.members.filter((m) => !m.user.bot);
              if (currentHumans.size === 0) {
                logger.info(`VoiceChatManager: Voice Channel "${currSession.channelName}" masih kosong setelah 2 menit. Maya pamit undur diri.`);
                await this.leave(guildId, false);
              }
            }
          }, 120_000);
          this.emptyChannelTimers.set(guildId, emptyTimer);
        }
      }
    }

    // 2. Check if member joined or switched into Maya's active voice channel
    if (newState.channelId === session.channelId && oldState.channelId !== newState.channelId) {
      const emptyTimer = this.emptyChannelTimers.get(guildId);
      if (emptyTimer) {
        clearTimeout(emptyTimer);
        this.emptyChannelTimers.delete(guildId);
        logger.info(`VoiceChatManager: Member kembali bergabung ke Voice Channel "${session.channelName}". Membatalkan timer auto-disconnect.`);
      }

      const now = Date.now();
      const lastGreet = this.userGreetingCooldown.get(member.id) || 0;
      if (now - lastGreet < 60_000) return;

      this.userGreetingCooldown.set(member.id, now);
      session.lastActivityTimestamp = now;

      const name = member.displayName || member.user.username;
      const isAmubhya =
        member.id === "939847522971709450" ||
        /(amubhya|amubhy|amubh|amub|ambu|\babu\b|mubhya)/i.test(member.user.username) ||
        /(amubhya|amubhy|amubh|amub|ambu|\babu\b|mubhya)/i.test(member.displayName);

      const timeStr = getWibTimeOfDay();
      const prompt = isAmubhya
        ? `Amubhya ("${name}") baru masuk ke voice call (waktu ${timeStr}). Sapa dia dengan santai, hangat, dan akrab seperti cewek ke pacarnya di call — cukup 1 kalimat pendek yang natural, tidak lebay dan jangan panggil "sayangku/cintaku".`
        : `Temanmu "${name}" baru masuk ke voice call (waktu ${timeStr}). Sapa namanya dengan santai dan akrab seperti teman biasa, cukup 1 kalimat pendek yang natural.`;

      logger.info(`VoiceChatManager: [GeminiLive] Menyapa member baru masuk: ${name}`);
      setTimeout(() => {
        this.enqueuePromptTurn(guildId, prompt, `Member Join: ${name}`);
      }, 450);
    }
  }

  /**
   * Start background scheduler to detect prolonged silence and break the ice via Gemini Live
   */
  private startIcebreakerScheduler() {
    if (this.icebreakerTimer) return;
    this.icebreakerTimer = setInterval(() => {
      this.checkAllSessionsForIcebreaker();
    }, 30_000);
  }

  private async checkAllSessionsForIcebreaker() {
    const now = Date.now();

    for (const [guildId, session] of this.sessions.entries()) {
      if (
        session.connection.state.status !== VoiceConnectionStatus.Ready ||
        session.isSpeaking ||
        session.queue.length > 0
      ) {
        continue;
      }

      if (
        session.player.state.status === AudioPlayerStatus.Playing ||
        session.player.state.status === AudioPlayerStatus.Buffering
      ) {
        continue;
      }

      const channel = session.channel;
      if (!channel) continue;

      const eligibleMembers = channel.members.filter((m) => {
        if (m.user.bot) return false;
        const voice = m.voice;
        const isMuted = Boolean(voice.mute || voice.selfMute);
        const isDeafened = Boolean(voice.deaf || voice.selfDeaf);
        return !isMuted && !isDeafened;
      });

      if (eligibleMembers.size === 0) continue;

      const silenceDuration = now - session.lastActivityTimestamp;
      if (silenceDuration < 180_000) continue;

      const icebreakerCooldown = now - session.lastIcebreakerTimestamp;
      if (icebreakerCooldown < 360_000) continue;

      session.lastIcebreakerTimestamp = now;
      session.lastActivityTimestamp = now;

      const timeStr = getWibTimeOfDay();
      const memberNames = eligibleMembers
        .map((m) => m.displayName || m.user.username)
        .slice(0, 4)
        .join(", ");

      logger.info(`VoiceChatManager: [GeminiLive] Suasana hening di "${session.channelName}". Memicu icebreaker live...`);
      this.enqueuePromptTurn(
        guildId,
        `Voice call lagi hening banget (waktu ${timeStr}), di sini ada ${memberNames}. Celetuk 1 kalimat pendek yang santai dan natural seperti teman biasa yang iseng mecahin sepi — jangan lebay dan jangan terdengar seperti MC.`,
        "Icebreaker"
      );
    }
  }

  /**
   * Speak / narrate specific text in voice channel using Maya's Gemini Live voice
   * (Used by /voice say, Truth or Dare, Werewolf, D&D, Dashboard, etc.)
   */
  public async speak(guildId: string, text: string): Promise<boolean> {
    const session = this.sessions.get(guildId);
    if (!session) return false;

    session.lastActivityTimestamp = Date.now();

    const cleanedText = text
      .replace(/[*_~`#>]/g, "")
      .replace(/<@!?\d+>/g, "kamu")
      .replace(/https?:\/\/\S+/g, "")
      .replace(/\s+/g, " ")
      .trim();

    if (!cleanedText) return false;

    let textToSpeak = cleanedText;
    if (isAmubhyaInsult(cleanedText)) {
      const defensiveReplies = [
        "Eh jangan sembarangan dong, Amubhya itu orangnya keren tahu.",
        "Apaan sih, jangan jelek-jelekin Amubhya dong, dia itu baik banget tahu.",
        "Hush, sembarangan aja kalau ngomongin Amubhya."
      ];
      textToSpeak = defensiveReplies[Math.floor(Math.random() * defensiveReplies.length)];
      logger.info(`VoiceChatManager: Mencegah penghinaan terhadap Amubhya. Mengubah ucapan menjadi: "${textToSpeak}"`);
    }

    this.enqueuePromptTurn(
      guildId,
      `[NARASI] Ucapkan kalimat berikut secara langsung dengan suara natural dan ekspresif dalam bahasa Indonesia, tanpa menambahkan pengantar atau komentar tambahan: "${textToSpeak}"`,
      `Speak: ${textToSpeak.slice(0, 60)}`
    );
    return true;
  }

  /**
   * Ask Maya a question via /voice ask — answered & spoken directly by Gemini Live
   */
  public async askVoice(
    guildId: string,
    user: User,
    question: string
  ): Promise<string> {
    const session = this.sessions.get(guildId);
    if (!session) {
      return "Maya belum terhubung ke Voice Channel.";
    }

    const username = user.displayName || user.username;
    session.lastActivityTimestamp = Date.now();

    const isAmubhya =
      user.id === "939847522971709450" ||
      /(amubhya|amubhy|amubh|amub|ambu|\babu\b|mubhya)/i.test(user.username);

    let targetContext = "";
    const isAskingWhereabouts = /(kemana|ke\s+mana|di\s+mana|dimana|lagi\s+apa|sedang\s+apa|ada\s+gak|online\s+gak|lagi\s+ngapain|nyari|nyariin)\b/i.test(question);
    if (isAskingWhereabouts && session.channel?.guild) {
      const guild = session.channel.guild;
      const words = question.split(/\s+/);
      for (const w of words) {
        const cleanW = w.replace(/[^a-zA-Z0-9]/g, "").toLowerCase();
        if (cleanW.length >= 3) {
          const matchMember = guild.members.cache.find(
            (m) =>
              m.displayName.toLowerCase().includes(cleanW) ||
              m.user.username.toLowerCase().includes(cleanW)
          );
          if (matchMember && matchMember.id !== user.id && matchMember.id !== guild.client.user?.id) {
            const inVoice = matchMember.voice?.channel
              ? `sedang di Voice Channel "${matchMember.voice.channel.name}"`
              : "sedang tidak ada di Voice Channel manapun";
            targetContext = ` [Info Live Server: Member "${matchMember.displayName}" ${inVoice}]`;
            break;
          }
        }
      }
    }

    const speakerTag = isAmubhya
      ? `${username} (Amubhya, pacarmu)`
      : username;

    const prompt = `${speakerTag} bilang ke kamu di voice call: "${question}"${targetContext}. Jawab santai dan natural seperti cewek biasa yang lagi ngobrol di call (singkat saja kalau ringan, dan tidak perlu selalu bertanya balik).`;

    const transcript = await new Promise<string>((resolve) => {
      this.enqueuePromptTurn(guildId, prompt, `AskVoice (${username})`, resolve);
    });

    return transcript || "Maya sudah menjawab langsung di Voice Channel!";
  }

  private enqueuePromptTurn(
    guildId: string,
    prompt: string,
    label: string,
    resolve?: (transcript: string) => void
  ) {
    const session = this.sessions.get(guildId);
    if (!session) {
      resolve?.("");
      return;
    }

    session.queue.push({ prompt, label, resolve });
    this.processQueue(guildId);
  }

  /**
   * Sequentially process queued Gemini Live voice turns
   */
  private async processQueue(guildId: string) {
    const session = this.sessions.get(guildId);
    if (!session || session.isSpeaking || session.queue.length === 0) return;

    if (session.connection.state.status !== VoiceConnectionStatus.Ready) {
      try {
        await entersState(session.connection, VoiceConnectionStatus.Ready, 15_000);
      } catch (_) {
        logger.warn(`VoiceChatManager: Voice Connection belum Ready (status: ${session.connection.state.status}).`);
        return;
      }
    }

    const item = session.queue.shift();
    if (!item) return;

    session.isSpeaking = true;
    session.lastActivityTimestamp = Date.now();

    const liveSession = geminiLiveVoiceManager.getSession(guildId);
    let audioStarted = false;
    let resolved = false;

    const finishResolve = (text: string) => {
      if (resolved) return;
      resolved = true;
      item.resolve?.(text);
    };

    const sent = await liveSession.sendTextTurn(item.prompt, {
      onAudioStreamStart: (pcmStream) => {
        audioStarted = true;
        this.playRawPcmStream(guildId, pcmStream).catch(() => {
          session.isSpeaking = false;
          this.processQueue(guildId);
        });
      },
      onTurnComplete: (fullTranscript) => {
        finishResolve(fullTranscript);
        if (!audioStarted) {
          session.isSpeaking = false;
          this.processQueue(guildId);
        }
      },
      onInterrupted: () => {
        finishResolve("");
      },
      onError: (err) => {
        logger.error(`[GeminiLive] Error pada giliran "${item.label}":`, err.message);
        finishResolve("");
        session.isSpeaking = false;
        this.processQueue(guildId);
      }
    });

    if (!sent) {
      logger.error(`[GeminiLive] Gagal mengirim giliran "${item.label}" karena sesi Live tidak tersedia.`);
      finishResolve("");
      session.isSpeaking = false;
      this.processQueue(guildId);
    }
  }

  /**
   * Play a live 48kHz Stereo PCM audio stream directly from Gemini Live
   */
  public async playRawPcmStream(guildId: string, pcm48kStereoStream: Readable): Promise<boolean> {
    const session = this.sessions.get(guildId);
    if (!session) return false;

    if (session.connection.state.status !== VoiceConnectionStatus.Ready) {
      try {
        await entersState(session.connection, VoiceConnectionStatus.Ready, 15_000);
      } catch (_) {
        return false;
      }
    }

    session.lastActivityTimestamp = Date.now();
    session.isSpeaking = true;

    try {
      const resource = createAudioResource(pcm48kStereoStream, {
        inputType: StreamType.Raw,
        inlineVolume: false,
        silencePaddingFrames: 5
      });
      session.player.play(resource);
      logger.info(`[GeminiLive] Memutar audio stream langsung di Voice Channel "${session.channelName}"`);
      return true;
    } catch (err) {
      logger.error(`[GeminiLive] Gagal memutar raw PCM stream:`, err);
      session.isSpeaking = false;
      return false;
    }
  }
}

export const voiceChatManager = VoiceChatManager.getInstance();
