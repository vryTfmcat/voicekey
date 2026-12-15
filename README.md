# 语键 VoiceKey

> 中文发声键盘 —— 基于双拼 / 全拼与物理声道合成的离线实时说话键盘

**在线体验（GitHub Pages）**：https://vrytfmcat.github.io/voicekey/

语键（VoiceKey）将键盘输入直接变成实时口腔声道演奏与清晰中文语音，面向实时发声表达、辅助沟通（AAC）与离线桌面/便携场景，全部词典与物理声道 WASM 引擎均可在本地完全离线运行。

---

## 核心特性

- **4 种输入方案即时发声**
  - **小鹤双拼**、**自然码**、**微软双拼**（完整 27 键映射含 `; = ing` 与 `o` 零声母）、**全拼**（增量音节自动切分 / 空格上音）
- **4 种声调模式（默认「预测调」）**
  - **预测调（默认）**：不按修饰键时自动读出预测汉字的声调；按住 `大写键 CapsLock + 键` = 2 声、`Shift + 键` = 3 声、`Ctrl + 键` = 4 声，随时并击改调
  - **平调**：极速连打均发 1 声不打断节奏，由离线整句预测自动配四声
  - **并击调**：无修饰默认发 1 声；按住 `CapsLock` / `Shift` / `Ctrl` 分别发出 2 / 3 / 4 声
  - **数字 1-5**：拼出音节后按 `1–5` 立即带调发声
- **2 种发声手感**
  - **Voder 实时**：按住声母持续起音/共鸣，按韵母释放发声，类似声码器实时演奏
  - **流畅打字**：单键即时反馈 + 整音节干脆发声，用 `Tab` 键随时切换
- **离线整句预测与候选选词**
  - 基于内置普通话词典进行纯前端离线预测，并击调下按数字键 `1–9` 选候选字并即时读出
  - 按 `Enter` 或点击「▶ 播放整句」按标准普通话四声与变调朗读整句
- **辅助常用语与文本交流页（`text.html`）**
  - 支持汉字、全拼、小鹤双拼、IPA 与私人符号读音映射，提供常用语快捷键（`F1–F8`）、音色/语速/音高调节与 180°「大字展示」
- **PWA 离线缓存 & ThinkBook 便携离线包**
  - 通过 Service Worker (`sw.js`) 缓存静态资源与 WASM 声道引擎，也支持打包成免联网桌面本地包

---

## 本地开发与构建

环境要求：Node.js 22+（可选 Python 3 启动本地离线服务）

```sh
# 1. 安装依赖
npm install

# 2. TypeScript 类型检查
npm run typecheck

# 3. 构建静态离线站点（输出到 dist/）
npm run build

# 4. 额外打包 Windows ThinkBook 离线包（输出到 release/个人说话键盘-ThinkBook/）
npm run pack
```

启动本地离线服务（默认监听 `http://127.0.0.1:18796/`）：

```sh
python3 -B launch.py
python3 -B launch.py --stop
```

Windows ThinkBook 用户可直接将 `release/个人说话键盘-ThinkBook/` 整包复制过去，双击 `启动说话键盘.cmd` 即可断网使用。

---

## 快捷键速览

- `直接按` / `CapsLock` / `Shift` / `Ctrl` + 字母键：在「预测调 / 并击调」模式下实时发声与控调（`预测调` 无修饰自动读预测字声调，`CapsLock`=`2声`、`Shift`=`3声`、`Ctrl`=`4声`）
- `1–9`：选右侧候选词并读出（非 `数字1-5` 声调模式下）
- `Enter`：播放整句
- `Tab`：切换 `Voder 实时` / `流畅打字` 手感
- `Space`：全拼上音 / 插入逗号停顿
- `Backspace`：退格
- `Esc`：立即静音

---

## 开源协议与致谢

- 本项目基于 **MIT License** 开源（见 [LICENSE](./LICENSE)）。
- 物理声道发声引擎（WASM + AudioWorklet + 2D 口腔剖面渲染）与底层语音前端复用自开源项目 [**CHIMERA**](https://github.com/jamesondh/chimera-vocal-synth)（MIT License，完整声明与词典/字体许可见 [THIRD_PARTY_LICENSES.md](./THIRD_PARTY_LICENSES.md)）。
