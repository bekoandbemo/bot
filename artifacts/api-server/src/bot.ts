import TelegramBot from "node-telegram-bot-api";
import { create, all } from "mathjs";
import { logger } from "./lib/logger";

const math = create(all);
math.config({ number: "BigNumber", precision: 14 });

// ─── Helpers ─────────────────────────────────────────────────────────────────

function esc(text: string): string {
  return text.replace(/[_*[\]()~`>#+\-=|{}.!]/g, "\\$&");
}

function fmt(n: number): string {
  if (n === 0) return "0";
  if (n >= 1_000_000_000) return `${(n / 1_000_000_000).toFixed(4)}B`;
  if (n >= 1_000_000) return `${(n / 1_000_000).toFixed(4)}M`;
  if (n >= 1_000) return n.toLocaleString("en-US", { maximumFractionDigits: 4 });
  if (n >= 1) return n.toFixed(6);
  if (n >= 0.0001) return n.toFixed(8);
  return n.toFixed(10);
}

// ─── Coin map ─────────────────────────────────────────────────────────────────

const COIN_IDS: Record<string, string> = {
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
  busd: "binance-usd",
  dai: "dai",
  near: "near",
  apt: "aptos",
  arb: "arbitrum",
  op: "optimism",
  inj: "injective-protocol",
  ton: "the-open-network",
  fil: "filecoin",
  hbar: "hedera-hashgraph",
  xlm: "stellar",
  icp: "internet-computer",
  bitcoin: "bitcoin",
  ethereum: "ethereum",
  solana: "solana",
  cardano: "cardano",
  ripple: "ripple",
  dogecoin: "dogecoin",
  litecoin: "litecoin",
  tether: "tether",
};

function resolveCoin(raw: string): string | null {
  const key = raw.toLowerCase().trim();
  return COIN_IDS[key] ?? null;
}

// ─── Fetch USD prices for multiple coins ─────────────────────────────────────

async function fetchUsdPrices(
  ids: string[]
): Promise<Record<string, number> | null> {
  try {
    const joined = ids.join(",");
    const res = await fetch(
      `https://api.coingecko.com/api/v3/simple/price?ids=${joined}&vs_currencies=usd`,
      { signal: AbortSignal.timeout(8000) }
    );
    if (!res.ok) return null;
    const data = (await res.json()) as Record<string, { usd: number }>;
    const result: Record<string, number> = {};
    for (const id of ids) {
      if (data[id]?.usd) result[id] = data[id].usd;
    }
    return result;
  } catch {
    return null;
  }
}

// ─── Crypto Conversion ───────────────────────────────────────────────────────

// Pattern: "5 usdt to ltc" / "0.5 btc to eth" / "100 sol to usdt"
const CONVERT_RE =
  /^([\d.,]+)\s+([a-zA-Z]+)\s+(?:to|إلى|ل)\s+([a-zA-Z]+)$/i;

async function convertCrypto(
  amount: number,
  fromRaw: string,
  toRaw: string
): Promise<string> {
  const fromId = resolveCoin(fromRaw);
  const toId = resolveCoin(toRaw);

  if (!fromId) {
    return `⚠️ *عملة غير معروفة:* \`${esc(fromRaw.toUpperCase())}\`\nتحقق من الرمز وأعد المحاولة\\.`;
  }
  if (!toId) {
    return `⚠️ *عملة غير معروفة:* \`${esc(toRaw.toUpperCase())}\`\nتحقق من الرمز وأعد المحاولة\\.`;
  }

  const prices = await fetchUsdPrices(
    fromId === toId ? [fromId] : [fromId, toId]
  );

  if (!prices) {
    return "⚠️ تعذّر الاتصال بخادم الأسعار\\. حاول مرة أخرى بعد لحظات\\.";
  }

  const priceFrom = prices[fromId];
  const priceTo = prices[toId];

  if (!priceFrom) {
    return `⚠️ لم يتم العثور على سعر \`${esc(fromRaw.toUpperCase())}\`\\.`;
  }
  if (!priceTo) {
    return `⚠️ لم يتم العثور على سعر \`${esc(toRaw.toUpperCase())}\`\\.`;
  }

  const amountUsd = amount * priceFrom;
  const result = amountUsd / priceTo;

  const fromSym = fromRaw.toUpperCase();
  const toSym = toRaw.toUpperCase();
  const amountStr = esc(fmt(amount));
  const resultStr = esc(fmt(result));
  const usdStr = esc(fmt(amountUsd));
  const fromPriceStr = esc(fmt(priceFrom));
  const toPriceStr = esc(fmt(priceTo));

  return (
    `💱 *تحويل العملات الرقمية*\n` +
    `━━━━━━━━━━━━━━━━━━\n` +
    `🔄 \`${amountStr} ${esc(fromSym)}\` ← → \`${resultStr} ${esc(toSym)}\`\n` +
    `━━━━━━━━━━━━━━━━━━\n` +
    `💵 القيمة بالدولار: \`$${usdStr}\`\n` +
    `📌 سعر ${esc(fromSym)}: \`$${fromPriceStr}\`\n` +
    `📌 سعر ${esc(toSym)}: \`$${toPriceStr}\`\n` +
    `━━━━━━━━━━━━━━━━━━\n` +
    `🕐 _الأسعار من CoinGecko_`
  );
}

// ─── Calculator ──────────────────────────────────────────────────────────────

const MATH_RE = /^[\d+\-*/().^%\s,]+$/;

function calculate(expression: string): string | null {
  const clean = expression.trim();
  if (!MATH_RE.test(clean)) return null;
  try {
    const result = math.evaluate(clean);
    if (result === undefined || result === null) return null;
    const formatted = esc(math.format(result, { precision: 10 }));
    const cleanExpr = esc(clean);
    return (
      `🧮 *نتيجة الحساب*\n` +
      `━━━━━━━━━━━━━━━━\n` +
      `📝 العملية: \`${cleanExpr}\`\n` +
      `✅ النتيجة: *${formatted}*`
    );
  } catch {
    return null;
  }
}

// ─── Messages ─────────────────────────────────────────────────────────────────

const WELCOME_MSG =
  `👋 *أهلاً\\! أنا بوت الحاسبة والعملات الرقمية* 🤖\n` +
  `━━━━━━━━━━━━━━━━━━\n\n` +
  `🧮 *حاسبة رياضية*\n` +
  `فقط اكتب العملية مباشرة:\n` +
  `\`250 \\* 4 \\+ 100\`\n\n` +
  `💱 *تحويل العملات الرقمية*\n` +
  `اكتب بهذا الشكل:\n` +
  `\`5 usdt to ltc\`\n` +
  `\`0\\.5 btc to eth\`\n` +
  `\`100 sol to usdt\`\n\n` +
  `━━━━━━━━━━━━━━━━━━\n` +
  `📋 /help لقائمة العملات المدعومة`;

const HELP_MSG =
  `📋 *دليل الاستخدام*\n` +
  `━━━━━━━━━━━━━━━━━━\n\n` +
  `🧮 *الحاسبة — اكتب مباشرة:*\n` +
  `\`100 \\* 5 \\+ 20\`\n` +
  `\`sqrt\\(256\\)\`  →  الجذر التربيعي\n` +
  `\`2 \\^ 10\`  →  الأسس\n` +
  `\`1500 / 3 \\* 0\\.85\`\n\n` +
  `💱 *تحويل العملات — اكتب مباشرة:*\n` +
  `\`5 usdt to ltc\`\n` +
  `\`0\\.5 btc to eth\`\n` +
  `\`100 sol to usdt\`\n` +
  `\`1000 usdc to bnb\`\n\n` +
  `🪙 *العملات المدعومة:*\n` +
  `BTC · ETH · BNB · SOL · ADA · XRP\n` +
  `DOGE · DOT · MATIC · AVAX · LINK · LTC\n` +
  `SHIB · UNI · ATOM · TRX · TON · NEAR\n` +
  `USDT · USDC · BUSD · DAI · ARB · OP\n\n` +
  `━━━━━━━━━━━━━━━━━━\n` +
  `💡 يعمل في المحادثات الخاصة والمجموعات بدون أوامر\\.`;

// ─── Bot Entry ────────────────────────────────────────────────────────────────

export function startBot(): void {
  const token = process.env["TELEGRAM_BOT_TOKEN"];
  if (!token) {
    logger.warn("TELEGRAM_BOT_TOKEN not set — bot will not start");
    return;
  }

  const bot = new TelegramBot(token, { polling: true });
  logger.info("Telegram bot starting…");

  const send = (chatId: number, text: string) =>
    bot
      .sendMessage(chatId, text, {
        parse_mode: "MarkdownV2",
        disable_web_page_preview: true,
      } as Parameters<typeof bot.sendMessage>[2])
      .catch((err: unknown) =>
        logger.error({ err, chatId }, "Failed to send message")
      );

  bot.onText(/\/start/, (msg) => send(msg.chat.id, WELCOME_MSG));
  bot.onText(/\/help/, (msg) => send(msg.chat.id, HELP_MSG));

  bot.on("message", async (msg) => {
    const text = msg.text?.trim();
    if (!text || text.startsWith("/")) return;

    // 1. Try crypto conversion: "5 usdt to ltc"
    const convMatch = text.match(CONVERT_RE);
    if (convMatch) {
      const amount = parseFloat(convMatch[1]!.replace(",", "."));
      const from = convMatch[2]!;
      const to = convMatch[3]!;
      if (!isNaN(amount) && amount > 0) {
        const reply = await convertCrypto(amount, from, to);
        await send(msg.chat.id, reply);
        return;
      }
    }

    // 2. Try math calculation
    const calcResult = calculate(text);
    if (calcResult) {
      await send(msg.chat.id, calcResult);
      return;
    }

    // 3. In groups: stay silent for unrecognized messages
    if (msg.chat.type !== "private") return;

    // 4. In private: show hint
    await send(
      msg.chat.id,
      `❓ *لم أفهم رسالتك*\n\n` +
        `جرب:\n` +
        `💱 تحويل: \`5 usdt to ltc\`\n` +
        `🧮 حساب: \`250 \\* 4 \\+ 100\`\n\n` +
        `/help لمزيد من الأمثلة`
    );
  });

  bot.on("polling_error", (err) =>
    logger.error({ err }, "Telegram polling error")
  );

  logger.info("Telegram bot ready");
}
