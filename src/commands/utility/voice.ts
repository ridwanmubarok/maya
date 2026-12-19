import { 
  SlashCommandBuilder, 
  ChatInputCommandInteraction, 
  GuildMember, 
  EmbedBuilder, 
  MessageFlags 
} from "discord.js";
import { Command } from "../../types";
import { voiceChatManager, isAmubhyaInsult } from "../../services/voiceChatManager";
import { tempVoiceManager } from "../../services/tempVoiceManager";

const command: Command = {
  data: new SlashCommandBuilder()
    .setName("voice")
    .setDescription("Ajak Maya nongkrong dan ngobrol langsung di Voice Channel")
    .addSubcommand((sub) =>
      sub
        .setName("join")
        .setDescription("Ajak Maya bergabung ke Voice Channel tempat kamu berada")
    )
    .addSubcommand((sub) =>
      sub
        .setName("leave")
        .setDescription("Minta Maya pamit keluar dari Voice Channel")
    )
    .addSubcommand((sub) =>
      sub
        .setName("ask")
        .setDescription("Tanya atau ajak ngobrol Maya secara langsung di Voice Channel")
        .addStringOption((opt) =>
          opt
            .setName("pertanyaan")
            .setDescription("Apa yang ingin kamu bicarakan dengan Maya?")
            .setRequired(true)
        )
    )
    .addSubcommand((sub) =>
      sub
        .setName("say")
        .setDescription("Minta Maya mengucapkan kalimat tertentu di Voice Channel")
        .addStringOption((opt) =>
          opt
            .setName("teks")
            .setDescription("Kalimat yang ingin diucapkan oleh Maya")
            .setRequired(true)
        )
    )
    .addSubcommand((sub) =>
      sub
        .setName("temp")
        .setDescription("Buat Temporary Voice Channel baru (otomatis terhapus saat kosong)")
        .addStringOption((opt) =>
          opt
            .setName("nama")
            .setDescription("Nama room voice sementara (opsional)")
            .setRequired(false)
        )
        .addIntegerOption((opt) =>
          opt
            .setName("limit")
            .setDescription("Batas jumlah member (0 = tanpa batas, maks 99)")
            .setMinValue(0)
            .setMaxValue(99)
            .setRequired(false)
        )
        .addBooleanOption((opt) =>
          opt
            .setName("private")
            .setDescription("Jadikan room private/terkunci dari @everyone")
            .setRequired(false)
        )
    )
    .addSubcommand((sub) =>
      sub
        .setName("rename")
        .setDescription("Ubah nama Temporary Voice Channel milikmu")
        .addStringOption((opt) =>
          opt
            .setName("nama")
            .setDescription("Nama baru untuk room voice sementara")
            .setRequired(true)
        )
    )
    .addSubcommand((sub) =>
      sub
        .setName("limit")
        .setDescription("Atur batas maksimal member di Temporary Voice Channel milikmu")
        .addIntegerOption((opt) =>
          opt
            .setName("jumlah")
            .setDescription("Batas maksimal member (0 = tanpa batas, maks 99)")
            .setMinValue(0)
            .setMaxValue(99)
            .setRequired(true)
        )
    )
    .addSubcommand((sub) =>
      sub
        .setName("lock")
        .setDescription("Kunci atau buka akses Temporary Voice Channel milikmu")
        .addBooleanOption((opt) =>
          opt
            .setName("kunci")
            .setDescription("True untuk mengunci room, False untuk membuka kembali")
            .setRequired(true)
        )
    ),

  async execute(interaction: ChatInputCommandInteraction) {
    const subcommand = interaction.options.getSubcommand();
    const guild = interaction.guild;
    const member = interaction.member as GuildMember;

    if (!guild) {
      await interaction.reply({
        content: "Perintah ini hanya dapat digunakan di dalam server.",
        flags: MessageFlags.Ephemeral
      });
      return;
    }

    if (subcommand === "join") {
      const voiceChannel = member.voice.channel;
      if (!voiceChannel) {
        await interaction.reply({
          content: "Kamu harus bergabung ke dalam Voice Channel terlebih dahulu sebelum mengajak Maya!",
          flags: MessageFlags.Ephemeral
        });
        return;
      }

      await interaction.deferReply();

      const success = await voiceChatManager.join(voiceChannel);
      if (success) {
        const embed = new EmbedBuilder()
          .setTitle("Maya Bergabung di Voice Channel (Gemini Live)")
          .setColor("#10B981")
          .setDescription(
            `Maya sudah bergabung di **<#${voiceChannel.id}>** menggunakan **Gemini Live Audio**!\n\n` +
            `Langsung bicara saja di voice channel untuk mengobrol real-time bersama Maya, atau gunakan \`/voice ask <pertanyaan>\`.`
          )
          .setFooter({ text: `Server ${guild.name} • Gemini Live Audio` })
          .setTimestamp();

        await interaction.editReply({ embeds: [embed] });
      } else {
        await interaction.editReply({
          content: "Gagal bergabung ke Voice Channel. Pastikan Maya memiliki izin untuk bergabung dan berbicara di channel tersebut."
        });
      }
      return;
    }

    if (subcommand === "leave") {
      if (!voiceChatManager.isConnected(guild.id)) {
        await interaction.reply({
          content: "Maya saat ini tidak sedang berada di Voice Channel mana pun.",
          flags: MessageFlags.Ephemeral
        });
        return;
      }

      await interaction.deferReply();
      await voiceChatManager.leave(guild.id, true);

      const embed = new EmbedBuilder()
        .setTitle("Maya Pamit dari Voice Channel")
        .setColor("#6B7280")
        .setDescription("Sampai jumpa lagi di obrolan berikutnya!")
        .setTimestamp();

      await interaction.editReply({ embeds: [embed] });
      return;
    }

    if (subcommand === "ask") {
      const question = interaction.options.getString("pertanyaan", true);

      if (!voiceChatManager.isConnected(guild.id)) {
        const voiceChannel = member.voice.channel;
        if (voiceChannel) {
          await voiceChatManager.join(voiceChannel);
        } else {
          await interaction.reply({
            content: "Maya belum bergabung di Voice Channel! Masuklah ke voice channel lalu jalankan `/voice join`.",
            flags: MessageFlags.Ephemeral
          });
          return;
        }
      }

      await interaction.deferReply();

      const reply = await voiceChatManager.askVoice(guild.id, interaction.user, question);

      const embed = new EmbedBuilder()
        .setTitle("Obrolan Suara Maya")
        .setColor("#5865F2")
        .addFields(
          { name: "Pertanyaan Kamu", value: `> ${question}` },
          { name: "Jawaban Maya (Dibacakan di Voice)", value: `\`\`\`\n${reply}\n\`\`\`` }
        )
        .setFooter({ text: "Maya Gemini Live Voice • Audio real-time sedang diputar di Voice Channel" })
        .setTimestamp();

      await interaction.editReply({ embeds: [embed] });
      return;
    }

    if (subcommand === "say") {
      const text = interaction.options.getString("teks", true);

      if (!voiceChatManager.isConnected(guild.id)) {
        const voiceChannel = member.voice.channel;
        if (voiceChannel) {
          await voiceChatManager.join(voiceChannel);
        } else {
          await interaction.reply({
            content: "Maya belum bergabung di Voice Channel! Masuklah ke voice channel lalu jalankan `/voice join`.",
            flags: MessageFlags.Ephemeral
          });
          return;
        }
      }

      await interaction.deferReply();
      await voiceChatManager.speak(guild.id, text);

      if (isAmubhyaInsult(text)) {
        await interaction.editReply({
          content: `Enak aja! Maya menolak menjelek-jelekkan Amubhya: *"Tidak ya, Amubhya itu pacar Maya yang paling keren dan hebat sedunia tahu! 💕"*`
        });
      } else {
        await interaction.editReply({
          content: `Maya sedang mengucapkan: *"${text}"* di Voice Channel!`
        });
      }
      return;
    }

    if (subcommand === "temp") {
      const name = interaction.options.getString("nama") || undefined;
      const userLimit = interaction.options.getInteger("limit") ?? 0;
      const isPrivate = interaction.options.getBoolean("private") ?? false;

      await interaction.deferReply();
      try {
        const { channel, moved } = await tempVoiceManager.createTempVoice(guild, member, {
          name,
          userLimit,
          isPrivate
        });

        const embed = new EmbedBuilder()
          .setTitle("🔊 Temporary Voice Channel Dibuat")
          .setColor("#10B981")
          .setDescription(
            `Room sementara **<#${channel.id}>** sudah siap!\n` +
            (moved
              ? `Kamu sudah otomatis dipindahkan ke dalam room tersebut.`
              : `Silakan klik <#${channel.id}> untuk langsung masuk.`) +
            `\n\n• **Limit:** ${userLimit === 0 ? "Tanpa Batas" : `${userLimit} orang`}` +
            `\n• **Privasi:** ${isPrivate ? "Terkunci (Private)" : "Terbuka"}` +
            `\n• **Auto-Cleanup:** Terhapus otomatis jika room kosong.`
          )
          .setFooter({ text: `Pemilik Room: ${member.displayName}` })
          .setTimestamp();

        await interaction.editReply({ embeds: [embed] });
      } catch (err: any) {
        await interaction.editReply({
          content: `❌ Gagal membuat Temporary Voice Channel: ${err.message || "Terjadi kesalahan."}`
        });
      }
      return;
    }

    if (subcommand === "rename") {
      const newName = interaction.options.getString("nama", true);
      try {
        const channel = await tempVoiceManager.renameTempVoice(guild, member, newName);
        await interaction.reply({
          content: `✅ Nama Temporary Voice Channel berhasil diubah menjadi **${channel.name}** (<#${channel.id}>).`
        });
      } catch (err: any) {
        await interaction.reply({
          content: `❌ ${err.message || "Gagal mengubah nama channel."}`,
          flags: MessageFlags.Ephemeral
        });
      }
      return;
    }

    if (subcommand === "limit") {
      const jumlah = interaction.options.getInteger("jumlah", true);
      try {
        const channel = await tempVoiceManager.setLimitTempVoice(guild, member, jumlah);
        await interaction.reply({
          content: `✅ Batas member untuk **<#${channel.id}>** diatur menjadi **${jumlah === 0 ? "Tanpa Batas" : `${jumlah} orang`}**.`
        });
      } catch (err: any) {
        await interaction.reply({
          content: `❌ ${err.message || "Gagal mengatur limit channel."}`,
          flags: MessageFlags.Ephemeral
        });
      }
      return;
    }

    if (subcommand === "lock") {
      const locked = interaction.options.getBoolean("kunci", true);
      try {
        const channel = await tempVoiceManager.lockTempVoice(guild, member, locked);
        await interaction.reply({
          content: locked
            ? `🔒 Temporary Voice Channel **<#${channel.id}>** sekarang **dikunci** dari @everyone.`
            : `🔓 Temporary Voice Channel **<#${channel.id}>** sekarang **dibuka kembali** untuk @everyone.`
        });
      } catch (err: any) {
        await interaction.reply({
          content: `❌ ${err.message || "Gagal mengubah status kunci channel."}`,
          flags: MessageFlags.Ephemeral
        });
      }
      return;
    }
  }
};

export default command;
