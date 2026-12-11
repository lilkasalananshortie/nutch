import { check, type Update } from "@tauri-apps/plugin-updater";

/** Null when Nutch is current, or when updates are not set up in this build. */
export async function findUpdate(): Promise<Update | null> {
  try { return await check(); } catch { return null; }
}
