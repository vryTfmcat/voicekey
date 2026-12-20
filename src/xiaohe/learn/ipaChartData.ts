export type VowelInfo = {
  key: string;
  ipa: string;
  x: number;
  y: number;
  features: string;
  tip: string;
  words: string[];
  compare?: string;
};

export type DiphthongInfo = {
  key: string;
  ipa: string;
  from: [number, number];
  to: [number, number];
  features: string;
  tip: string;
  words: string[];
  compare?: string;
};

export type ConsonantInfo = {
  key: string;
  ipa: string;
  place: ConsonantPlace;
  manner: ConsonantManner;
  voiced: boolean;
  tip: string;
  words: string[];
};

export type ContrastSet = {
  id: string;
  label: string;
  keys: string;
  pairs: [string, string][];
  note: string;
};

export const CONSONANT_PLACES = ["双唇", "唇齿", "齿", "齿龈", "龈后", "硬腭", "软腭", "声门"] as const;
export const CONSONANT_MANNERS = ["塞音", "鼻音", "擦音", "塞擦", "近音"] as const;
export type ConsonantPlace = (typeof CONSONANT_PLACES)[number];
export type ConsonantManner = (typeof CONSONANT_MANNERS)[number];

// Coordinates are percentages inside the IPA vowel quadrilateral
// matching [15,14] -> [86,14] -> [86,86] -> [51,86].
export const MONOPHTHONGS: VowelInfo[] = [
  {
    key: "S",
    ipa: "i",
    x: 15,
    y: 14,
    features: "高 · 前 · 不圆唇 · 紧",
    tip: "舌前高抬贴近硬腭，嘴角微展，音长饱满。",
    words: ["sheep", "me", "see"],
    compare: "J",
  },
  {
    key: "J",
    ipa: "ɪ",
    x: 28,
    y: 27,
    features: "次高 · 次前 · 不圆唇 · 松",
    tip: "比 /i/ 略低略后，口腔放松、发声更短促。",
    words: ["ship", "lip", "pick"],
    compare: "S",
  },
  {
    key: "E",
    ipa: "ɛ",
    x: 39,
    y: 62,
    features: "半低 · 前 · 不圆唇",
    tip: "嘴自然微张，舌前中低位，比 /æ/ 开口小。",
    words: ["bed", "head", "red"],
    compare: "A",
  },
  {
    key: "A",
    ipa: "æ",
    x: 44,
    y: 75,
    features: "次低 · 前 · 不圆唇",
    tip: "下巴明显下沉，嘴角向两侧拉开，舌前压低。",
    words: ["bad", "cat", "hat"],
    compare: "E",
  },
  {
    key: "U",
    ipa: "u",
    x: 86,
    y: 14,
    features: "高 · 后 · 圆唇 · 紧",
    tip: "舌后高抬，双唇收圆前突，持续稳定。",
    words: ["too", "you", "food"],
    compare: "G",
  },
  {
    key: "G",
    ipa: "ʊ",
    x: 74,
    y: 27,
    features: "次高 · 次后 · 圆唇 · 松",
    tip: "比 /u/ 放松、圆唇更轻，舌位略低略靠央。",
    words: ["book", "good", "look"],
    compare: "U",
  },
  {
    key: "F",
    ipa: "ə",
    x: 54,
    y: 49,
    features: "中 · 央 · 非重读央元音",
    tip: "舌头完全放松在口腔中央，轻短自然。",
    words: ["about", "ago", "the"],
    compare: "V",
  },
  {
    key: ";",
    ipa: "ɚ",
    x: 65,
    y: 49,
    features: "中 · 央 · 卷舌（非重读）",
    tip: "在 /ə/ 基础上舌尖轻卷或舌根微缩，用于非重读音节。",
    words: ["water", "better", "paper"],
    compare: "R",
  },
  {
    key: "R",
    ipa: "ɝ",
    x: 62,
    y: 62,
    features: "半低 · 央 · 卷舌（重读）",
    tip: "重读卷舌央元音，舌体紧张后缩并伴随卷舌色彩。",
    words: ["bird", "word", "her"],
    compare: ";",
  },
  {
    key: "V",
    ipa: "ʌ",
    x: 77,
    y: 62,
    features: "半低 · 央后 · 不圆唇",
    tip: "短促自然开口，舌居中偏后，嘴唇不收圆。",
    words: ["cup", "luck", "bus"],
    compare: "Q",
  },
  {
    key: "B",
    ipa: "ɔ",
    x: 89,
    y: 62,
    features: "半低 · 后 · 圆唇",
    tip: "舌后半低位，双唇适度收圆。",
    words: ["dog", "law", "all"],
    compare: "Q",
  },
  {
    key: "Q",
    ipa: "ɑ",
    x: 86,
    y: 86,
    features: "低 · 后 · 不圆唇",
    tip: "口腔打开幅度大，舌身放平靠后，双唇不圆。",
    words: ["hot", "not", "lot"],
    compare: "V",
  },
];

export const DIPHTHONGS: DiphthongInfo[] = [
  {
    key: "H",
    ipa: "eɪ",
    from: [27, 38],
    to: [28, 27],
    features: "双元音 · 前中 → 次高",
    tip: "从半高前元音向 /ɪ/ 顺滑抬升。",
    words: ["day", "say", "name"],
    compare: "E",
  },
  {
    key: "I",
    ipa: "aɪ",
    from: [51, 86],
    to: [28, 27],
    features: "双元音 · 低前 → 次高前",
    tip: "开口较大起音，舌前快速向 /ɪ/ 上滑。",
    words: ["my", "hi", "night"],
    compare: "A",
  },
  {
    key: "O",
    ipa: "oʊ",
    from: [86, 38],
    to: [74, 27],
    features: "双元音 · 后中 → 次高后",
    tip: "后圆唇起音，结尾双唇进一步收圆滑向 /ʊ/。",
    words: ["go", "no", "know"],
    compare: "B",
  },
  {
    key: "P",
    ipa: "ɔɪ",
    from: [86, 62],
    to: [28, 27],
    features: "双元音 · 后圆唇 → 次高前",
    tip: "先圆唇发 /ɔ/，再迅速展唇滑向 /ɪ/。",
    words: ["boy", "toy", "voice"],
    compare: "O",
  },
  {
    key: "W",
    ipa: "aʊ",
    from: [51, 86],
    to: [74, 27],
    features: "双元音 · 低前 → 次高后圆",
    tip: "大开口起音，双唇收圆向 /ʊ/ 滑动。",
    words: ["now", "how", "down"],
    compare: "Q",
  },
];

export const CONSONANTS: ConsonantInfo[] = [
  { key: "P", ipa: "p", place: "双唇", manner: "塞音", voiced: false, tip: "双唇闭紧后突然爆破，不带声带振动。", words: ["pen", "pay"] },
  { key: "B", ipa: "b", place: "双唇", manner: "塞音", voiced: true, tip: "双唇闭紧后爆破，伴随声带振动。", words: ["be", "boy"] },
  { key: "T", ipa: "t", place: "齿龈", manner: "塞音", voiced: false, tip: "舌尖抵上齿龈后释放气流，清音。", words: ["tea", "two"] },
  { key: "D", ipa: "d", place: "齿龈", manner: "塞音", voiced: true, tip: "舌尖抵上齿龈后释放，浊音。", words: ["day", "do"] },
  { key: "K", ipa: "k", place: "软腭", manner: "塞音", voiced: false, tip: "舌根抵软腭后突然放开，清音。", words: ["key", "cat"] },
  { key: "G", ipa: "ɡ", place: "软腭", manner: "塞音", voiced: true, tip: "舌根抵软腭后放开，浊音。", words: ["go", "good"] },
  { key: "M", ipa: "m", place: "双唇", manner: "鼻音", voiced: true, tip: "双唇闭合，气流从鼻腔流出。", words: ["me", "my"] },
  { key: "N", ipa: "n", place: "齿龈", manner: "鼻音", voiced: true, tip: "舌尖抵上齿龈，气流从鼻腔流出。", words: ["no", "now"] },
  { key: "A", ipa: "ŋ", place: "软腭", manner: "鼻音", voiced: true, tip: "舌根抵软腭，气流经鼻腔共鸣。", words: ["long", "song"] },
  { key: "F", ipa: "f", place: "唇齿", manner: "擦音", voiced: false, tip: "上齿轻触下唇吹气摩擦，清音。", words: ["for", "food"] },
  { key: "V", ipa: "v", place: "唇齿", manner: "擦音", voiced: true, tip: "上齿轻触下唇摩擦并振动声带。", words: ["voice", "very"] },
  { key: "Q", ipa: "θ", place: "齿", manner: "擦音", voiced: false, tip: "舌尖轻置于上下齿间吹气，清音。", words: ["think", "thin"] },
  { key: "U", ipa: "ð", place: "齿", manner: "擦音", voiced: true, tip: "舌尖轻置于上下齿间摩擦，浊音。", words: ["the", "this"] },
  { key: "S", ipa: "s", place: "齿龈", manner: "擦音", voiced: false, tip: "舌尖接近上齿龈留窄缝送气，清音。", words: ["see", "say"] },
  { key: "Z", ipa: "z", place: "齿龈", manner: "擦音", voiced: true, tip: "与 /s/ 舌位相同，伴随声带振动。", words: ["zoo", "zero"] },
  { key: "X", ipa: "ʃ", place: "龈后", manner: "擦音", voiced: false, tip: "舌叶接近龈后区，嘴唇微突吹气。", words: ["she", "ship"] },
  { key: "E", ipa: "ʒ", place: "龈后", manner: "擦音", voiced: true, tip: "与 /ʃ/ 舌位相同，伴随声带振动。", words: ["measure", "beige"] },
  { key: "H", ipa: "h", place: "声门", manner: "擦音", voiced: false, tip: "气流顺畅通过声门产生轻柔摩擦。", words: ["he", "hi"] },
  { key: "C", ipa: "tʃ", place: "龈后", manner: "塞擦", voiced: false, tip: "先短闭阻再释放为 /ʃ/ 摩擦，清音。", words: ["chat", "chip"] },
  { key: "J", ipa: "dʒ", place: "龈后", manner: "塞擦", voiced: true, tip: "与 /tʃ/ 相同，伴随声带振动。", words: ["joy", "job"] },
  { key: "W", ipa: "w", place: "双唇", manner: "近音", voiced: true, tip: "双唇收圆前突，舌后抬高后滑开。", words: ["we", "way"] },
  { key: "R", ipa: "ɹ", place: "齿龈", manner: "近音", voiced: true, tip: "舌尖微卷或舌体后缩，不触上腭。", words: ["read", "red"] },
  { key: "L", ipa: "l", place: "齿龈", manner: "近音", voiced: true, tip: "舌尖抵齿龈，气流从舌两侧流出。", words: ["like", "law"] },
  { key: "Y", ipa: "j", place: "硬腭", manner: "近音", voiced: true, tip: "舌前接近硬腭，快速向后方元音滑开。", words: ["you", "yes"] },
];

export const CONTRAST_SETS: ContrastSet[] = [
  {
    id: "is",
    label: "J /ɪ/ · S /i/",
    keys: "JS",
    pairs: [
      ["ship", "sheep"],
      ["lip", "leap"],
      ["pick", "peak"],
    ],
    note: "松紧前高元音：舌位高低与紧度差别",
  },
  {
    id: "ae",
    label: "A /æ/ · E /ɛ/",
    keys: "AE",
    pairs: [
      ["bad", "bed"],
      ["sat", "set"],
      ["bag", "beg"],
    ],
    note: "前元音开口度：/æ/ 下巴更低更展",
  },
  {
    id: "ug",
    label: "U /u/ · G /ʊ/",
    keys: "UG",
    pairs: [
      ["fool", "full"],
      ["pool", "pull"],
    ],
    note: "松紧后高圆唇：/u/ 更紧更圆，/ʊ/ 更松更短",
  },
  {
    id: "vq",
    label: "V /ʌ/ · Q /ɑ/",
    keys: "VQ",
    pairs: [
      ["cup", "cop"],
      ["luck", "lock"],
    ],
    note: "央后短音与低后大开口音对比",
  },
  {
    id: "he",
    label: "H /eɪ/ · E /ɛ/",
    keys: "HE",
    pairs: [
      ["mate", "met"],
      ["late", "let"],
    ],
    note: "双元音滑行 vs 单元音稳态",
  },
];

export const ALL_VOWEL_KEYS = [...MONOPHTHONGS.map((v) => v.key), ...DIPHTHONGS.map((d) => d.key)].join("");
export const MONOPHTHONG_KEYS = MONOPHTHONGS.map((v) => v.key).join("");
export const DIPHTHONG_KEYS = DIPHTHONGS.map((d) => d.key).join("");
export const CONSONANT_KEYS = CONSONANTS.map((c) => c.key).join("");

export const VOWEL_BY_KEY = new Map<string, VowelInfo | DiphthongInfo>([
  ...MONOPHTHONGS.map((v) => [v.key, v] as const),
  ...DIPHTHONGS.map((d) => [d.key, d] as const),
]);

export const CONSONANT_BY_KEY = new Map<string, ConsonantInfo>(CONSONANTS.map((c) => [c.key, c] as const));
