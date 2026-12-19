import {
  VoiceConnection,
  EndBehaviorType
} from "@discordjs/voice";
import { Client, User } from "discord.js";
import prism from "prism-media";
import { voiceChatManager } from "./voiceChatManager";
import { geminiLiveVoiceManager, LiveAudioStreamHandle, LiveToolCall } from "./geminiLiveVoice";
import { tempVoiceManager } from "./tempVoiceManager";
import { todManager } from "./todManager";
import { werewolfManager } from "./werewolfManager";
import { dndManager } from "./dndManager";
import { logger } from "../utils/logger";

// Minimum speech threshold before opening/forwarding a live stream (0.4s at 48kHz stereo 16-bit PCM)
const MIN_SPEECH_BYTES = 76_800;
// Minimum RMS volume to treat audio as real human speech (filters out silent open-mic / fan hum / quiet echo)
const MIN_SPEECH_RMS = 450;
// Cooldown after Maya finishes speaking so trailing speaker echo doesn't re-trigger her
const ECHO_COOLDOWN_MS = 650;

function computePcmRms(pcm: Buffer): number {
  const sampleCount = Math.floor(pcm.length / 2);
  if (sampleCount === 0) return 0;
  let sumSq = 0;
  // Sample every 4th sample for fast RMS estimation
  let sampled = 0;
  for (let i = 0; i < sampleCount; i += 4) {
    const s = pcm.readInt16LE(i * 2);
    sumSq += s * s;
    sampled++;
  }
  return sampled > 0 ? Math.sqrt(sumSq / sampled) : 0;
}

export class VoiceReceiverManager {
  private static instance: VoiceReceiverManager;
  private activeSpeakerPerGuild = new Map<string, string>(); // guildId -> userId currently streaming
  private attachedConnections = new WeakSet<VoiceConnection>();

  private constructor() {}

  public static getInstance(): VoiceReceiverManager {
    if (!VoiceReceiverManager.instance) {
      VoiceReceiverManager.instance = new VoiceReceiverManager();
    }
    return VoiceReceiverManager.instance;
  }

  private isAmubhyaUser(user: User, displayName?: string): boolean {
    return (
      user.id === "939847522971709450" ||
      /(amubhya|amubhy|amubh|amub|ambu|\babu\b|mubhya)/i.test(user.username) ||
      (displayName ? /(amubhya|amubhy|amubh|amub|ambu|\babu\b|mubhya)/i.test(displayName) : false)
    );
  }

  private async handleLiveToolCall(guildId: string, user: User, call: LiveToolCall): Promise<Record<string, any>> {
    logger.info(`[GeminiLive] Tool call diterima dari ${user.username}: ${call.name}`, call.args);

    const session = voiceChatManager.getSession(guildId);
    const guild = session?.channel?.guild;

    if (call.name === "leave_voice") {
      setTimeout(() => {
        voiceChatManager.leave(guildId, true).catch(() => {});
      }, 200);
      return { ok: true, message: "Maya akan pamit dan keluar dari voice channel." };
    }

    if (call.name === "create_temp_voice") {
      if (!guild) return { ok: false, error: "Guild tidak ditemukan." };
      const member = guild.members.cache.get(user.id) || await guild.members.fetch(user.id).catch(() => null);
      if (!member) return { ok: false, error: "Member tidak ditemukan." };

      const { channel, moved } = await tempVoiceManager.createTempVoice(guild, member, {
        name: typeof call.args?.name === "string" ? call.args.name : undefined,
        userLimit: typeof call.args?.userLimit === "number" ? call.args.userLimit : 0,
        isPrivate: Boolean(call.args?.isPrivate)
      });

      return {
        ok: true,
        channelName: channel.name,
        moved,
        message: `Temporary voice channel "${channel.name}" berhasil dibuat${moved ? " dan user sudah dipindahkan ke sana" : ""}.`
      };
    }

    if (call.name === "start_game") {
      const game = String(call.args?.game || "").toLowerCase();
      if (game === "tod") {
        if (todManager.getSession(guildId)) {
          return { ok: true, message: "Sesi Truth or Dare sudah berjalan." };
        }
        await todManager.startSessionFromVoice(guildId, user);
        return { ok: true, message: "Sesi Truth or Dare berhasil dimulai." };
      }
      if (game === "werewolf") {
        if (werewolfManager.getSession(guildId)) {
          return { ok: true, message: "Lobby Werewolf sudah dibuka." };
        }
        await werewolfManager.startLobbyFromVoice(guildId, user);
        return { ok: true, message: "Lobby Werewolf berhasil dibuka." };
      }
      if (game === "dnd") {
        if (dndManager.getSession(guildId)) {
          return { ok: true, message: "Sesi D&D sudah aktif." };
        }
        await dndManager.startFromVoice(guildId, user);
        return { ok: true, message: "Petualangan D&D berhasil dimulai." };
      }
      return { ok: false, error: `Game tidak dikenal: ${game}` };
    }

    if (call.name === "tod_action") {
      const todSession = todManager.getSession(guildId);
      if (!todSession) {
        return { ok: false, error: "Belum ada sesi Truth or Dare yang aktif." };
      }
      const action = String(call.args?.action || "").toLowerCase();
      if (action === "spin") {
        await todManager.spinBottle(guildId, user);
        return { ok: true, message: "Botol Truth or Dare diputar." };
      }
      if (action === "truth") {
        await todManager.chooseType(guildId, "truth", user);
        return { ok: true, message: "Pemain memilih Truth." };
      }
      if (action === "dare") {
        await todManager.chooseType(guildId, "dare", user);
        return { ok: true, message: "Pemain memilih Dare." };
      }
      if (action === "complete") {
        await todManager.completeTurn(guildId, user);
        return { ok: true, message: "Giliran Truth or Dare ditandai selesai." };
      }
      if (action === "stop") {
        todManager.endSession(guildId);
        return { ok: true, message: "Sesi Truth or Dare dihentikan." };
      }
      return { ok: false, error: `Aksi Truth or Dare tidak dikenal: ${action}` };
    }

    if (call.name === "stop_game") {
      const game = String(call.args?.game || "").toLowerCase();
      if (game === "tod") {
        todManager.endSession(guildId);
        return { ok: true, message: "Sesi Truth or Dare dihentikan." };
      }
      if (game === "werewolf") {
        werewolfManager.endGame(guildId);
        return { ok: true, message: "Sesi Werewolf dihentikan." };
      }
      if (game === "dnd") {
        dndManager.endSession(guildId);
        return { ok: true, message: "Sesi D&D dihentikan." };
      }
      return { ok: false, error: `Game tidak dikenal: ${game}` };
    }

    if (call.name === "roll_dice") {
      const diceType = String(call.args?.dice || "d20");
      const res = dndManager.rollDice(diceType);
      return {
        ok: true,
        dice: diceType.toUpperCase(),
        roll: res.roll,
        note: diceType.toLowerCase() === "d20"
          ? (res.roll === 20 ? "Natural 20! Critical hit sempurna!" : res.roll === 1 ? "Natural 1! Critical fail!" : "")
          : ""
      };
    }

    if (call.name === "check_member_voice") {
      if (!guild) return { ok: false, error: "Guild tidak ditemukan." };
      const query = String(call.args?.memberName || "").trim().toLowerCase();
      if (!query) return { ok: false, error: "Nama member kosong." };

      const matchMember = guild.members.cache.find(
        (m) =>
          !m.user.bot &&
          (m.displayName.toLowerCase().includes(query) || m.user.username.toLowerCase().includes(query))
      );

      if (!matchMember) {
        return { ok: true, found: false, message: `Member "${query}" tidak ditemukan di cache server.` };
      }

      const inVoice = matchMember.voice?.channel
        ? `sedang berada di Voice Channel "${matchMember.voice.channel.name}"`
        : "sedang tidak berada di Voice Channel manapun";

      return {
        ok: true,
        found: true,
        memberName: matchMember.displayName,
        status: inVoice
      };
    }

    return { ok: false, error: `Unknown tool: ${call.name}` };
  }

  /**
   * Attach pure real-time Gemini Live voice listener to a guild voice connection
   */
  public attach(guildId: string, connection: VoiceConnection, client: Client) {
    if (this.attachedConnections.has(connection)) return;
    this.attachedConnections.add(connection);

    const receiver = connection.receiver;

    receiver.speaking.on("start", async (userId) => {
      const session = voiceChatManager.getSession(guildId);
      if (!session) return;
      session.lastActivityTimestamp = Date.now();

      if (!geminiLiveVoiceManager.isAvailable()) return;

      // Do not listen while Maya is speaking, right after she finished (echo tail), or while Gemini Live is generating a reply
      if (session.isSpeaking) return;
      if (Date.now() - session.lastSpeechEndedAt < ECHO_COOLDOWN_MS) return;
      if (geminiLiveVoiceManager.getSession(guildId).isBusy()) return;

      // Prevent overlapping raw PCM streams from multiple simultaneous speakers in the same guild
      if (this.activeSpeakerPerGuild.has(guildId)) return;

      const user = client.users.cache.get(userId) || await client.users.fetch(userId).catch(() => null);
      if (!user || user.bot) return;

      this.activeSpeakerPerGuild.set(guildId, userId);

      const guildMember = session.channel?.guild?.members.cache.get(userId);
      const displayName = guildMember?.displayName || user.displayName || user.username;
      const isAmubhya = this.isAmubhyaUser(user, displayName);
      const humanCount = session.channel.members.filter((m) => !m.user.bot).size;

      try {
        const opusStream = receiver.subscribe(userId, {
          end: {
            behavior: EndBehaviorType.AfterSilence,
            duration: 1100
          }
        });

        const decoder = new prism.opus.Decoder({
          rate: 48000,
          channels: 2,
          frameSize: 960
        });

        let pendingChunks: Buffer[] = [];
        let bufferedBytes = 0;
        let streamOpening = false;
        let streamEnded = false;
        let discarded = false;
        let liveHandle: LiveAudioStreamHandle | null = null;

        const releaseSpeaker = () => {
          if (this.activeSpeakerPerGuild.get(guildId) === userId) {
            this.activeSpeakerPerGuild.delete(guildId);
          }
        };

        const openLiveStream = async () => {
          if (streamOpening || liveHandle || discarded) return;

          // Re-check guards right before opening Live stream
          const liveSession = geminiLiveVoiceManager.getSession(guildId);
          if (session.isSpeaking || Date.now() - session.lastSpeechEndedAt < ECHO_COOLDOWN_MS || liveSession.isBusy()) {
            discarded = true;
            pendingChunks = [];
            return;
          }

          // Check RMS loudness of pre-buffer to filter out background noise / mic static
          const preBuf = Buffer.concat(pendingChunks);
          const rms = computePcmRms(preBuf);
          if (rms < MIN_SPEECH_RMS) {
            // Keep rolling window of latest audio in case user starts talking loudly shortly after mic opens
            pendingChunks = [preBuf.subarray(Math.max(0, preBuf.length - 19_200))];
            bufferedBytes = pendingChunks[0].length;
            return;
          }

          streamOpening = true;
          logger.info(`[GeminiLive] Streaming suara real-time dari ${displayName} (${guildId}, rms: ${Math.round(rms)})...`);

          const handle = await liveSession.beginAudioStream(displayName, isAmubhya, humanCount, {
            onAudioStreamStart: (pcmStream) => {
              voiceChatManager.playRawPcmStream(guildId, pcmStream).catch(() => {});
            },
            onToolCall: (call) => this.handleLiveToolCall(guildId, user, call),
            onInterrupted: () => {
              voiceChatManager.interruptPlayback(guildId);
            },
            onError: (err) => {
              logger.warn(`[GeminiLive] Stream error untuk ${displayName}: ${err.message}`);
            }
          });

          if (!handle) {
            pendingChunks = [];
            return;
          }

          liveHandle = handle;

          // Flush audio buffered before WebSocket handle became ready
          if (pendingChunks.length > 0) {
            handle.sendPcm48kStereo(Buffer.concat(pendingChunks));
            pendingChunks = [];
          }

          // If user already finished talking while opening, signal end immediately
          if (streamEnded) {
            handle.endStream();
          }
        };

        opusStream.pipe(decoder);

        decoder.on("data", (chunk: Buffer) => {
          session.lastActivityTimestamp = Date.now();
          if (discarded) return;

          if (liveHandle) {
            liveHandle.sendPcm48kStereo(chunk);
            return;
          }

          pendingChunks.push(chunk);
          bufferedBytes += chunk.length;

          // Only open once sustained speech (> 0.4s) passes RMS gate
          if (bufferedBytes >= MIN_SPEECH_BYTES && !streamOpening) {
            openLiveStream().catch((err) => {
              logger.error(`[GeminiLive] Gagal membuka live audio stream:`, err);
            });
          }
        });

        decoder.on("end", () => {
          streamEnded = true;
          session.lastActivityTimestamp = Date.now();
          releaseSpeaker();

          if (discarded || !streamOpening) {
            pendingChunks = [];
            return;
          }

          if (liveHandle) {
            liveHandle.endStream();
          }
        });

        decoder.on("error", (err) => {
          streamEnded = true;
          releaseSpeaker();
          liveHandle?.abort();
          logger.error(`VoiceReceiverManager: Decoder error for user ${userId}:`, err);
        });

        opusStream.on("error", (err) => {
          streamEnded = true;
          releaseSpeaker();
          liveHandle?.abort();
          logger.error(`VoiceReceiverManager: OpusStream error for user ${userId}:`, err);
        });
      } catch (err) {
        if (this.activeSpeakerPerGuild.get(guildId) === userId) {
          this.activeSpeakerPerGuild.delete(guildId);
        }
        logger.error(`VoiceReceiverManager: Error subscribing to user ${userId}:`, err);
      }
    });
  }
}

export const voiceReceiverManager = VoiceReceiverManager.getInstance();
