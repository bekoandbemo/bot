import TelegramBot from "node-telegram-bot-api";
import { create, all } from "mathjs";
import { logger } from "./lib/logger";

const math = create(all);

math.config({ number: "BigNumber", precision: 14 });

const ALLOWED_CHARS = /^[0-9+\-*/().^%\s,]+$/;

function calculate(expression: string): string {
  const clean = expression.trim();

  if (!ALLOWED_CHARS.test(clean)) {
    return "❌ عملية غير مسموح بها. استخدم أرقام وعمليات حسابية فقط.";
  }

  try {
    const result = math.evaluate(clean);
    if (result === undefined || result === null) {
      return "❌ لم أستطع حساب هذه العملية.";
    }
    const formatted = math.format(result, { precision: 10 });
    return `✅ النتيجة: *${formatted}*`;
  } catch {
    return "❌ خطأ في العملية الحسابية. تأكد من كتابتها بشكل صحيح.";
  }
}

export function startBot(): void {
  const token = process.env["TELEGRAM_BOT_TOKEN"];
  if (!token) {
    logger.warn("TELEGRAM_BOT_TOKEN is not set — Telegram bot will not start");
    return;
  }

  const bot = new TelegramBot(token, { polling: true });

  logger.info("Telegram calculator bot started");

  bot.onText(/\/start/, (msg) => {
    const chatId = msg.chat.id;
    bot.sendMessage(
      chatId,
      `مرحباً بك في *بوت الآلة الحاسبة* 🧮

أرسل أي عملية حسابية وسأحسبها لك فوراً!

*أمثلة:*
• \`2 + 2\`
• \`10 * 5 - 3\`
• \`(100 / 4) ^ 2\`
• \`sqrt(144)\`
• \`sin(90 deg)\`

أرسل /help لمزيد من المساعدة.`,
      { parse_mode: "Markdown" }
    );
  });

  bot.onText(/\/help/, (msg) => {
    const chatId = msg.chat.id;
    bot.sendMessage(
      chatId,
      `*دليل الاستخدام* 📖

*العمليات المتاحة:*
• الجمع: \`5 + 3\`
• الطرح: \`10 - 4\`
• الضرب: \`6 * 7\`
• القسمة: \`20 / 4\`
• الأس: \`2 ^ 8\`
• النسبة المئوية: \`50 % 200\`

*الدوال المتاحة:*
• الجذر التربيعي: \`sqrt(16)\`
• الجذر التكعيبي: \`cbrt(27)\`
• القيمة المطلقة: \`abs(-5)\`
• اللوغاريتم: \`log(100)\`
• الجيب: \`sin(30 deg)\`
• جيب التمام: \`cos(60 deg)\`

*ملاحظة:* فقط أرسل العملية بدون أوامر!`,
      { parse_mode: "Markdown" }
    );
  });

  bot.on("message", (msg) => {
    const chatId = msg.chat.id;
    const text = msg.text;

    if (!text || text.startsWith("/")) return;

    const result = calculate(text);
    bot.sendMessage(chatId, result, { parse_mode: "Markdown" });
  });

  bot.on("polling_error", (error) => {
    logger.error({ error }, "Telegram bot polling error");
  });
}
