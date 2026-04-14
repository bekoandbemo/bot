import TelegramBot from "node-telegram-bot-api";
import { create, all } from "mathjs";
import { logger } from "./lib/logger";

const math = create(all);
math.config({ number: "BigNumber", precision: 14 });

const ALLOWED_CHARS = /^[\d+\-*/().^%\s,a-zA-Z_]+$/;

// ─── Helpers ────────────────────────────────────────────────────────────────

function escapeMarkdown(text: string): string {
  return text.replace(/[_*[\]()~`>#+\-=|{}.!]/g, "\\$&");
}

function formatNumber(n: number): string {
  if (n >= 1_000_000_000) return `${(n / 1_000_000_000).toFixed(2)}B`;
  if (n >= 1_000_000) return `${(n / 1_000_000).toFixed(2)}M`;
  if (n >= 1_000) return n.toLocaleString("en-US", { maximumFractionDigits: 2 });
  if (n < 0.01) return n.toFixed(8);
  return n.toFixed(4);
}

function changeEmoji(change: number): string {
  return change >= 0 ? "📈" : "📉";
}

// ─── Calculator ──────────────────────────────────────────────────────────────

function calculate(expression: string): string {
  const clean = expression.trim();
  if (!ALLOWED_CHARS.test(clean)) {
    return "⚠️ *عملية غير مسموح بها*\nاستخدم أرقام وعمليات حسابية فقط\\.";
  }
  try {
    const result = math.evaluate(clean);
    if (result === undefined || result === null) {
      return "⚠️ لم أستطع حساب هذه العملية\\.";
    }
    const formatted = escapeMarkdown(math.format(result, { precision: 10 }));
    const cleanExpr = escapeMarkdown(clean);
    return (
      `🧮 *نتيجة الحساب*\n` +
      `━━━━━━━━━━━━━━━━\n` +
      `📝 العملية: \`${cleanExpr}\`\n` +
      `✅ النتيجة: *${formatted}*`
    );
  } catch {
    return "⚠️ *خطأ في العملية*\nتأكد من كتابة العملية الحسابية بشكل صحيح\\.";
  }
}

// ─── Crypto ──────────────────────────────────────────────────────────────────

const COIN_ALIASES: Record<string, string> = {
  btc: "bitcoin",
  eth: "ethereum",
  bnb: "binancecoin",
  sol: "solana",
  ada: "cardano",
  xrp: "ripple",
  doge: "dogecoin",
  dot: "polkadot",
  matic: "matic-network",
  avax: "avalanche-2",
  link: "chainlink",
  ltc: "litecoin",
  shib: "shiba-inu",
  uni: "uniswap",
  atom: "cosmos",
  trx: "tron",
  usdt: "tether",
  usdc: "usd-coin",
};

async function getCryptoPrice(query: string): Promise<string> {
  const raw = query.toLowerCase().trim();
  const coinId = COIN_ALIASES[raw] ?? raw;

  try {
    const res = await fetch(
      `https://api.coingecko.com/api/v3/coins/${coinId}?localization=false&tickers=false&community_data=false&developer_data=false`
    );
    if (!res.ok) throw new Error("not_found");
    const data = (await res.json()) as {
      name: string;
      symbol: string;
      market_data: {
        current_price: { usd: number };
        price_change_percentage_24h: number;
        market_cap: { usd: number };
        total_volume: { usd: number };
        high_24h: { usd: number };
        low_24h: { usd: number };
      };
    };

    const name = escapeMarkdown(data.name);
    const symbol = data.symbol.toUpperCase();
    const price = formatNumber(data.market_data.current_price.usd);
    const change = data.market_data.price_change_percentage_24h;
    const changeStr = escapeMarkdown(
      `${change >= 0 ? "+" : ""}${change.toFixed(2)}%`
    );
    const mcap = escapeMarkdown(formatNumber(data.market_data.market_cap.usd));
    const vol = escapeMarkdown(formatNumber(data.market_data.total_volume.usd));
    const high = escapeMarkdown(formatNumber(data.market_data.high_24h.usd));
    const low = escapeMarkdown(formatNumber(data.market_data.low_24h.usd));

    return (
      `${changeEmoji(change)} *${name} \\(${symbol}\\)*\n` +
      `━━━━━━━━━━━━━━━━\n` +
      `💵 *السعر:* \`$${escapeMarkdown(price)}\`\n` +
      `📊 *التغيير 24h:* ${changeStr}\n` +
      `📈 *أعلى 24h:* \`$${high}\`\n` +
      `📉 *أدنى 24h:* \`$${low}\`\n` +
      `🏦 *القيمة السوقية:* \`$${mcap}\`\n` +
      `💹 *الحجم 24h:* \`$${vol}\`\n` +
      `━━━━━━━━━━━━━━━━\n` +
      `🕐 _تحديث فوري من CoinGecko_`
    );
  } catch {
    return (
      `⚠️ *لم يتم العثور على العملة*\n` +
      `جرب: \`bitcoin\`, \`ethereum\`, \`btc\`, \`eth\`, \`sol\` \\.\\.\\.\n` +
      `أو استخدم الاسم الكامل من CoinGecko\\.`
    );
  }
}

// ─── Stock ───────────────────────────────────────────────────────────────────

async function getStockPrice(symbol: string): Promise<string> {
  const sym = symbol.toUpperCase().trim();
  try {
    const res = await fetch(
      `https://query1.finance.yahoo.com/v8/finance/chart/${sym}?interval=1d&range=2d`,
      { headers: { "User-Agent": "Mozilla/5.0" } }
    );
    if (!res.ok) throw new Error("not_found");
    const data = (await res.json()) as {
      chart: {
        result?: Array<{
          meta: {
            regularMarketPrice: number;
            previousClose: number;
            regularMarketDayHigh: number;
            regularMarketDayLow: number;
            regularMarketVolume: number;
            longName?: string;
            currency: string;
          };
        }>;
        error?: unknown;
      };
    };

    const result = data.chart.result?.[0];
    if (!result) throw new Error("not_found");

    const meta = result.meta;
    const price = meta.regularMarketPrice;
    const prev = meta.previousClose;
    const change = price - prev;
    const changePct = (change / prev) * 100;
    const name = escapeMarkdown(meta.longName ?? sym);
    const currency = meta.currency ?? "USD";

    const priceStr = escapeMarkdown(formatNumber(price));
    const changeStr = escapeMarkdown(
      `${change >= 0 ? "+" : ""}${change.toFixed(2)} (${changePct >= 0 ? "+" : ""}${changePct.toFixed(2)}%)`
    );
    const high = escapeMarkdown(formatNumber(meta.regularMarketDayHigh));
    const low = escapeMarkdown(formatNumber(meta.regularMarketDayLow));
    const vol = escapeMarkdown(formatNumber(meta.regularMarketVolume));

    return (
      `${changeEmoji(change)} *${name} \\(${sym}\\)*\n` +
      `━━━━━━━━━━━━━━━━\n` +
      `💵 *السعر:* \`${currency} ${priceStr}\`\n` +
      `📊 *التغيير:* ${changeStr}\n` +
      `📈 *أعلى اليوم:* \`${high}\`\n` +
      `📉 *أدنى اليوم:* \`${low}\`\n` +
      `💹 *الحجم:* \`${vol}\`\n` +
      `━━━━━━━━━━━━━━━━\n` +
      `🕐 _بيانات من Yahoo Finance_`
    );
  } catch {
    return (
      `⚠️ *لم يتم العثور على السهم*\n` +
      `جرب رموز مثل: \`AAPL\`, \`GOOGL\`, \`MSFT\`, \`TSLA\`, \`AMZN\`\\.`
    );
  }
}

// ─── Messages ────────────────────────────────────────────────────────────────

const WELCOME_MSG = `👋 *مرحباً\\! أنا بوت الحاسبة المتقدم* 🤖

أستطيع مساعدتك في:

🧮 *الحسابات الرياضية*
فقط أرسل أي عملية مثل: \`2 \\+ 2\` أو \`sqrt\\(144\\)\`

💰 *أسعار العملات الرقمية*
/crypto bitcoin أو /crypto btc

📈 *أسعار الأسواق المالية*
/stock AAPL أو /stock TSLA

📋 *قائمة الأوامر:* /help`;

const HELP_MSG =
  `📋 *دليل الاستخدام الكامل*\n` +
  `━━━━━━━━━━━━━━━━\n\n` +
  `🧮 *الحاسبة*\n` +
  `فقط أرسل العملية مباشرة:\n` +
  `• \`100 \\* 5 \\+ 20\`\n` +
  `• \`sqrt\\(256\\)\`\n` +
  `• \`2 \\^ 10\`\n` +
  `• \`sin\\(45 deg\\)\`\n` +
  `• \`log\\(1000\\)\`\n\n` +
  `💰 *العملات الرقمية*\n` +
  `\`/crypto bitcoin\` أو \`/crypto btc\`\n` +
  `\`/crypto ethereum\` أو \`/crypto eth\`\n` +
  `\`/crypto solana\` أو \`/crypto sol\`\n\n` +
  `📈 *الأسهم والأسواق*\n` +
  `\`/stock AAPL\` \\- Apple\n` +
  `\`/stock TSLA\` \\- Tesla\n` +
  `\`/stock GOOGL\` \\- Google\n` +
  `\`/stock MSFT\` \\- Microsoft\n` +
  `\`/stock AMZN\` \\- Amazon\n\n` +
  `━━━━━━━━━━━━━━━━\n` +
  `💡 *في المجموعات:* استخدم الأوامر التي تبدأ بـ /\n` +
  `أو اكتب العملية الحسابية مباشرة\\.`;

// ─── Bot ─────────────────────────────────────────────────────────────────────

export function startBot(): void {
  const token = process.env["TELEGRAM_BOT_TOKEN"];
  if (!token) {
    logger.warn("TELEGRAM_BOT_TOKEN is not set — Telegram bot will not start");
    return;
  }

  const bot = new TelegramBot(token, { polling: true });
  logger.info("Telegram calculator bot started");

  const send = (chatId: number, text: string) =>
    bot.sendMessage(chatId, text, {
      parse_mode: "MarkdownV2",
      disable_web_page_preview: true,
    } as Parameters<typeof bot.sendMessage>[2]);

  // /start
  bot.onText(/\/start/, (msg) => {
    send(msg.chat.id, WELCOME_MSG);
  });

  // /help
  bot.onText(/\/help/, (msg) => {
    send(msg.chat.id, HELP_MSG);
  });

  // /crypto <coin>
  bot.onText(/\/crypto(?:@\S+)?\s+(.+)/i, async (msg, match) => {
    const coin = match?.[1]?.trim();
    if (!coin) {
      send(msg.chat.id, "⚠️ اكتب اسم العملة\\. مثال: `/crypto bitcoin`");
      return;
    }
    const reply = await getCryptoPrice(coin);
    send(msg.chat.id, reply);
  });

  // /crypto without argument
  bot.onText(/\/crypto(?:@\S+)?$/, (msg) => {
    send(
      msg.chat.id,
      "⚠️ اكتب اسم العملة بعد الأمر\\. مثال: `/crypto bitcoin` أو `/crypto btc`"
    );
  });

  // /stock <symbol>
  bot.onText(/\/stock(?:@\S+)?\s+(.+)/i, async (msg, match) => {
    const symbol = match?.[1]?.trim();
    if (!symbol) {
      send(msg.chat.id, "⚠️ اكتب رمز السهم\\. مثال: `/stock AAPL`");
      return;
    }
    const reply = await getStockPrice(symbol);
    send(msg.chat.id, reply);
  });

  // /stock without argument
  bot.onText(/\/stock(?:@\S+)?$/, (msg) => {
    send(
      msg.chat.id,
      "⚠️ اكتب رمز السهم بعد الأمر\\. مثال: `/stock AAPL` أو `/stock TSLA`"
    );
  });

  // Math expressions (works in private chats and groups)
  bot.on("message", (msg) => {
    const text = msg.text?.trim();
    if (!text || text.startsWith("/")) return;

    // In groups: only respond if message looks like a math expression
    const looksLikeMath = /^[\d(]/.test(text) || /^\s*[\d(]/.test(text);
    if (msg.chat.type !== "private" && !looksLikeMath) return;

    const result = calculate(text);
    send(msg.chat.id, result);
  });

  bot.on("polling_error", (error) => {
    logger.error({ error }, "Telegram bot polling error");
  });

  logger.info("All bot handlers registered");
}
