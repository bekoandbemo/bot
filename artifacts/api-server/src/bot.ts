import TelegramBot from "node-telegram-bot-api";
import { create, all } from "mathjs";
import { logger } from "./lib/logger";

const math = create(all);
math.config({ number: "BigNumber", precision: 14 });

// ─── Helpers ─────────────────────────────────────────────────────────────────

function h(text: string): string {
  return String(text)
    .replace(/&/g, "&amp;")
    .replace(/</g, "&lt;")
    .replace(/>/g, "&gt;");
}

function b(text: string): string {
  return `<b>${h(text)}</b>`;
}

function code(text: string): string {
  return `<code>${h(text)}</code>`;
}

function fmt(n: number): string {
  if (n === 0) return "0";
  if (n >= 1_000_000_000) return `${(n / 1_000_000_000).toFixed(4)}B`;
  if (n >= 1_000_000) return `${(n / 1_000_000).toFixed(4)}M`;
  if (n >= 1_000)
    return n.toLocaleString("en-US", { maximumFractionDigits: 4 });
  if (n >= 1) return n.toFixed(6);
  if (n >= 0.000_001) return n.toFixed(8);
  return n.toFixed(10);
}

function fmtFiat(n: number, decimals = 2): string {
  return n.toLocaleString("en-US", {
    minimumFractionDigits: decimals,
    maximumFractionDigits: decimals,
  });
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
  return COIN_IDS[raw.toLowerCase().trim()] ?? null;
}

// ─── Fetch USD prices ─────────────────────────────────────────────────────────

async function fetchUsdPrices(
  ids: string[]
): Promise<Record<string, number> | null> {
  try {
    const res = await fetch(
      `https://api.coingecko.com/api/v3/simple/price?ids=${ids.join(",")}&vs_currencies=usd`,
      { signal: AbortSignal.timeout(8000) }
    );
    if (!res.ok) return null;
    const data = (await res.json()) as Record<string, { usd: number }>;
    const out: Record<string, number> = {};
    for (const id of ids) {
      if (data[id]?.usd) out[id] = data[id].usd;
    }
    return out;
  } catch {
    return null;
  }
}

// ─── Fiat Exchange Rates ──────────────────────────────────────────────────────

interface FiatRates {
  EGP: number;
  IQD: number;
  ILS: number;
}

async function fetchFiatRates(): Promise<FiatRates | null> {
  try {
    const res = await fetch("https://open.er-api.com/v6/latest/USD", {
      signal: AbortSignal.timeout(8000),
    });
    if (!res.ok) return null;
    const data = (await res.json()) as { rates: Record<string, number> };
    const r = data.rates;
    if (!r["EGP"] || !r["IQD"] || !r["ILS"]) return null;
    return { EGP: r["EGP"], IQD: r["IQD"], ILS: r["ILS"] };
  } catch {
    return null;
  }
}

// ─── Crypto → Fiat Price ──────────────────────────────────────────────────────

const FIAT_PRICE_RE = /^([\d.,]+)\s+([a-zA-Z]+)$/i;

async function cryptoToFiat(amount: number, coinRaw: string): Promise<string> {
  const coinId = resolveCoin(coinRaw);
  if (!coinId) return ""; // unknown coin → fall through

  const [prices, fiat] = await Promise.all([
    fetchUsdPrices([coinId]),
    fetchFiatRates(),
  ]);

  if (!prices || !prices[coinId]) {
    return `⚠️ ${b("لم أجد سعر")} ${code(coinRaw.toUpperCase())}. حاول مرة أخرى.`;
  }

  const usdPrice = prices[coinId]!;
  const totalUsd = amount * usdPrice;
  const sym = coinRaw.toUpperCase();

  let rows = `💵 ${b("دولار أمريكي:")} ${code("$" + fmtFiat(totalUsd))}\n`;

  if (fiat) {
    rows +=
      `🇪🇬 ${b("جنيه مصري:")} ${code(fmtFiat(totalUsd * fiat.EGP) + " EGP")}\n` +
      `🇮🇶 ${b("دينار عراقي:")} ${code(fmtFiat(totalUsd * fiat.IQD, 0) + " IQD")}\n` +
      `🇮🇱 ${b("شيكل إسرائيلي:")} ${code(fmtFiat(totalUsd * fiat.ILS) + " ILS")}\n`;
  } else {
    rows += `⚠️ <i>تعذّر جلب أسعار العملات المحلية</i>\n`;
  }

  return (
    `💰 ${b("سعر " + fmt(amount) + " " + sym)}\n` +
    `━━━━━━━━━━━━━━━━━━\n` +
    rows +
    `━━━━━━━━━━━━━━━━━━\n` +
    `📌 سعر ${sym}: ${code("$" + fmt(usdPrice))}\n` +
    `🕐 <i>CoinGecko · open.er-api.com</i>`
  );
}

// ─── Crypto → Crypto Conversion ───────────────────────────────────────────────

const CONVERT_RE =
  /^([\d.,]+)\s+([a-zA-Z]+)\s+(?:to|إلى|ل)\s+([a-zA-Z]+)$/i;

async function convertCrypto(
  amount: number,
  fromRaw: string,
  toRaw: string
): Promise<string> {
  const fromId = resolveCoin(fromRaw);
  const toId = resolveCoin(toRaw);

  if (!fromId)
    return `⚠️ ${b("عملة غير معروفة:")} ${code(fromRaw.toUpperCase())}`;
  if (!toId)
    return `⚠️ ${b("عملة غير معروفة:")} ${code(toRaw.toUpperCase())}`;

  const prices = await fetchUsdPrices(
    fromId === toId ? [fromId] : [fromId, toId]
  );

  if (!prices)
    return "⚠️ تعذّر الاتصال بخادم الأسعار. حاول مرة أخرى بعد لحظات.";

  const priceFrom = prices[fromId];
  const priceTo = prices[toId];

  if (!priceFrom)
    return `⚠️ لم يتم العثور على سعر ${code(fromRaw.toUpperCase())}`;
  if (!priceTo)
    return `⚠️ لم يتم العثور على سعر ${code(toRaw.toUpperCase())}`;

  const amountUsd = amount * priceFrom;
  const result = amountUsd / priceTo;
  const fromSym = fromRaw.toUpperCase();
  const toSym = toRaw.toUpperCase();

  return (
    `💱 ${b("تحويل العملات الرقمية")}\n` +
    `━━━━━━━━━━━━━━━━━━\n` +
    `🔄 ${code(fmt(amount) + " " + fromSym)} ← → ${code(fmt(result) + " " + toSym)}\n` +
    `━━━━━━━━━━━━━━━━━━\n` +
    `💵 القيمة بالدولار: ${code("$" + fmt(amountUsd))}\n` +
    `📌 سعر ${fromSym}: ${code("$" + fmt(priceFrom))}\n` +
    `📌 سعر ${toSym}: ${code("$" + fmt(priceTo))}\n` +
    `━━━━━━━━━━━━━━━━━━\n` +
    `🕐 <i>الأسعار من CoinGecko</i>`
  );
}

// ─── Calculator ───────────────────────────────────────────────────────────────

const MATH_RE = /^[\d+\-*/().^%\s,]+$/;

function calculate(expression: string): string | null {
  const clean = expression.trim();
  if (!MATH_RE.test(clean)) return null;
  try {
    const result = math.evaluate(clean);
    if (result === undefined || result === null) return null;
    const formatted = math.format(result, { precision: 10 });
    return (
      `🧮 ${b("نتيجة الحساب")}\n` +
      `━━━━━━━━━━━━━━━━\n` +
      `📝 العملية: ${code(clean)}\n` +
      `✅ النتيجة: ${b(formatted)}`
    );
  } catch {
    return null;
  }
}

// ─── Static messages ──────────────────────────────────────────────────────────

const WELCOME_MSG =
  `👋 ${b("أهلاً! أنا بوت الحاسبة والعملات الرقمية")} 🤖\n` +
  `━━━━━━━━━━━━━━━━━━\n\n` +
  `💰 ${b("سعر العملة بـ ج.م · دينار · شيكل")}\n` +
  `${code("5 usdt")}  أو  ${code("0.5 btc")}  أو  ${code("100 eth")}\n\n` +
  `💱 ${b("تحويل بين العملات الرقمية")}\n` +
  `${code("5 usdt to ltc")}\n` +
  `${code("0.5 btc to eth")}\n\n` +
  `🧮 ${b("حاسبة رياضية")}\n` +
  `${code("250 * 4 + 100")}  أو  ${code("sqrt(144)")}\n\n` +
  `━━━━━━━━━━━━━━━━━━\n` +
  `📋 /help لقائمة العملات المدعومة`;

const HELP_MSG =
  `📋 ${b("دليل الاستخدام")}\n` +
  `━━━━━━━━━━━━━━━━━━\n\n` +
  `💰 ${b("سعر عملة — اكتب مباشرة:")}\n` +
  `${code("5 usdt")} → السعر بالدولار والجنيه والدينار والشيكل\n` +
  `${code("0.5 btc")}\n` +
  `${code("100 eth")}\n\n` +
  `💱 ${b("تحويل بين العملات — اكتب مباشرة:")}\n` +
  `${code("5 usdt to ltc")}\n` +
  `${code("0.5 btc to eth")}\n` +
  `${code("100 sol to usdt")}\n\n` +
  `🧮 ${b("الحاسبة — اكتب مباشرة:")}\n` +
  `${code("100 * 5 + 20")}\n` +
  `${code("sqrt(256)")}  →  الجذر التربيعي\n` +
  `${code("2 ^ 10")}  →  الأسس\n\n` +
  `🪙 ${b("العملات المدعومة:")}\n` +
  `BTC · ETH · BNB · SOL · ADA · XRP\n` +
  `DOGE · DOT · MATIC · AVAX · LINK · LTC\n` +
  `SHIB · UNI · ATOM · TRX · TON · NEAR\n` +
  `USDT · USDC · BUSD · DAI · ARB · OP\n\n` +
  `━━━━━━━━━━━━━━━━━━\n` +
  `💡 يعمل في المحادثات الخاصة والمجموعات بدون أوامر.`;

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
        parse_mode: "HTML",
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

    // 1. Crypto conversion: "5 usdt to ltc"
    const convMatch = text.match(CONVERT_RE);
    if (convMatch) {
      const amount = parseFloat(convMatch[1]!.replace(",", "."));
      const from = convMatch[2]!;
      const to = convMatch[3]!;
      if (!isNaN(amount) && amount > 0) {
        await send(msg.chat.id, await convertCrypto(amount, from, to));
        return;
      }
    }

    // 2. Single crypto → fiat: "5 usdt"
    const fiatMatch = text.match(FIAT_PRICE_RE);
    if (fiatMatch) {
      const amount = parseFloat(fiatMatch[1]!.replace(",", "."));
      const coin = fiatMatch[2]!;
      if (!isNaN(amount) && amount > 0) {
        const reply = await cryptoToFiat(amount, coin);
        if (reply) {
          await send(msg.chat.id, reply);
          return;
        }
      }
    }

    // 3. Math calculation
    const calcResult = calculate(text);
    if (calcResult) {
      await send(msg.chat.id, calcResult);
      return;
    }

    // 4. Groups: stay silent
    if (msg.chat.type !== "private") return;

    // 5. Private: hint
    await send(
      msg.chat.id,
      `❓ ${b("لم أفهم رسالتك")}\n\n` +
        `جرب:\n` +
        `💰 سعر: ${code("5 usdt")} أو ${code("0.5 btc")}\n` +
        `💱 تحويل: ${code("5 usdt to ltc")}\n` +
        `🧮 حساب: ${code("250 * 4 + 100")}\n\n` +
        `/help لمزيد من الأمثلة`
    );
  });

  bot.on("polling_error", (err) =>
    logger.error({ err }, "Telegram polling error")
  );

  logger.info("Telegram bot ready");
}
