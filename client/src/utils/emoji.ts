const EMOJI_SHORTCODES: Record<string, string> = {
  robot: "🤖",
  bot: "🤖",
  fire: "🔥",
  flame: "🔥",
  lit: "🔥",
  rocket: "🚀",
  sparkles: "✨",
  sparkle: "✨",
  tada: "🎉",
  party: "🎉",
  popper: "🎉",
  confetti: "🎊",
  confetti_ball: "🎊",
  bell: "🔔",
  alarm: "⏰",
  alarm_clock: "⏰",
  megaphone: "📢",
  loudspeaker: "📢",
  wave: "👋",
  clap: "👏",
  "100": "💯",
  star: "⭐",
  star2: "🌟",
  glowing_star: "🌟",
  zap: "⚡",
  lightning: "⚡",
  heart: "❤️",
  red_heart: "❤️",
  green_heart: "💚",
  blue_heart: "💙",
  purple_heart: "💜",
  sparkling_heart: "💖",
  warning: "⚠️",
  alert: "🚨",
  rotating_light: "🚨",
  check: "✅",
  white_check_mark: "✅",
  heavy_check_mark: "✔️",
  x: "❌",
  cross_mark: "❌",
  books: "📚",
  book: "📖",
  notebook: "📓",
  graduation_cap: "🎓",
  mortar_board: "🎓",
  cap: "🎓",
  calendar: "📅",
  date: "📅",
  clock: "🕒",
  hourglass: "⏳",
  trophy: "🏆",
  medal: "🏅",
  first_place: "🥇",
  gift: "🎁",
  eyes: "👀",
  bulb: "💡",
  idea: "💡",
  info: "ℹ️",
  lock: "🔒",
  unlock: "🔓",
  key: "🔑",
  shield: "🛡️",
  computer: "💻",
  laptop: "💻",
  iphone: "📱",
  phone: "📱",
  pin: "📌",
  pushpin: "📌",
  link: "🔗",
  camera: "📷",
  art: "🎨",
  music: "🎵",
  notes: "🎶",
  headphones: "🎧",
  sun: "☀️",
  sunny: "☀️",
  moon: "🌙",
  cloud: "☁️",
  rain: "🌧️",
  umbrella: "☔",
  snowflake: "❄️",
  smile: "😄",
  smiley: "😃",
  grin: "😁",
  grinning: "😀",
  joy: "😂",
  rofl: "🤣",
  wink: "😉",
  heart_eyes: "😍",
  sunglasses: "😎",
  cool: "😎",
  thinking: "🤔",
  mind_blown: "🤯",
  exploding_head: "🤯",
  thumbsup: "👍",
  "+1": "👍",
  thumbsdown: "👎",
  ok_hand: "👌",
  pray: "🙏",
  muscle: "💪",
  boom: "💥",
  collision: "💥",
  gem: "💎",
  crown: "👑",
  new: "🆕",
  up: "🆙",
  free: "🆓",
  sos: "🆘",
  skull: "💀",
  ghost: "👻",
  alien: "👾",
  space_invader: "👾",
  pizza: "🍕",
  coffee: "☕",
  cake: "🎂",
  balloon: "🎈",
  checkmark: "✅",
  announce: "📣",
  mega: "📣",
  target: "🎯",
  dart: "🎯",
  chart: "📈",
  chart_with_upwards_trend: "📈",
  bug: "🐛",
  wrench: "🔧",
  gear: "⚙️",
  magic: "🪄",
  wand: "🪄",
};

export const QUICK_ADMIN_EMOJIS = [
  "🤖",
  "🔥",
  "🎉",
  "🚀",
  "✨",
  "⚡",
  "📢",
  "🎓",
  "📅",
  "⚠️",
  "💚",
  "🆕",
] as const;

function codePointIfEmojiRange(cp: number): string | null {
  if (!Number.isInteger(cp) || cp < 0x2000 || cp > 0x10ffff) return null;
  if (cp >= 0xd800 && cp <= 0xdfff) return null;
  const isSymbolOrEmoji =
    (cp >= 0x2190 && cp <= 0x2bff) ||
    (cp >= 0x3000 && cp <= 0x32ff) ||
    (cp >= 0x1f000 && cp <= 0x1faff);
  if (!isSymbolOrEmoji) return null;
  try {
    return String.fromCodePoint(cp);
  } catch {
    return null;
  }
}

/**
 * Resolves :shortcode: tokens, Unicode escapes, U+XXXX notation, and numeric
 * HTML entities into native UTF-8 emojis while preserving existing emojis.
 */
export function resolveEmojis(raw?: string | null): string {
  if (!raw || typeof raw !== "string") return "";

  return raw
    .replace(/\\u([dD][89abAB][0-9a-fA-F]{2})\\u([dD][c-fC-F][0-9a-fA-F]{2})/g, (m, hi, lo) => {
      const hiVal = parseInt(hi, 16);
      const loVal = parseInt(lo, 16);
      const cp = ((hiVal - 0xd800) << 10) + (loVal - 0xdc00) + 0x10000;
      return codePointIfEmojiRange(cp) || m;
    })
    .replace(/\\u\{([0-9a-fA-F]{4,6})\}/g, (m, hex) => {
      return codePointIfEmojiRange(parseInt(hex, 16)) || m;
    })
    .replace(/\bU\+([0-9a-fA-F]{4,6})\b/g, (m, hex) => {
      return codePointIfEmojiRange(parseInt(hex, 16)) || m;
    })
    .replace(/&#(?:x([0-9a-fA-F]{4,6})|([0-9]{4,7}));/gi, (m, hex, dec) => {
      const cp = hex ? parseInt(hex, 16) : parseInt(dec, 10);
      return codePointIfEmojiRange(cp) || m;
    })
    .replace(/:([a-zA-Z0-9_+-]{1,32}):/g, (m, key) => {
      return EMOJI_SHORTCODES[key.toLowerCase()] || m;
    });
}
