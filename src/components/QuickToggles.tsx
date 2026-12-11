import { useEffect, useState } from "react";
import { native } from "../lib/native";
import { useSettings } from "../stores/settings";

type Radio = { kind: "wifi" | "bluetooth"; on: boolean };

/** Wi-Fi, Bluetooth and Do Not Disturb switches. Radios a PC lacks are left out. */
export function QuickToggles() {
  const { settings, update } = useSettings();
  const [radios, setRadios] = useState<Radio[]>([]);
  const [busy, setBusy] = useState<string | null>(null);
  useEffect(() => {
    let alive = true;
    const load = () => native.radios().then((value) => { if (alive) setRadios(value); }).catch(() => undefined);
    void load();
    const timer = window.setInterval(load, 10_000);
    return () => { alive = false; window.clearInterval(timer); };
  }, []);
  const flip = (radio: Radio) => {
    setBusy(radio.kind);
    void native.setRadio(radio.kind, !radio.on).then(setRadios).catch(() => undefined).finally(() => setBusy(null));
  };
  const label = { wifi: "Wi-Fi", bluetooth: "Bluetooth" };
  return <div className="quick-toggles" role="group" aria-label="Quick toggles">
    {radios.map((radio) => <button key={radio.kind} type="button" className={`quick-toggle ${radio.on ? "is-on" : ""}`} aria-pressed={radio.on} disabled={busy === radio.kind} onClick={() => flip(radio)}><i />{label[radio.kind]}</button>)}
    <button type="button" className={`quick-toggle ${settings.doNotDisturb ? "is-on" : ""}`} aria-pressed={settings.doNotDisturb} onClick={() => void update({ doNotDisturb: !settings.doNotDisturb })}><i />Do Not Disturb</button>
  </div>;
}
