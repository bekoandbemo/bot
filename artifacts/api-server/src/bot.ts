import TelegramBot from "node-telegram-bot-api";
import { create, all } from "mathjs";
import { logger } from "./lib/logger";
import nodeFetch from "node-fetch";
import { HttpsProxyAgent } from "https-proxy-agent";
import { SocksProxyAgent } from "socks-proxy-agent";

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

// ─── Proxy Risk Check ─────────────────────────────────────────────────────────

const IPQS_API_KEY = "8fVyYv44oB6UADkyRDEmlmWAo46AGUG7";

async function checkProxy(rawInput: string): Promise<string> {
  const ip = rawInput.split(":")[0]!.trim();
  try {
    const res = await fetch(
      `https://ipqualityscore.com/api/json/ip/${IPQS_API_KEY}/${encodeURIComponent(ip)}`,
      { signal: AbortSignal.timeout(10000) }
    );
    if (!res.ok) return "⚠️ تعذّر الاتصال بخادم الفحص.";
    const data = (await res.json()) as Record<string, unknown>;

    if (!data["success"])
      return `⚠️ ${String(data["message"] || "حدث خطأ في الفحص.")}`;

    const fraudScore = Number(data["fraud_score"] ?? 0);
    const isProxy = data["proxy"] ? "✅ نعم" : "❌ لا";
    const isVPN = data["vpn"] ? "✅ نعم" : "❌ لا";
    const isTOR = data["tor"] ? "✅ نعم" : "❌ لا";
    const recentAbuse = data["recent_abuse"] ? "⚠️ نعم" : "✅ لا";
    const botStatus = data["bot_status"] ? "⚠️ نعم" : "✅ لا";
    const country = String(data["country_code"] || "غير معروف");
    const city = String(data["city"] || "غير معروف");
    const isp = String(data["ISP"] || "غير معروف");

    let riskLevel = "";
    if (fraudScore >= 75) riskLevel = "🔴 عالي جداً";
    else if (fraudScore >= 50) riskLevel = "🟠 عالي";
    else if (fraudScore >= 25) riskLevel = "🟡 متوسط";
    else riskLevel = "🟢 منخفض";

    return (
      `🔍 ${b("نتيجة فحص الـ Proxy")}\n` +
      `━━━━━━━━━━━━━━━━━━\n` +
      `🌐 ${b("IP:")} ${code(ip)}\n` +
      `📍 ${b("الدولة:")} ${code(country)}\n` +
      `🏙️ ${b("المدينة:")} ${code(city)}\n` +
      `🏢 ${b("المزود:")} ${code(isp)}\n` +
      `━━━━━━━━━━━━━━━━━━\n` +
      `⚠️ ${b("مستوى الخطر:")} ${riskLevel} ${code("(" + fraudScore + "/100)")}\n` +
      `🔒 ${b("Proxy:")} ${isProxy}\n` +
      `🔑 ${b("VPN:")} ${isVPN}\n` +
      `🧅 ${b("TOR:")} ${isTOR}\n` +
      `🚨 ${b("إساءة حديثة:")} ${recentAbuse}\n` +
      `🤖 ${b("بوت:")} ${botStatus}\n` +
      `━━━━━━━━━━━━━━━━━━`
    );
  } catch {
    return "⚠️ تعذّر الاتصال بخادم الفحص. حاول مرة أخرى.";
  }
}

// ─── IP Check through Proxy ───────────────────────────────────────────────────

interface ProxySession {
  step: "type" | "host" | "auth";
  proxyType?: "http" | "socks5";
  host?: string;
}

const proxySessions = new Map<number, ProxySession>();

async function runProxyCheck(proxyUrl: string): Promise<string> {
  try {
    const isSocks = proxyUrl.startsWith("socks");
    const agent = isSocks
      ? new SocksProxyAgent(proxyUrl)
      : new HttpsProxyAgent(proxyUrl);

    const res = await nodeFetch("https://ipinfo.io/json", {
      agent,
      signal: AbortSignal.timeout(12000) as never,
    });

    if (!res.ok) return "⚠️ البروكسي لم يستجب أو محظور.";
    const data = (await res.json()) as Record<string, string>;

    const ip = data["ip"] ?? "غير معروف";
    const city = data["city"] ?? "غير معروف";
    const region = data["region"] ?? "غير معروف";
    const country = data["country"] ?? "غير معروف";
    const org = data["org"] ?? "غير معروف";
    const timezone = data["timezone"] ?? "غير معروف";

    return (
      `🌐 ${b("نتيجة فحص البروكسي")}\n` +
      `━━━━━━━━━━━━━━━━━━\n` +
      `🟢 ${b("IP الظاهر:")} ${code(ip)}\n` +
      `🌍 ${b("الدولة:")} ${code(country)}\n` +
      `🏙️ ${b("المدينة:")} ${code(city)} - ${code(region)}\n` +
      `🏢 ${b("المزود:")} ${code(org)}\n` +
      `🕐 ${b("التوقيت:")} ${code(timezone)}\n` +
      `━━━━━━━━━━━━━━━━━━`
    );
  } catch {
    return "⚠️ البروكسي لم يستجب أو غير صالح. تأكد من صحة البروكسي.";
  }
}

// ─── Coin map (CryptoCompare symbols) ────────────────────────────────────────

const STABLECOINS = new Set([
  "usdt", "usdc", "busd", "dai", "tether", "usd-coin", "binance-usd",
]);

const COIN_SYMBOLS: Record<string, string> = {
  btc: "BTC", bitcoin: "BTC",
  eth: "ETH", ethereum: "ETH",
  bnb: "BNB",
  sol: "SOL", solana: "SOL",
  ada: "ADA", cardano: "ADA",
  xrp: "XRP", ripple: "XRP",
  doge: "DOGE", dogecoin: "DOGE",
  dot: "DOT",
  matic: "MATIC",
  avax: "AVAX",
  link: "LINK",
  ltc: "LTC", litecoin: "LTC",
  shib: "SHIB",
  uni: "UNI",
  atom: "ATOM",
  trx: "TRX",
  near: "NEAR",
  apt: "APT",
  arb: "ARB",
  op: "OP",
  inj: "INJ",
  ton: "TON",
  fil: "FIL",
  hbar: "HBAR",
  xlm: "XLM",
  icp: "ICP",
};

function resolveCoin(raw: string): string | null {
  const lower = raw.toLowerCase().trim();
  if (STABLECOINS.has(lower)) return "STABLE";
  return COIN_SYMBOLS[lower] ?? null;
}

// ─── Fetch USD price (CryptoCompare) ─────────────────────────────────────────

async function fetchUsdPrice(symbol: string): Promise<number | null> {
  if (symbol === "STABLE") return 1;
  try {
    const res = await fetch(
      `https://min-api.cryptocompare.com/data/price?fsym=${symbol}&tsyms=USD`,
      { signal: AbortSignal.timeout(8000) }
    );
    if (!res.ok) return null;
    const data = (await res.json()) as { USD?: number };
    return data.USD ?? null;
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
  const symbol = resolveCoin(coinRaw);
  if (!symbol) return ""; // unknown coin → fall through

  const [usdPrice, fiat] = await Promise.all([
    fetchUsdPrice(symbol),
    fetchFiatRates(),
  ]);

  if (usdPrice === null) {
    return `⚠️ ${b("لم أجد سعر")} ${code(coinRaw.toUpperCase())}. حاول مرة أخرى.`;
  }

  const totalUsd = amount * usdPrice;
  const sym = coinRaw.toUpperCase();

  let rows = `💵 ${b("دولار أمريكي:")} ${code("$" + fmtFiat(totalUsd))}\n`;

  if (fiat) {
    rows +=
      `🇪🇬 ${b("جنيه مصري:")} ${code(fmtFiat(totalUsd * fiat.EGP) + " EGP")}\n` +
      `🇮🇶 ${b("دينار عراقي:")} ${code(fmtFiat(totalUsd * fiat.IQD, 0) + " IQD")}\n` +
      `🇵🇸 ${b("شيكل فلسطيني:")} ${code(fmtFiat(totalUsd * fiat.ILS) + " ILS")}\n`;
  } else {
    rows += `⚠️ <i>تعذّر جلب أسعار العملات المحلية</i>\n`;
  }

  return (
    `💰 ${b("سعر " + fmt(amount) + " " + sym)}\n` +
    `━━━━━━━━━━━━━━━━━━\n` +
    rows +
    `━━━━━━━━━━━━━━━━━━`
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
  const fromSymbol = resolveCoin(fromRaw);
  const toSymbol = resolveCoin(toRaw);

  if (!fromSymbol)
    return `⚠️ ${b("عملة غير معروفة:")} ${code(fromRaw.toUpperCase())}`;
  if (!toSymbol)
    return `⚠️ ${b("عملة غير معروفة:")} ${code(toRaw.toUpperCase())}`;

  const [priceFrom, priceTo] = await Promise.all([
    fetchUsdPrice(fromSymbol),
    fetchUsdPrice(toSymbol),
  ]);

  if (priceFrom === null)
    return `⚠️ لم يتم العثور على سعر ${code(fromRaw.toUpperCase())}`;
  if (priceTo === null)
    return `⚠️ لم يتم العثور على سعر ${code(toRaw.toUpperCase())}`;

  const amountUsd = amount * priceFrom;
  const result = amountUsd / priceTo;
  const fromSym = fromRaw.toUpperCase();
  const toSym = toRaw.toUpperCase();

  return (
    `💱 ${b("تحويل العملات الرقمية")}\n` +
    `━━━━━━━━━━━━━━━━━━\n` +
    `💵 USD: ${code("$" + fmt(amountUsd))}\n` +
    `📌 ${fromSym}: ${code(fmt(amount))}\n` +
    `📌 ${toSym}: ${code(fmt(result))}\n` +
    `━━━━━━━━━━━━━━━━━━`
  );
}

// ─── Calculator ───────────────────────────────────────────────────────────────

const MATH_RE = /^[\d+\-*/().^%\s,]+$/;
const HAS_OPERATOR = /[+\-*/^%]/;

function calculate(expression: string): string | null {
  const clean = expression.trim();
  if (!MATH_RE.test(clean)) return null;
  if (!HAS_OPERATOR.test(clean)) return null;
  try {
    const result = math.evaluate(clean);
    if (result === undefined || result === null) return null;
    const num = Number(math.format(result, { notation: "fixed", precision: 14 }));
    const formatted = isNaN(num)
      ? math.format(result, { precision: 10 })
      : num.toLocaleString("en-US", { maximumFractionDigits: 8 });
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

  const send = (msg: TelegramBot.Message, text: string) =>
    bot
      .sendMessage(msg.chat.id, text, {
        parse_mode: "HTML",
        disable_web_page_preview: true,
        reply_to_message_id: msg.message_id,
      } as Parameters<typeof bot.sendMessage>[2])
      .catch((err: unknown) =>
        logger.error({ err, chatId: msg.chat.id }, "Failed to send message")
      );

  bot.onText(/\/start/, (msg) => send(msg, WELCOME_MSG));
  bot.onText(/\/help/, (msg) => send(msg, HELP_MSG));
  bot.onText(/\/ip/, async (msg) => {
    proxySessions.set(msg.from!.id, { step: "type" });
    await send(
      msg,
      `🌐 ${b("فحص IP عبر البروكسي")}\n` +
      `━━━━━━━━━━━━━━━━━━\n` +
      `ما نوع البروكسي؟\n\n` +
      `اكتب ${code("http")} أو ${code("socks5")}`
    );
  });

  bot.onText(/\/proxyrisk(?:\s+(.+))?/, async (msg, match) => {
    const input = match?.[1]?.trim();
    if (!input) {
      await send(
        msg,
        `⚠️ اكتب IP بعد الأمر\nمثال: ${code("/proxyrisk 1.2.3.4")}\nأو: ${code("/proxyrisk 1.2.3.4:8080")}`
      );
      return;
    }
    await send(msg, await checkProxy(input));
  });

  bot.on("message", async (msg) => {
    const text = msg.text?.trim();
    if (!text || text.startsWith("/")) return;

    // 0. Proxy session conversation
    const userId = msg.from?.id;
    if (userId && proxySessions.has(userId)) {
      const session = proxySessions.get(userId)!;

      if (session.step === "type") {
        const t = text.toLowerCase();
        if (t === "http" || t === "socks5") {
          session.proxyType = t;
          session.step = "host";
          await send(msg, `📡 ابعت ${b("IP والبورت")}\nمثال: ${code("1.2.3.4:8080")}`);
        } else {
          await send(msg, `⚠️ اكتب ${code("http")} أو ${code("socks5")} بس`);
        }
        return;
      }

      if (session.step === "host") {
        session.host = text;
        session.step = "auth";
        await send(
          msg,
          `🔐 هل فيه يوزر وباسورد؟\n` +
          `لو آه ابعت: ${code("username:password")}\n` +
          `لو لأ ابعت: ${code("لا")}`
        );
        return;
      }

      if (session.step === "auth") {
        proxySessions.delete(userId);
        const host = session.host!;
        const type = session.proxyType!;
        let proxyUrl: string;

        if (text === "لا" || text === "la" || text === "no") {
          proxyUrl = type === "socks5" ? `socks5://${host}` : `http://${host}`;
        } else {
          proxyUrl = type === "socks5"
            ? `socks5://${text}@${host}`
            : `http://${text}@${host}`;
        }

        await send(msg, `⏳ جاري الفحص...`);
        await send(msg, await runProxyCheck(proxyUrl));
        return;
      }
    }

    // 1. Crypto conversion: "5 usdt to ltc"
    const convMatch = text.match(CONVERT_RE);
    if (convMatch) {
      const amount = parseFloat(convMatch[1]!.replace(",", "."));
      const from = convMatch[2]!;
      const to = convMatch[3]!;
      if (!isNaN(amount) && amount > 0) {
        await send(msg, await convertCrypto(amount, from, to));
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
          await send(msg, reply);
          return;
        }
      }
    }

    // 3. Math calculation
    const calcResult = calculate(text);
    if (calcResult) {
      await send(msg, calcResult);
      return;
    }

    // 4. Groups: stay silent
    if (msg.chat.type !== "private") return;

    // 5. Private: hint
    await send(
      msg,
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
