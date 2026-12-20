import { on, rh } from "./phonetics.ts";
import { rows } from "./lessons.ts";
export function Rules({ back }: { back: () => void }) {
  return (
    <article className="lk-rules">
      <div className="lk-line">
        <h2>从声音到按键</h2>
        <button className="primary" onClick={back}>
          回到练习
        </button>
      </div>
      <p>
        不认识音标时，先在「音标键盘」结合舌位图对照练习：按下键盘键位，对应的 IPA 音标会同时亮起并播放声音。
        也可以切到「易混对照」练 ship / sheep 等最小对立词，或切到「听音找键」做随机听辨小练习。按「去拼」就能试着把词打出来。
      </p>
      <p>
        也可以在「入门卡片」听一个词。看黄框按下第一键，键帽会切换到韵部。按完一个音节，CHIMERA
        声道就会读出来。键帽上的大字是发音，小字是实体键。请切到英文输入法。
      </p>
      <div className="lk-examples">
        <div>
          <b>01　起音 + 韵部</b>
          <p>
            <kbd>M</kbd> /m/　＋　<kbd>S</kbd> /i/
          </p>
          me · 我。换成 H S 就是 he。
        </div>
        <div>
          <b>02　元音开头</b>
          <p>
            <kbd>O</kbd> ∅　＋　<kbd>I</kbd> /aɪ/
          </p>
          I · 我。O 在第一键表示没有起音。
        </div>
        <div>
          <b>03　补辅音</b>
          <p>
            <kbd>N</kbd> <kbd>I</kbd> <kbd>⇧T</kbd>
          </p>
          night · 夜晚。按住 Shift 再按 T，或点一次屏幕 ⇧ 后点 T。
        </div>
      </div>
      <h3>长词每次练一个音节</h3>
      <p>
        communication　<kbd>KF</kbd>　<kbd>M⇧YU</kbd>　<kbd>NF</kbd>　<kbd>KH</kbd>　<kbd>XY</kbd>
      </p>
      <p>
        ⇧ 在韵部前补起音，在韵部后补尾音。M 后按 Shift + Y，再松开 Shift 按 U，就拼出 /mju/。ˈ 表示主重音，ˌ
        表示次重音。数字键也能代表组合音。只有辅音的 shh 可以按 X 再按 / 收音。
      </p>
      <h3>怎样记得更久</h3>
      <p>
        先跟黄框，再开「隐藏提示」听音默打。错键后可以继续，做完会进错题。无错且未求助的卡片按 1、3、7、14、30
        天安排复习。进度和收藏只存在当前浏览器。自选词句的默打按显示方案判定，其他拼法可以在「按音写词」里尝试。
      </p>
      <p>
        按音写词时，每个词的音节连打。用 ← → 选择同音词，空格确认。试试
        OI、LK、YU，每组后按空格。按退格撤销，Esc
        停止当前发音。数字是音键，不用于选词。英语以美式读音为主，估读词和多音词可能需要核对。
      </p>
      <h3>粤语怎么练</h3>
      <p>
        输入简繁汉字或带调粤拼，如 你好 → nei5 hou2。每个音节最后按 1–6
        发声，分别对应高平、高升、中平、低降、低升、低平。多音字可直接输入指定粤拼。粤语的部分音素与音高由声道近似模拟。
      </p>
      <details open>
        <summary>英语音键速查　起音 / 韵部</summary>
        {rows.map((row) => (
          <div className="lk-row" key={row}>
            {[...row].map((k) => (
              <span key={k}>
                <b>{k}</b>
                <br />
                {on[k] ?? "—"}
                <br />
                {rh[k] || "∅"}
              </span>
            ))}
          </div>
        ))}
      </details>
    </article>
  );
}
