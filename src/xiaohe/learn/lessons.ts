export const lessons = [
  {
    name: "01  同一个韵",
    tip: "第二键都按 S，听听起音怎样改变词义。",
    words: [
      ["me", "我（宾格）"],
      ["he", "他"],
      ["we", "我们"],
      ["see", "看见"],
      ["tea", "茶"],
    ],
  },
  {
    name: "02  换个韵",
    tip: "先记住起音，再换第二键。注意 go 和 no 的共同韵部。",
    words: [
      ["my", "我的"],
      ["hi", "你好"],
      ["go", "去"],
      ["no", "不"],
      ["you", "你"],
    ],
  },
  {
    name: "03  元音开头",
    tip: "先按 O，表示这个词直接从元音开始。",
    words: [
      ["I", "我"],
      ["in", "在里面"],
      ["ice", "冰"],
      ["am", "是（与 I 连用）"],
      ["eat", "吃"],
    ],
  },
  {
    name: "04  补尾音",
    tip: "先打两键，再用 Shift 补尾音。屏幕上也能点 ⇧。",
    words: [
      ["cat", "猫"],
      ["dog", "狗"],
      ["book", "书"],
      ["night", "夜晚"],
      ["help", "帮助"],
    ],
  },
  {
    name: "05  分音节",
    tip: "每次只看当前音节，先慢后快。⇧ 在韵部前可以补起音。",
    words: [
      ["hello", "你好"],
      ["happy", "快乐的"],
      ["music", "音乐"],
      ["computer", "电脑"],
      ["communication", "沟通"],
    ],
  },
];
export const cantoLessons = [
  {
    name: "01  打招呼",
    tip: "按粤拼字母，再按 1 到 6 选择声调。",
    words: [
      ["你", "你"],
      ["好", "好"],
      ["我", "我"],
      ["早晨", "早上好"],
      ["多謝", "谢谢"],
    ],
  },
  {
    name: "02  六个声调",
    tip: "相同的 si，最后一键改变音高走向和意思。",
    words: [
      ["詩", "诗"],
      ["史", "历史"],
      ["試", "尝试"],
      ["時", "时间"],
      ["市", "市场"],
      ["事", "事情"],
    ],
  },
  {
    name: "03  日常用语",
    tip: "逐字拼读，再连成一句。",
    words: [
      ["你好", "你好"],
      ["唔該", "劳驾"],
      ["再見", "再见"],
      ["香港", "香港"],
      ["廣東話", "粤语"],
    ],
  },
];
export type RecordEntry = { wins: number; errors: number; due: number; streak: number };
export function recordResult(previous: RecordEntry | undefined, clean: boolean, now: number): RecordEntry {
  const streak = clean ? (previous?.streak ?? 0) + 1 : 0;
  const days = [0, 1, 3, 7, 14, 30][Math.min(5, streak)];
  return {
    streak,
    wins: (previous?.wins ?? 0) + Number(clean),
    errors: (previous?.errors ?? 0) + Number(!clean),
    due: now + days * 86400000,
  };
}
export const rows = ["1234567890", "QWERTYUIOP", "ASDFGHJKL;", "ZXCVBNM,./"];
export function asKey(code: string) {
  const special: Record<string, string> = { Semicolon: ";", Comma: ",", Period: ".", Slash: "/" };
  return special[code] ?? (/^(Key[A-Z]|Digit\d|Numpad\d)$/.test(code) ? code.at(-1)! : "");
}
