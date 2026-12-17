import { languages, type SingingLanguage } from "./vocals.ts";

export function LanguageSelect({ language, change }: {
  language: SingingLanguage; change: (value: SingingLanguage) => void;
}) {
  return <select aria-label="演唱语言" value={language} onChange={e => {
    change(e.target.value as SingingLanguage);
    e.currentTarget.blur();
  }}>
    {Object.entries(languages).map(([code, label]) => <option key={code} value={code}>{label}</option>)}
  </select>;
}
