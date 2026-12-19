import { createHash } from 'node:crypto';
import { cpSync, mkdirSync, readFileSync, readdirSync, rmSync, writeFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { build } from 'vite';

const root = dirname(fileURLToPath(import.meta.url));

const dist = join(root, 'dist');
rmSync(dist, { recursive: true, force: true });

await build({
  root,
  configFile: false,
  base: './',
  publicDir: false,
  resolve: {
    alias: {
      '@chimera': join(root, 'src'),
    },
  },
  esbuild: { jsx: 'automatic' },
  worker: { format: 'es' },
  plugins: [
    {
      name: 'relative-fonts',
      enforce: 'pre',
      transform(code, id) {
        if (id.replaceAll('\\', '/').endsWith('/xiaohe.css')) {
          return code.replaceAll('/fonts/', '../../public/fonts/');
        }
      },
    },
  ],
  build: {
    target: 'es2022',
    rollupOptions: {
      input: {
        home: join(root, 'index.html'),
        text: join(root, 'text.html'),
        live: join(root, 'live.html'),
      },
    },
  },
});

for (const page of ['index.html', 'text.html']) {
  const file = join(dist, page);
  writeFileSync(
    file,
    readFileSync(file, 'utf8').replace(/assets\/manifest-[^"]+webmanifest/, 'manifest.webmanifest'),
  );
}

mkdirSync(join(dist, 'data'), { recursive: true });
for (const file of ['mandarin.txt.gz', 'cmudict.txt.gz', 'CMUDICT-LICENSE.txt', 'MANDARIN-PINYIN-LICENSE.txt']) {
  cpSync(join(root, 'public/data', file), join(dist, 'data', file));
}

mkdirSync(join(dist, 'credits'), { recursive: true });
cpSync(join(root, 'LICENSE'), join(dist, 'credits', 'LICENSE'));
cpSync(join(root, 'credits', 'CHIMERA-LICENSE.txt'), join(dist, 'credits', 'CHIMERA-LICENSE.txt'));
cpSync(join(root, 'node_modules', 'wanakana', 'LICENSE'), join(dist, 'credits', 'WANAKANA-LICENSE.txt'));
cpSync(join(root, 'node_modules', 'to-jyutping', 'LICENSE'), join(dist, 'credits', 'TO-JYUTPING-LICENSE.txt'));
cpSync(join(root, 'node_modules', 'three', 'LICENSE'), join(dist, 'credits', 'THREE-LICENSE.txt'));
cpSync(join(root, 'public/fonts', 'OFL.txt'), join(dist, 'credits', 'OFL.txt'));
cpSync(join(root, 'public/fonts', 'AVHERSHEY-LICENSE.txt'), join(dist, 'credits', 'AVHERSHEY-LICENSE.txt'));

for (const file of ['icon.svg', 'manifest.webmanifest']) {
  cpSync(join(root, file), join(dist, file));
}

const files = readdirSync(dist, { recursive: true, withFileTypes: true })
  .filter((f) => f.isFile() && f.name !== 'sw.js')
  .map((f) => join(f.parentPath, f.name).slice(dist.length + 1).replaceAll('\\', '/'))
  .sort();

const hash = createHash('sha256');
for (const file of files) {
  hash.update(file).update(readFileSync(join(dist, file)));
}
hash.update('sw.js').update(readFileSync(join(root, 'sw.js')));

writeFileSync(
  join(dist, 'sw.js'),
  readFileSync(join(root, 'sw.js'), 'utf8')
    .replace('/*FILES*/', JSON.stringify(files))
    .replace('/*VERSION*/', hash.digest('hex').slice(0, 14)),
);
writeFileSync(join(dist, '.nojekyll'), '');

if (process.argv.includes('--pack')) {
  const bundleDir = join(root, 'release', '个人说话键盘-ThinkBook');
  rmSync(bundleDir, { recursive: true, force: true });
  mkdirSync(bundleDir, { recursive: true });
  cpSync(dist, join(bundleDir, 'dist'), { recursive: true });
  for (const file of ['serve.py', 'launch.py', '启动说话键盘.cmd', '停止说话键盘.cmd']) {
    cpSync(join(root, file), join(bundleDir, file));
  }
  const note = [
    '# 语键 VoiceKey — 中文发声键盘（ThinkBook 离线包）',
    '',
    '本文件夹可整包复制到 ThinkBook（例如 `%USERPROFILE%\\Documents\\Codex\\codex资料\\项目\\个人说话键盘-ThinkBook\\`），断网即可使用。',
    '',
    '## 使用方法',
    '1. 双击 `启动说话键盘.cmd` 启动本地服务并打开浏览器（`http://127.0.0.1:18796/`）。',
    '2. 需要关闭后台服务时，双击 `停止说话键盘.cmd`。',
    '',
    '## 运行环境要求',
    '- Windows + Python 3（优先使用 `%USERPROFILE%\\miniforge3\\python.exe`，也可使用 `py -3` 或 `python`）',
    '- Chrome / Edge 浏览器',
    '',
    '## 常用快捷键',
    '- `直接按` / `空格` / `左Shift` / `右 ;` / `右 \'`（支持声调条旁「⚙ 声调键位」切换左手方案或自定义）：预测调/并击控调',
    '- `1–9`：选候选字并读出',
    '- `Enter`：朗读当前句（常用语页支持 `Shift + Enter` 换行、`Ctrl + Enter` 重复）',
    '- `Esc`：立即静音',
    '- 连打时建议开启「智能连读」，可在「声音工作台」调整语速、气声和外放效果',
    '- 「旋律演奏」输入歌词后按 Enter，A S D F G H J K 弹白键，W E T Y U 弹黑键，Shift 换音不换字',
    '- 「歌词演奏」和「歌曲跟练 → 配歌词」可选普通话、英语、韩语、日语，日语支持假名与罗马音',
    '- 「动物声道」选物种，按住模型左右变调、上下调整气压，也可用琴键或 MIDI 控制',
    '- 「口技」数字 1–0 击奏，空格控制循环，点击节奏格编排，字母琴键或 MIDI 持续哼唱',
    '- 「实时双拼」用数字 1–8 选音，按住韵母持续歌唱',
    '- 「歌曲跟练」选《晚风》，按 A S D G D S A A 逐字唱。点击音符可从该处重练，Home 从头练',
    '- 「导入旋律」可读本机 MIDI 文件或 C 调数字简谱，配词后可跟练或听示范。离开演奏页后清除',
    '- 外接琴请点「连接 MIDI」并允许设备访问，电脑键盘与文件导入无需此权限',
    '',
  ].join('\r\n');
  writeFileSync(join(bundleDir, 'README.md'), note);
  console.log('Packed ThinkBook bundle:', bundleDir);
}
