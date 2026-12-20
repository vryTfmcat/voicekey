import {
  CONSONANTS,
  CONSONANT_MANNERS,
  CONSONANT_PLACES,
  DIPHTHONGS,
  MONOPHTHONGS,
} from "./ipaChartData.ts";

type Props = {
  mode: "vowel" | "consonant";
  enabledKeys: string;
  active: string;
  wrong?: string;
  hideKeyHints?: boolean;
  showAllGlides?: boolean;
  onSelect: (key: string) => void;
};

// Map [0..100] vowel trapezoid coordinates into SVG viewBox [0..380] x [0..220]
const px = (x: number) => 22 + (x / 100) * 336;
const py = (y: number) => 16 + (y / 100) * 188;

export function IpaReferenceChart({
  mode,
  enabledKeys,
  active,
  wrong = "",
  hideKeyHints = false,
  showAllGlides = false,
  onSelect,
}: Props) {
  if (mode === "consonant") {
    return (
      <div className="lk-cchart" role="group" aria-label="IPA 辅音对照表">
        <table>
          <thead>
            <tr>
              <th scope="col" aria-label="发音方式与部位" />
              {CONSONANT_PLACES.map((place) => (
                <th scope="col" key={place}>
                  {place}
                </th>
              ))}
            </tr>
          </thead>
          <tbody>
            {CONSONANT_MANNERS.map((manner) => (
              <tr key={manner}>
                <th scope="row">{manner}</th>
                {CONSONANT_PLACES.map((place) => {
                  const items = CONSONANTS.filter((c) => c.manner === manner && c.place === place);
                  return (
                    <td key={place}>
                      {items.length > 0 && (
                        <div className="lk-cchart-pair">
                          {items.map((c) => {
                            const inGroup = enabledKeys.includes(c.key);
                            return (
                              <button
                                key={c.key}
                                type="button"
                                data-ckey={c.key}
                                data-active={active === c.key}
                                data-wrong={wrong === c.key}
                                data-in-group={inGroup}
                                disabled={!inGroup}
                                title={`${c.key} · /${c.ipa}/ · ${c.place}${c.voiced ? "浊" : "清"}${c.manner}`}
                                aria-label={`${hideKeyHints ? "" : c.key + " "}/${c.ipa}/ ${c.place}${c.voiced ? "浊" : "清"}${c.manner}`}
                                onClick={() => onSelect(c.key)}
                              >
                                <span className="lk-ipa-glyph">{c.ipa}</span>
                                {!hideKeyHints && <small>{c.key}</small>}
                              </button>
                            );
                          })}
                        </div>
                      )}
                    </td>
                  );
                })}
              </tr>
            ))}
          </tbody>
        </table>
      </div>
    );
  }

  return (
    <div className="lk-vchart" role="group" aria-label="IPA 元音舌位图">
      <div className="lk-vchart-stage">
        <svg viewBox="0 0 380 220" aria-hidden="true">
          <defs>
            <marker
              id="lk-glide-arrow"
              markerWidth="7"
              markerHeight="7"
              refX="5.5"
              refY="3.5"
              orient="auto"
            >
              <polygon points="0 0, 7 3.5, 0 7" fill="#62e7c6" />
            </marker>
            <marker
              id="lk-glide-arrow-dim"
              markerWidth="6"
              markerHeight="6"
              refX="5"
              refY="3"
              orient="auto"
            >
              <polygon points="0 0, 6 3, 0 6" fill="#4f7c8a" />
            </marker>
          </defs>

          {/* IPA trapezoid frame */}
          <polygon
            className="lk-vchart-grid"
            points={`${px(15)},${py(14)} ${px(86)},${py(14)} ${px(86)},${py(86)} ${px(51)},${py(86)}`}
          />
          <line className="lk-vchart-grid" x1={px(27)} y1={py(38)} x2={px(86)} y2={py(38)} />
          <line className="lk-vchart-grid" x1={px(39)} y1={py(62)} x2={px(86)} y2={py(62)} />
          <polyline
            className="lk-vchart-grid"
            points={`${px(48)},${py(14)} ${px(54)},${py(38)} ${px(62)},${py(62)} ${px(70)},${py(86)}`}
          />

          {/* Axis labels */}
          <text className="lk-vchart-axis" x={px(15)} y={12} textAnchor="middle">
            前
          </text>
          <text className="lk-vchart-axis" x={px(50)} y={12} textAnchor="middle">
            央
          </text>
          <text className="lk-vchart-axis" x={px(86)} y={12} textAnchor="middle">
            后
          </text>
          <text className="lk-vchart-axis" x={6} y={py(14) + 3}>
            高
          </text>
          <text className="lk-vchart-axis" x={6} y={py(38) + 3}>
            半高
          </text>
          <text className="lk-vchart-axis" x={6} y={py(62) + 3}>
            半低
          </text>
          <text className="lk-vchart-axis" x={6} y={py(86) + 3}>
            低
          </text>

          {/* Diphthong glide arrows */}
          {DIPHTHONGS.map((d) => {
            const isActive = active === d.key;
            const show = isActive || (showAllGlides && enabledKeys.includes(d.key));
            if (!show) return null;
            return (
              <g key={d.key} className="lk-vchart-glide" data-key={d.key} data-active={isActive}>
                <circle cx={px(d.from[0])} cy={py(d.from[1])} r={isActive ? 5 : 3} />
                <line
                  x1={px(d.from[0])}
                  y1={py(d.from[1])}
                  x2={px(d.to[0])}
                  y2={py(d.to[1])}
                  markerEnd={isActive ? "url(#lk-glide-arrow)" : "url(#lk-glide-arrow-dim)"}
                />
              </g>
            );
          })}
        </svg>

        {MONOPHTHONGS.map((v) => {
          const inGroup = enabledKeys.includes(v.key);
          const leftPct = (px(v.x) / 380) * 100;
          const topPct = (py(v.y) / 220) * 100;
          return (
            <button
              key={v.key}
              type="button"
              className="lk-vchart-node"
              style={{ left: `${leftPct}%`, top: `${topPct}%` }}
              data-vkey={v.key}
              data-active={active === v.key}
              data-wrong={wrong === v.key}
              data-in-group={inGroup}
              disabled={!inGroup}
              title={`${v.key} · /${v.ipa}/ · ${v.features}`}
              aria-label={`${hideKeyHints ? "" : v.key + " "}/${v.ipa}/ ${v.features}`}
              onClick={() => onSelect(v.key)}
            >
              <span className="lk-ipa-glyph">{v.ipa}</span>
              {!hideKeyHints && <small>{v.key}</small>}
            </button>
          );
        })}
      </div>

      <div className="lk-diphthongs" aria-label="双元音">
        <span className="lk-diph-label">双元音</span>
        {DIPHTHONGS.map((d) => {
          const inGroup = enabledKeys.includes(d.key);
          return (
            <button
              key={d.key}
              type="button"
              className="lk-vchart-diph"
              data-vkey={d.key}
              data-active={active === d.key}
              data-wrong={wrong === d.key}
              data-in-group={inGroup}
              disabled={!inGroup}
              title={`${d.key} · /${d.ipa}/ · ${d.features}`}
              aria-label={`${hideKeyHints ? "" : d.key + " "}/${d.ipa}/ ${d.features}`}
              onClick={() => onSelect(d.key)}
            >
              <span className="lk-ipa-glyph">{d.ipa}</span>
              {!hideKeyHints && <small>{d.key}</small>}
            </button>
          );
        })}
      </div>
    </div>
  );
}
