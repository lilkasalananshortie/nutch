import { SettingsProvider } from "./stores/settings";
import { IdleCustomizer } from "./components/IdleCustomizer";
import "@fontsource/inter-tight/400.css";
import "@fontsource/inter-tight/500.css";
import "@fontsource/inter-tight/600.css";
import "@fontsource/inter-tight/700.css";
import "./App.css";

export default function CustomizeApp() {
  return <SettingsProvider><IdleCustomizer /></SettingsProvider>;
}
