export interface EmojiCategory {
  id: string;
  label: string;
  emojis: readonly string[];
}

export const CHAT_EMOJI_CATEGORIES: readonly EmojiCategory[] = [
  {
    id: "popular",
    label: "常用",
    emojis: [
      "😊", "😄", "😁", "🤣", "😂", "🥰", "😍", "😘",
      "😉", "🤗", "🥳", "😎", "🤩", "😇", "🫡", "🤝",
      "👍", "👌", "✌️", "🙏", "❤️", "🔥", "🎉", "💯",
      "✨", "🌟", "💪", "👏", "🫶", "🙌", "🫶", "💐",
    ],
  },
  {
    id: "mood",
    label: "表情",
    emojis: [
      "🥹", "😅", "🤔", "🤭", "😌", "😴", "😮", "😲",
      "🥺", "😭", "😤", "🤦", "🤷", "🥲", "🫣", "😋",
      "🤪", "😜", "😇", "🤓", "🫠", "😬", "🙏", "💖",
    ],
  },
];

export const CHAT_KAOMOJI_PRESETS: readonly string[] = [
  "(*^▽^*)",
  "ヽ(✿ﾟ▽ﾟ)ノ",
  "(๑•̀ㅂ•́)و✧",
  "(つ´ω`)つ",
  "o(*￣︶￣*)o",
  "(´▽｀)",
  "(づ￣ ³￣)づ",
  "♪(^∇^*)",
  "(≧▽≦)/",
  "(｡･ω･｡)ﾉ♡",
  "( •̀ ω •́ )✧",
  "ヽ(>∀<☆)ノ",
  "(●'◡'●)",
  "ヾ(≧▽≦*)o",
  "(～￣▽￣)～",
  "✧*｡٩(ˊᗜˋ*)و✧*｡",
];
