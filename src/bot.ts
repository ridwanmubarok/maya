import { GatewayIntentBits } from "discord.js";
import dotenv from "dotenv";
import fs from "fs";
import path from "path";
import { MayaClient, Command, BotEvent } from "./types";
import { connectDatabase } from "./services/database";
import { initAI } from "./services/aiClient";
import { startDashboard } from "./services/dashboard";
import { initDailyPollScheduler } from "./services/dailyPollScheduler";
import { initDailyStoryScheduler } from "./services/storyScheduler";
import { initDailyPantunScheduler } from "./services/pantunScheduler";
import { initMonthlyResetScheduler } from "./services/monthlyResetScheduler";
import { logger } from "./utils/logger";

// Load environment variables
dotenv.config();

// Global process error safety guards
process.on("unhandledRejection", (reason: any) => {
  logger.error("Global Process: Unhandled Rejection:", reason?.stack || reason);
});

process.on("uncaughtException", (error: any) => {
  logger.error("Global Process: Uncaught Exception:", error?.stack || error);
});

// Initialize external services
connectDatabase();
initAI();

// Initialize client with correct gateway intents
const client = new MayaClient({
  intents: [
    GatewayIntentBits.Guilds,
    GatewayIntentBits.GuildMembers,
    GatewayIntentBits.GuildMessages,
    GatewayIntentBits.MessageContent,
    GatewayIntentBits.GuildVoiceStates,
    GatewayIntentBits.GuildModeration,
  ],
});

// Load Commands
const loadCommands = () => {
  const commandsPath = path.join(__dirname, "commands");
  const commandFolders = fs.readdirSync(commandsPath);

  for (const folder of commandFolders) {
    const folderPath = path.join(commandsPath, folder);
    
    // Ensure we are reading a directory
    if (!fs.statSync(folderPath).isDirectory()) continue;

    const commandFiles = fs.readdirSync(folderPath).filter(file => 
      file.endsWith(".ts") || file.endsWith(".js")
    );

    for (const file of commandFiles) {
      const filePath = path.join(folderPath, file);
      try {
        // eslint-disable-next-line @typescript-eslint/no-var-requires
        const commandModule = require(filePath);
        const command: Command = commandModule.default || commandModule;

        if (command && command.data && command.data.name) {
          client.commands.set(command.data.name, command);
          logger.info(`Command berhasil dimuat: ${command.data.name}`);
        } else {
          logger.warn(`Command di ${file} tidak memiliki properti data.name yang sesuai.`);
        }
      } catch (error) {
        logger.error(`Gagal memuat command ${file}:`, error);
      }
    }
  }
};

// Load Events
const loadEvents = () => {
  const eventsPath = path.join(__dirname, "events");
  const eventFiles = fs.readdirSync(eventsPath).filter(file => 
    file.endsWith(".ts") || file.endsWith(".js")
  );

  for (const file of eventFiles) {
    const filePath = path.join(eventsPath, file);
    try {
      // eslint-disable-next-line @typescript-eslint/no-var-requires
      const eventModule = require(filePath);
      const event: BotEvent = eventModule.default || eventModule;

      if (event && event.name && event.execute) {
        if (event.once) {
          client.once(event.name, (...args) => event.execute(...args));
        } else {
          client.on(event.name, (...args) => event.execute(...args));
        }
        logger.info(`Event listener berhasil dimuat: ${event.name}`);
      } else {
        logger.warn(`Event di ${file} tidak memiliki format name/execute yang sesuai.`);
      }
    } catch (error) {
      logger.error(`Gagal memuat event ${file}:`, error);
    }
  }
};

// Bootstrap function
const startBot = async () => {
  try {
    loadCommands();
    loadEvents();

    // Start Web Dashboard & The Checkpoint Landing Server (skipped when maya-rs serves port 3000)
    if (process.env.DISABLE_DASHBOARD !== "true") {
      startDashboard(client);
    } else {
      logger.info("Node dashboard dilewati (DISABLE_DASHBOARD=true) — dashboard dilayani oleh maya-rs.");
    }

    const isBotDisabled = process.env.DISABLE_DISCORD_BOT === "true" || process.env.WEB_ONLY === "true";
    if (isBotDisabled) {
      logger.info("Bot berjalan dalam mode WEB ONLY (DISABLE_DISCORD_BOT=true). Koneksi Discord Gateway dilewati.");
      return;
    }

    const token = process.env.DISCORD_TOKEN;
    if (!token) {
      logger.warn("DISCORD_TOKEN tidak ditemukan di file .env! Bot berjalan dalam mode Web Server.");
      return;
    }

    try {
      await client.login(token);
      initDailyPollScheduler(client);
      initDailyStoryScheduler(client);
      initDailyPantunScheduler(client);
      initMonthlyResetScheduler(client);
    } catch (loginError) {
      logger.warn("Peringatan: Gagal login ke Discord Gateway (berjalan dalam mode local/preview Web Server):", loginError);
    }
  } catch (error) {
    logger.error("Gagal melakukan bootstrap aplikasi:", error);
    process.exit(1);
  }
};

startBot();
