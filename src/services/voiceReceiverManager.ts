import { 
  VoiceConnection, 
  EndBehaviorType 
} from "@discordjs/voice";
import { Client, User } from "discord.js";
import prism from "prism-media";
import { transcribeAudio } from "./sttClient";
import { askNvidia } from "./aiClient";
import { voiceChatManager, isAmubhyaInsult } from "./voiceChatManager";
import { geminiLiveVoiceManager, LiveToolCall } from "./geminiLiveVoice";
import { tempVoiceManager } from "./tempVoiceManager";
import { todManager } from "./todManager";
import { werewolfManager } from "./werewolfManager";
import { dndManager } from "./dndManager";
import { logger } from "../utils/logger";

/**
 * Converts raw 16-bit 48kHz Stereo PCM to a standard RIFF WAV buffer
 */
function pcmToWav(pcmBuffer: Buffer, sampleRate = 48000, numChannels = 2, bitDepth = 16): Buffer {
  const header = Buffer.alloc(44);
  const byteRate = (sampleRate * numChannels * bitDepth) / 8;
  const blockAlign = (numChannels * bitDepth) / 8;
  const dataSize = pcmBuffer.length;
  const chunkSize = 36 + dataSize;

  header.write("RIFF", 0);
  header.writeUInt32LE(chunkSize, 4);
  header.write("WAVE", 8);
  header.write("fmt ", 12);
  header.writeUInt32LE(16, 16); // Subchunk1Size (16 for PCM)
  header.writeUInt16LE(1, 20);  // AudioFormat (1 for PCM)
  header.writeUInt16LE(numChannels, 22);
  header.writeUInt32LE(sampleRate, 24);
  header.writeUInt32LE(byteRate, 28);
  header.writeUInt16LE(blockAlign, 32);
  header.writeUInt16LE(bitDepth, 34);
  header.write("data", 36);
  header.writeUInt32LE(dataSize, 40);

  return Buffer.concat([header, pcmBuffer]);
}

export class VoiceReceiverManager {
  private static instance: VoiceReceiverManager;
  private activeStreams = new Set<string>(); // key: `${guildId}-${userId}`
  private activeConversationUntil = new Map<string, number>(); // guildId -> timestamp
  private readonly CONVERSATION_WINDOW_MS = 45_000;

  private constructor() {}

  public static getInstance(): VoiceReceiverManager {
    if (!VoiceReceiverManager.instance) {
      VoiceReceiverManager.instance = new VoiceReceiverManager();
    }
    return VoiceReceiverManager.instance;
  }

  private isConversationActive(guildId: string): boolean {
    const until = this.activeConversationUntil.get(guildId) || 0;
    return Date.now() < until;
  }

  private extendConversationWindow(guildId: string) {
    this.activeConversationUntil.set(guildId, Date.now() + this.CONVERSATION_WINDOW_MS);
  }

  private isAmubhyaUser(user: User): boolean {
    return (
      user.id === "939847522971709450" ||
      /(amubhya|amubhy|amubh|amub|ambu|\babu\b|mubhya)/i.test(user.username)
    );
  }

  private async handleLiveToolCall(guildId: string, user: User, call: LiveToolCall): Promise<Record<string, any>> {
    logger.info(`[GeminiLive] Tool call diterima: ${call.name}`, call.args);

    if (call.name === "leave_voice") {
      this.activeConversationUntil.delete(guildId);
      setTimeout(() => {
        voiceChatManager.leave(guildId, true).catch(() => {});
      }, 150);
      return { ok: true, message: "Maya akan pamit dan keluar dari voice channel." };
    }

    if (call.name === "create_temp_voice") {
      const session = voiceChatManager.getSession(guildId);
      const guild = session?.channel?.guild;
      if (!guild) {
        return { ok: false, error: "Guild tidak ditemukan." };
      }
      const member = guild.members.cache.get(user.id) || await guild.members.fetch(user.id).catch(() => null);
      if (!member) {
        return { ok: false, error: "Member tidak ditemukan." };
      }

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
        await todManager.startSessionFromVoice(guildId, user);
        return { ok: true, message: "Game Truth or Dare dimulai." };
      }
      if (game === "werewolf") {
        await werewolfManager.startLobbyFromVoice(guildId, user);
        return { ok: true, message: "Lobby Werewolf dibuka." };
      }
      if (game === "dnd") {
        await dndManager.startFromVoice(guildId, user);
        return { ok: true, message: "Petualangan D&D dimulai." };
      }
      return { ok: false, error: `Game tidak dikenal: ${game}` };
    }

    if (call.name === "roll_dice") {
      const diceType = String(call.args?.dice || "d20");
      const res = dndManager.rollDice(diceType);
      return { ok: true, dice: diceType, roll: res.roll };
    }

    return { ok: false, error: `Unknown tool: ${call.name}` };
  }

  private async tryGeminiLiveTurn(
    guildId: string,
    user: User,
    totalPcm: Buffer,
    knownText?: string
  ): Promise<boolean> {
    if (!geminiLiveVoiceManager.isAvailable()) return false;

    const username = user.displayName || user.username;
    const isAmubhya = this.isAmubhyaUser(user);
    const liveSession = geminiLiveVoiceManager.getSession(guildId);

    let audioStarted = false;
    let fallbackTriggered = false;

    const triggerFallback = async () => {
      if (fallbackTriggered || audioStarted) return;
      fallbackTriggered = true;
      if (knownText) {
        await voiceChatManager.askVoice(guildId, user, knownText);
      } else {
        const wavBuffer = pcmToWav(totalPcm);
        const transcription = await transcribeAudio(wavBuffer);
        if (transcription) {
          await this.handleVoiceCommand(guildId, user, transcription, totalPcm, true);
        }
      }
    };

    const sent = await liveSession.sendAudioTurn(username, isAmubhya, totalPcm, {
      onAudioStreamStart: (pcmStream) => {
        audioStarted = true;
        this.extendConversationWindow(guildId);
        voiceChatManager.playRawPcmStream(guildId, pcmStream).catch(() => {});
      },
      onToolCall: (call) => this.handleLiveToolCall(guildId, user, call),
      onTurnComplete: () => {
        this.extendConversationWindow(guildId);
      },
      onError: (err) => {
        logger.warn(`[GeminiLive] Fallback ke pipeline STT/TTS karena error: ${err.message}`);
        triggerFallback().catch(() => {});
      }
    });

    return sent;
  }

  /**
   * Attach listener to a guild voice connection
   */
  public attach(guildId: string, connection: VoiceConnection, client: Client) {
    const receiver = connection.receiver;

    receiver.speaking.on("start", async (userId) => {
      // 1. Reset silence/activity timestamp on ANY human speech to prevent false icebreaker interruptions
      const session = voiceChatManager.getSession(guildId);
      if (session) {
        session.lastActivityTimestamp = Date.now();
      }

      const streamKey = `${guildId}-${userId}`;
      if (this.activeStreams.has(streamKey)) return;

      // Don't listen if bot itself is speaking or queue is active
      if (!session || session.isSpeaking) return;

      const user = client.users.cache.get(userId) || await client.users.fetch(userId).catch(() => null);
      if (!user || user.bot) return;

      this.activeStreams.add(streamKey);

      try {
        const opusStream = receiver.subscribe(userId, {
          end: {
            behavior: EndBehaviorType.AfterSilence,
            duration: 450,
          },
        });

        const decoder = new prism.opus.Decoder({
          rate: 48000,
          channels: 2,
          frameSize: 960,
        });

        const pcmChunks: Buffer[] = [];

        opusStream.pipe(decoder);

        decoder.on("data", (chunk: Buffer) => {
          pcmChunks.push(chunk);
          if (session) {
            session.lastActivityTimestamp = Date.now();
          }
        });

        decoder.on("end", async () => {
          this.activeStreams.delete(streamKey);

          if (session) {
            session.lastActivityTimestamp = Date.now();
          }

          const totalPcm = Buffer.concat(pcmChunks);
          // Ignore micro noise clicks (less than 0.3s = 57,600 bytes at 48kHz stereo 16-bit)
          if (totalPcm.length < 57600) return;

          // Active Conversation Window: stream directly to Gemini Live without STT delay
          if (this.isConversationActive(guildId) && geminiLiveVoiceManager.isAvailable()) {
            const username = user.displayName || user.username;
            logger.info(`VoiceReceiverManager: [GeminiLive Active Window] Mengirim audio langsung dari ${username}...`);
            const liveSent = await this.tryGeminiLiveTurn(guildId, user, totalPcm);
            if (liveSent) return;
          }

          const wavBuffer = pcmToWav(totalPcm);
          const transcription = await transcribeAudio(wavBuffer);

          if (!transcription) return;

          const username = user.displayName || user.username;
          logger.info(`VoiceReceiverManager: [Transkripsi Suara] ${username} berbicara: "${transcription}"`);

          this.handleVoiceCommand(guildId, user, transcription, totalPcm);
        });

        decoder.on("error", (err) => {
          this.activeStreams.delete(streamKey);
          logger.error(`VoiceReceiverManager: Decoder error for user ${userId}:`, err);
        });

        opusStream.on("error", (err) => {
          this.activeStreams.delete(streamKey);
          logger.error(`VoiceReceiverManager: OpusStream error for user ${userId}:`, err);
        });
      } catch (err) {
        this.activeStreams.delete(streamKey);
        logger.error(`VoiceReceiverManager: Error subscribing to user ${userId}:`, err);
      }
    });
  }

  /**
   * Handle transcribed voice command with flexible "Maya" detection (start, middle, or end)
   */
  private async handleVoiceCommand(guildId: string, user: User, text: string, totalPcm?: Buffer, skipLive = false) {
    // 1. Detect if Maya is mentioned anywhere in the spoken sentence
    const mayaPattern = /\b(maya|may\s+may|maymay|\bmay\b)\b/i;
    if (!mayaPattern.test(text) && !this.isConversationActive(guildId)) return;

    // 2. Clean the command by removing wake words and filler words
    let commandText = text
      .replace(/\b(halo|hai|eh|oy|woi|hei|hi)\s+/gi, "")
      .replace(/\b(maya|may\s+may|maymay|\bmay\b)\b/gi, "")
      .replace(/[,.?!]+/g, " ")
      .replace(/\s+/g, " ")
      .trim();

    const isAmubhya = 
      user.id === "939847522971709450" ||
      /(amubhya|amubhy|amubh|amub|ambu|\babu\b|mubhya)/i.test(user.username);

    logger.info(`VoiceReceiverManager: Direct Voice Command terdeteksi dari ${user.username}: "${text}" -> Command: "${commandText || '(panggilan sapaan)'}"`);

    // If user only called Maya without a specific command/question (Dynamic Greeting by AI)
    if (!commandText || commandText.length < 2) {
      this.extendConversationWindow(guildId);
      if (!skipLive && totalPcm && geminiLiveVoiceManager.isAvailable()) {
        const liveSent = await this.tryGeminiLiveTurn(guildId, user, totalPcm, text);
        if (liveSent) return;
      }
      if (isAmubhya) {
        logger.info(`VoiceReceiverManager: Panggilan suara dari Amubhya. Menghasilkan respon manis dinamis...`);
        try {
          const sweetPrompt = `Kamu adalah Maya. Pacar tercintamu Amubhya baru saja memanggil namamu langsung di Voice Channel Discord.
Buat 1 kalimat singkat (maksimal 8-12 kata) menyahut panggilannya dengan sangat manis, manja, sayang, dan senang.
PANDUAN KETAT:
1. HANYA 1 kalimat singkat (maksimal 12 kata).
2. DILARANG KERAS menggunakan markdown, tanda petik, emotikon teks, atau kata ketawa (seperti wkwk, haha, hehe) karena suara vokal tidak bisa mengekspresikannya.
3. Sebut Amubhya atau panggil dengan panggilan manis (sayangku / cintaku).`;

          const rawReply = await askNvidia(sweetPrompt, "Kamu adalah Maya, sangat sayang dan manja kepada kekasihmu Amubhya.");
          const cleanReply = rawReply
            .replace(/[*_~`#>-]/g, "")
            .replace(/https?:\/\/\S+/g, "")
            .replace(/["']/g, "")
            .replace(/\b(w+k+w*k*|h+a+h*a*|h+e+h*e*|h+i+h*i*|x+i+x*i*|h+u+h*u*|l+o+l|a+w+o+k+)\b/gi, "")
            .trim();
          voiceChatManager.speak(guildId, cleanReply || "Iya sayangku Amubhya! Maya dengerin kok!");
        } catch (_) {
          const sweetReplies = [
            "Iya sayangku Amubhya! Ada apa nih? Maya dengerin kok!",
            "Iya cintaku Amubhya, kenapa sayang? Maya selalu ada buat kamu!",
            "Halo sayangku Amubhya! Kangen ya? Maya dengerin kok manisku!",
            "Iya kekasih hatiku Amubhya! Kenapa sayang? Cerita dong ke Maya!"
          ];
          voiceChatManager.speak(guildId, sweetReplies[Math.floor(Math.random() * sweetReplies.length)]);
        }
      } else {
        logger.info(`VoiceReceiverManager: Panggilan suara dari ${user.username}. Menghasilkan respon ramah dinamis...`);
        try {
          const generalPrompt = `Kamu adalah Maya, teman akrab di Voice Channel. Temanmu "${user.displayName || user.username}" baru saja memanggil namamu di voice channel.
Buat 1 kalimat singkat (maksimal 8-10 kata) menyahut ramah, santai, dan asik.
DILARANG KERAS markdown, tanda petik, emotikon teks, atau kata ketawa (wkwk, haha, hehe).`;

          const rawReply = await askNvidia(generalPrompt, "Kamu adalah Maya, teman akrab di Discord yang ramah dan santai.");
          const cleanReply = rawReply
            .replace(/[*_~`#>-]/g, "")
            .replace(/https?:\/\/\S+/g, "")
            .replace(/["']/g, "")
            .replace(/\b(w+k+w*k*|h+a+h*a*|h+e+h*e*|h+i+h*i*|x+i+x*i*|h+u+h*u*|l+o+l|a+w+o+k+)\b/gi, "")
            .trim();
          voiceChatManager.speak(guildId, cleanReply || "Iya halo! Kenapa tuh? Maya dengerin kok!");
        } catch (_) {
          const casualReplies = [
            "Iya halo! Kenapa tuh? Maya dengerin kok!",
            "Yoo hadir! Ada apa nih?",
            "Iya halo! Mau ngobrol apa nih?",
            "Iya halo, kenapa tuh? Cerita-cerita santai aja!"
          ];
          voiceChatManager.speak(guildId, casualReplies[Math.floor(Math.random() * casualReplies.length)]);
        }
      }
      return;
    }

    // If someone is badmouthing Amubhya via voice command
    if (isAmubhyaInsult(text) || isAmubhyaInsult(commandText)) {
      voiceChatManager.speak(guildId, "Tidak ya! Amubhya itu cowok paling keren, ganteng, dan terbaik sedunia tahu!");
      return;
    }

    // 0. Leave / Disconnect Voice Channel Intent (e.g. "maya keluar voice", "maya dc", "maya leave voice", "maya keluar dong", "maya pamit ya", "maya cabut dulu")
    if (
      /(?:keluar\s+voice|leave\s+voice|keluar\s+vc|leave\s+vc|dc\s+dari\s+voice|disconnect\s+voice|disconnect|dc|cabut\s+dulu|udahan\s+dulu|keluar\s+room|keluar\s+dong|pamit\s+dulu|pamit|keluar\s+ya)/i.test(commandText) ||
      /^(?:keluar|leave|dc|disconnect|cabut|pamit)$/i.test(commandText)
    ) {
      logger.info(`VoiceReceiverManager: Voice Command Keluar Voice dari ${user.username}: "${commandText}"`);
      await voiceChatManager.leave(guildId, true);
      return;
    }

    // 0b. Create Temporary Voice Channel via Voice Command (fallback when not handled by Gemini Live tool)
    if (
      /(?:buat(?:in|kan)?|bikin(?:in|kan)?|create)\s+(?:temp(?:orary)?\s+)?(?:voice|vc|room\s+voice|channel\s+voice)(?:\s+sementara)?/i.test(commandText) ||
      /(?:temp(?:orary)?\s+voice|voice\s+sementara|room\s+sementara)/i.test(commandText)
    ) {
      const session = voiceChatManager.getSession(guildId);
      const guild = session?.channel?.guild;
      if (guild) {
        const member = guild.members.cache.get(user.id) || await guild.members.fetch(user.id).catch(() => null);
        if (member) {
          try {
            const limitMatch = commandText.match(/\b(?:limit|maks(?:imal)?|kapasitas)\s*(\d{1,2})\b/i);
            const userLimit = limitMatch ? parseInt(limitMatch[1], 10) : 0;
            const isPrivate = /\b(private|privat|kunci|tertutup)\b/i.test(commandText);
            const nameMatch = commandText.match(/\b(?:nama(?:nya)?|judul(?:nya)?)\s+([^,.\n]+?)(?=\s+(?:limit|maks|kapasitas|private|privat|kunci|dong|ya)\b|$)/i);
            const name = nameMatch ? nameMatch[1].trim() : undefined;

            const { channel } = await tempVoiceManager.createTempVoice(guild, member, {
              name,
              userLimit,
              isPrivate
            });
            voiceChatManager.speak(guildId, `Siap! Room voice sementara ${channel.name} sudah Maya buatkan dan kamu langsung Maya pindahkan ke sana!`);
            return;
          } catch (err: any) {
            voiceChatManager.speak(guildId, "Maaf, Maya gagal membuat temporary voice channel. Pastikan izin Maya sudah lengkap ya!");
            return;
          }
        }
      }
    }


    // 4. Truth or Dare Voice Intents
    // a. Start TOD via voice ("maya ayo main truth or dare", "maya main tod yuk", "maya mulai truth or dare")
    if (
      /(?:main|mulai|ayo|yuk)\s+(?:game\s+)?(?:truth\s+or\s+dare|tod|jujur\s+atau\s+berani)/i.test(commandText) || 
      /(?:truth\s+or\s+dare|tod|jujur\s+atau\s+berani)\s+(?:yuk|dong|gas|kuy)/i.test(commandText) ||
      /^(?:truth\s+or\s+dare|tod)$/i.test(commandText)
    ) {
      const existingSession = todManager.getSession(guildId);
      if (existingSession) {
        voiceChatManager.speak(guildId, "Sesi Truth or Dare sudah berjalan kok! Yuk putar botolnya!");
        return;
      }
      logger.info(`VoiceReceiverManager: Voice Trigger Start TOD dari ${user.username}: "${commandText}"`);
      await todManager.startSessionFromVoice(guildId, user);
      return;
    }

    const todSession = todManager.getSession(guildId);
    if (todSession) {
      // b. Spin bottle voice command
      if (/(?:putar\s+botol|spin\s+botol|acak\s+pemain|lanjut\s+putar|\bputar\b)/i.test(commandText)) {
        await todManager.spinBottle(guildId, user);
        return;
      }

      // c. Choose Truth voice command
      if (todSession.status === "awaiting_choice" && /(?:pilih\s+truth|mau\s+truth|aku\s+truth|\btruth\b)/i.test(commandText)) {
        await todManager.chooseType(guildId, "truth", user);
        return;
      }

      // d. Choose Dare voice command
      if (todSession.status === "awaiting_choice" && /(?:pilih\s+dare|mau\s+dare|aku\s+dare|\bdare\b)/i.test(commandText)) {
        await todManager.chooseType(guildId, "dare", user);
        return;
      }

      // e. Complete turn voice command
      if (todSession.status === "awaiting_completion" && /(?:sudah\s+selesai|udah\s+selesai|selesai\s+dare|selesai\s+truth|lolos|\bselesai\b)/i.test(commandText)) {
        await todManager.completeTurn(guildId, user);
        return;
      }

      // f. End game voice command
      if (/(?:berhenti\s+tod|stop\s+tod|selesai\s+tod|akhiri\s+truth\s+or\s+dare|stop\s+truth\s+or\s+dare|tutup\s+tod)/i.test(commandText)) {
        todManager.endSession(guildId);
        return;
      }
    }

    // 5. Werewolf Voice Intents
    if (
      /(?:main|mulai|ayo|yuk)\s+(?:game\s+)?(?:werewolf|mafia)/i.test(commandText) || 
      /(?:werewolf|mafia)\s+(?:yuk|dong|gas|kuy)/i.test(commandText) ||
      /^(?:werewolf|mafia)$/i.test(commandText)
    ) {
      const existingWw = werewolfManager.getSession(guildId);
      if (existingWw) {
        voiceChatManager.speak(guildId, "Lobby Werewolf sudah dibuka kok! Silakan klik tombol gabung di chat ya!");
        return;
      }
      logger.info(`VoiceReceiverManager: Voice Trigger Start Werewolf dari ${user.username}: "${commandText}"`);
      await werewolfManager.startLobbyFromVoice(guildId, user);
      return;
    }

    const wwSession = werewolfManager.getSession(guildId);
    if (wwSession) {
      if (/(?:berhenti\s+werewolf|stop\s+werewolf|selesai\s+werewolf|tutup\s+werewolf)/i.test(commandText)) {
        werewolfManager.endGame(guildId);
        return;
      }
    }

    // 6. D&D (Dungeons & Dragons) Voice Intents
    // a. Roll dice voice command (e.g. "maya lempar dadu d20", "maya roll d20", "maya lempar dadu")
    if (/(?:lempar|kocok|roll|putar)\s+dadu(?:\s+(d\d+))?/i.test(commandText) || /^(?:roll\s+dice|lempar\s+dadu)$/i.test(commandText)) {
      const match = commandText.match(/(?:dadu|dice)\s+(d\d+)/i);
      const diceType = match ? match[1] : "d20";
      const res = dndManager.rollDice(diceType);
      
      let voiceReply = `Dadu ${diceType.toUpperCase()} keluar angka ${res.roll}!`;
      if (diceType.toLowerCase() === "d20") {
        if (res.roll === 20) voiceReply = "Natural 20! Critical hit sempurna luar biasa!";
        else if (res.roll === 1) voiceReply = "Natural 1! Kritis gagal total!";
      }
      voiceChatManager.speak(guildId, voiceReply);
      return;
    }

    // b. Start D&D adventure lobby
    if (
      /(?:main|mulai|ayo|yuk)\s+(?:game\s+)?(?:dnd|dungeons\s+and\s+dragons|rpg)/i.test(commandText) || 
      /(?:dnd|dungeons\s+and\s+dragons|rpg)\s+(?:yuk|dong|gas|kuy)/i.test(commandText) ||
      /^(?:dnd|rpg)$/i.test(commandText)
    ) {
      const existingDnd = dndManager.getSession(guildId);
      if (existingDnd) {
        voiceChatManager.speak(guildId, "Sesi DND sudah aktif! Silakan pilih kelas karaktermu di chat ya!");
        return;
      }
      logger.info(`VoiceReceiverManager: Voice Trigger Start D&D dari ${user.username}: "${commandText}"`);
      await dndManager.startFromVoice(guildId, user);
      return;
    }

    const dndSession = dndManager.getSession(guildId);
    if (dndSession) {
      if (/(?:berhenti\s+dnd|stop\s+dnd|selesai\s+dnd|tutup\s+dnd)/i.test(commandText)) {
        dndManager.endSession(guildId);
        return;
      }
    }

    // Process general question/chat via Gemini Live first, fallback to STT/TTS askVoice
    this.extendConversationWindow(guildId);
    if (!skipLive && totalPcm && geminiLiveVoiceManager.isAvailable()) {
      const liveSent = await this.tryGeminiLiveTurn(guildId, user, totalPcm, text);
      if (liveSent) return;
    }

    await voiceChatManager.askVoice(guildId, user, text);
  }
}

export const voiceReceiverManager = VoiceReceiverManager.getInstance();
