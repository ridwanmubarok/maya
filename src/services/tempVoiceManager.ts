import {
  ChannelType,
  Guild,
  GuildMember,
  PermissionsBitField,
  VoiceChannel,
  VoiceState
} from "discord.js";
import { logger } from "../utils/logger";

export interface TempVoiceRecord {
  guildId: string;
  channelId: string;
  ownerId: string;
  createdAt: number;
  cleanupTimer?: NodeJS.Timeout;
}

export interface CreateTempVoiceOptions {
  name?: string;
  userLimit?: number;
  isPrivate?: boolean;
}

export class TempVoiceManager {
  private static instance: TempVoiceManager;
  private tempChannels = new Map<string, TempVoiceRecord>(); // channelId -> record

  private constructor() {}

  public static getInstance(): TempVoiceManager {
    if (!TempVoiceManager.instance) {
      TempVoiceManager.instance = new TempVoiceManager();
    }
    return TempVoiceManager.instance;
  }

  public isTempChannel(channelId: string): boolean {
    return this.tempChannels.has(channelId);
  }

  public getTempChannel(channelId: string): TempVoiceRecord | undefined {
    return this.tempChannels.get(channelId);
  }

  public getOwnedTempChannel(guildId: string, ownerId: string): TempVoiceRecord | undefined {
    for (const record of this.tempChannels.values()) {
      if (record.guildId === guildId && record.ownerId === ownerId) {
        return record;
      }
    }
    return undefined;
  }

  /**
   * Create a temporary voice channel for a member.
   * Automatically moves the member if they are already in a voice channel,
   * and auto-deletes when empty.
   */
  public async createTempVoice(
    guild: Guild,
    member: GuildMember,
    options: CreateTempVoiceOptions = {}
  ): Promise<{ channel: VoiceChannel; moved: boolean }> {
    const botMember = guild.members.me || await guild.members.fetchMe().catch(() => null);
    if (!botMember || !botMember.permissions.has(PermissionsBitField.Flags.ManageChannels)) {
      throw new Error("Maya tidak memiliki izin Manage Channels untuk membuat Temporary Voice Channel.");
    }

    const displayName = member.displayName || member.user.username;
    const rawName = options.name?.trim();
    const channelName = rawName && rawName.length > 0
      ? rawName.slice(0, 90)
      : `🔊 ${displayName}'s Room`;

    const userLimit = typeof options.userLimit === "number"
      ? Math.max(0, Math.min(99, Math.floor(options.userLimit)))
      : 0;

    // Pick category: current voice channel's parent -> voice category -> none
    let parentId: string | null = member.voice?.channel?.parentId || null;
    if (!parentId) {
      const voiceCategory = guild.channels.cache.find(
        (c) =>
          c.type === ChannelType.GuildCategory &&
          /(voice|vc|lounge|tongkrongan|room|audio)/i.test(c.name)
      );
      if (voiceCategory) parentId = voiceCategory.id;
    }

    const permissionOverwrites: any[] = [
      {
        id: member.id,
        allow: [
          PermissionsBitField.Flags.ViewChannel,
          PermissionsBitField.Flags.Connect,
          PermissionsBitField.Flags.Speak,
          PermissionsBitField.Flags.ManageChannels,
          PermissionsBitField.Flags.MoveMembers,
          PermissionsBitField.Flags.MuteMembers,
          PermissionsBitField.Flags.DeafenMembers
        ]
      },
      {
        id: botMember.id,
        allow: [
          PermissionsBitField.Flags.ViewChannel,
          PermissionsBitField.Flags.Connect,
          PermissionsBitField.Flags.Speak,
          PermissionsBitField.Flags.ManageChannels,
          PermissionsBitField.Flags.MoveMembers
        ]
      }
    ];

    if (options.isPrivate) {
      permissionOverwrites.push({
        id: guild.roles.everyone.id,
        deny: [PermissionsBitField.Flags.Connect]
      });
    }

    const createdChannel = await guild.channels.create({
      name: channelName,
      type: ChannelType.GuildVoice,
      parent: parentId || undefined,
      userLimit,
      permissionOverwrites,
      reason: `Temporary Voice Channel dibuat untuk ${member.user.tag}`
    });

    const record: TempVoiceRecord = {
      guildId: guild.id,
      channelId: createdChannel.id,
      ownerId: member.id,
      createdAt: Date.now()
    };
    this.tempChannels.set(createdChannel.id, record);

    let moved = false;
    if (member.voice?.channel) {
      try {
        await member.voice.setChannel(createdChannel, "Pindah ke Temporary Voice Channel baru");
        moved = true;
      } catch (err) {
        logger.warn(`[TempVoice] Gagal memindahkan ${member.user.tag} ke ${createdChannel.name}:`, err);
      }
    }

    // If user wasn't moved in immediately, schedule an initial 60s grace check
    if (!moved) {
      this.scheduleEmptyCleanup(createdChannel, 60_000);
    }

    logger.info(`[TempVoice] Channel "${createdChannel.name}" (${createdChannel.id}) dibuat oleh ${member.user.tag} (moved: ${moved})`);
    return { channel: createdChannel, moved };
  }

  /**
   * Rename a temporary voice channel owned by the member
   */
  public async renameTempVoice(guild: Guild, member: GuildMember, newName: string): Promise<VoiceChannel> {
    const record = this.resolveTargetChannel(guild, member);
    const channel = guild.channels.cache.get(record.channelId) as VoiceChannel | undefined;
    if (!channel) {
      this.tempChannels.delete(record.channelId);
      throw new Error("Temporary Voice Channel sudah tidak ditemukan.");
    }

    const cleanName = newName.trim().slice(0, 90);
    if (!cleanName) throw new Error("Nama channel baru tidak boleh kosong.");

    await channel.setName(cleanName, `Rename oleh pemilik ${member.user.tag}`);
    return channel;
  }

  /**
   * Set user limit on a temporary voice channel owned by the member
   */
  public async setLimitTempVoice(guild: Guild, member: GuildMember, limit: number): Promise<VoiceChannel> {
    const record = this.resolveTargetChannel(guild, member);
    const channel = guild.channels.cache.get(record.channelId) as VoiceChannel | undefined;
    if (!channel) {
      this.tempChannels.delete(record.channelId);
      throw new Error("Temporary Voice Channel sudah tidak ditemukan.");
    }

    const safeLimit = Math.max(0, Math.min(99, Math.floor(limit)));
    await channel.setUserLimit(safeLimit, `Set limit oleh pemilik ${member.user.tag}`);
    return channel;
  }

  /**
   * Lock or unlock a temporary voice channel owned by the member
   */
  public async lockTempVoice(guild: Guild, member: GuildMember, locked: boolean): Promise<VoiceChannel> {
    const record = this.resolveTargetChannel(guild, member);
    const channel = guild.channels.cache.get(record.channelId) as VoiceChannel | undefined;
    if (!channel) {
      this.tempChannels.delete(record.channelId);
      throw new Error("Temporary Voice Channel sudah tidak ditemukan.");
    }

    await channel.permissionOverwrites.edit(
      guild.roles.everyone.id,
      { Connect: locked ? false : null },
      { reason: `${locked ? "Kunci" : "Buka"} channel oleh pemilik ${member.user.tag}` }
    );
    return channel;
  }

  private resolveTargetChannel(guild: Guild, member: GuildMember): TempVoiceRecord {
    const currentVcId = member.voice?.channelId;
    if (currentVcId && this.tempChannels.has(currentVcId)) {
      const rec = this.tempChannels.get(currentVcId)!;
      if (rec.ownerId === member.id || member.permissions.has(PermissionsBitField.Flags.ManageChannels)) {
        return rec;
      }
      throw new Error("Kamu bukan pemilik Temporary Voice Channel ini.");
    }

    const owned = this.getOwnedTempChannel(guild.id, member.id);
    if (owned) return owned;

    throw new Error("Kamu belum memiliki Temporary Voice Channel yang aktif saat ini.");
  }

  /**
   * Handle voiceStateUpdate to cancel cleanup when occupied and auto-delete when empty
   */
  public handleVoiceStateUpdate(oldState: VoiceState, newState: VoiceState) {
    // 1. User joined a tracked temp channel -> cancel pending cleanup
    if (newState.channelId && this.tempChannels.has(newState.channelId)) {
      const rec = this.tempChannels.get(newState.channelId)!;
      if (rec.cleanupTimer) {
        clearTimeout(rec.cleanupTimer);
        rec.cleanupTimer = undefined;
      }
    }

    // 2. User left or switched out of a tracked temp channel -> check if empty
    if (oldState.channelId && oldState.channelId !== newState.channelId && this.tempChannels.has(oldState.channelId)) {
      const oldChannel = oldState.channel;
      if (oldChannel && oldChannel.type === ChannelType.GuildVoice) {
        const humanCount = oldChannel.members.filter((m) => !m.user.bot).size;
        if (humanCount === 0) {
          this.scheduleEmptyCleanup(oldChannel, 15_000);
        }
      }
    }
  }

  private scheduleEmptyCleanup(channel: VoiceChannel, delayMs: number) {
    const record = this.tempChannels.get(channel.id);
    if (!record) return;

    if (record.cleanupTimer) {
      clearTimeout(record.cleanupTimer);
    }

    record.cleanupTimer = setTimeout(async () => {
      try {
        const freshChannel = channel.guild.channels.cache.get(channel.id) as VoiceChannel | undefined;
        if (!freshChannel) {
          this.tempChannels.delete(channel.id);
          return;
        }

        const humanCount = freshChannel.members.filter((m) => !m.user.bot).size;
        if (humanCount === 0) {
          this.tempChannels.delete(channel.id);
          await freshChannel.delete("Temporary Voice Channel kosong (auto-cleanup)");
          logger.info(`[TempVoice] Channel kosong "${freshChannel.name}" (${freshChannel.id}) otomatis dihapus.`);
        }
      } catch (err) {
        this.tempChannels.delete(channel.id);
        logger.warn(`[TempVoice] Gagal menghapus channel ${channel.id}:`, err);
      }
    }, delayMs);
  }
}

export const tempVoiceManager = TempVoiceManager.getInstance();
