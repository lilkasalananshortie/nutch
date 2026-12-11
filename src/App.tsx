import { Notch } from "./components/notch/Notch";
import { SettingsProvider } from "./stores/settings";
import { NotificationProvider } from "./stores/notifications";
import { LiveActivityProvider } from "./stores/liveActivity";
import { FocusProvider } from "./stores/focus";
import { TimerProvider } from "./stores/timer";
import { ClipboardProvider } from "./stores/clipboard";
import { StashProvider } from "./stores/stash";
import "@fontsource/inter-tight/400.css";
import "@fontsource/inter-tight/500.css";
import "@fontsource/inter-tight/600.css";
import "@fontsource/inter-tight/700.css";
import "./App.css";

export default function App() {
  return (
    <SettingsProvider>
      <NotificationProvider>
        <LiveActivityProvider>
          <FocusProvider>
            <TimerProvider><ClipboardProvider><StashProvider><Notch /></StashProvider></ClipboardProvider></TimerProvider>
          </FocusProvider>
        </LiveActivityProvider>
      </NotificationProvider>
    </SettingsProvider>
  );
}
