import logo from "../assets/pidone-logo.png?no-inline";
import { useI18n } from "../i18n";
import { aboutMessages as m } from "../i18n/settings.messages";

declare const __PIDONE_VERSION__: string;
const repositoryUrl = "https://github.com/pphboy/pidone";

export function AboutSettings() {
  const { t } = useI18n();
  return <div className="about-settings">
    <div className="about-settings-identity">
      <img src={logo} width={40} height={40} alt="" />
      <div>
        <h3>PiDone</h3>
        <p>{t(m, "version", { version: __PIDONE_VERSION__ })}</p>
      </div>
    </div>
    <p className="about-settings-intro">{t(m, "intro")}</p>
    <ul className="about-settings-links">
      <li><a href={`${repositoryUrl}/blob/main/docs/usage.md`} target="_blank" rel="noopener noreferrer">{t(m, "guide")}</a></li>
      <li><a href={repositoryUrl} target="_blank" rel="noopener noreferrer">{t(m, "repository")}</a></li>
    </ul>
  </div>;
}
