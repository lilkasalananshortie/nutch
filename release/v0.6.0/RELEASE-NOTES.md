# Nutch v0.6.0 Beta

## Highlights

A new Obsidian look, and Nutch now keeps an eye on the things running in the background:
music, Claude Code and Codex, downloads, meetings, and your mic and camera.

## Added

- Obsidian interface: Inter Tight type, lime accent, big clock, hero media card, bottom dock.
- Shelf: recent screenshots and downloads you can drag into any app, a Stash you can drop
  or paste (Ctrl+V) files into, and a memory-only clipboard bank. `Alt+S` opens the Stash.
- Claude Code and Codex in the idle bar with their own animated icons, what they are doing,
  a "needs you" state, and a reminder when they finish. Click to open the project.
  Optional: Settings → Claude Code alerts reports approvals exactly.
- Agent usage on Today: Codex limits left and Claude Code tokens today.
- Windows notifications inbox, new notifications in the idle bar, and per-app mute.
- Mic and camera in-use dots, live download progress, next-meeting countdown.
- Media card: album-art tint, audio visualizer, optional synced lyrics (lrclib.net, off by default).
- Quick toggles for Wi-Fi, Bluetooth and Do Not Disturb.
- Hide or go minimal while a game or video is fullscreen.

## Known issues

- Unsigned beta builds may trigger SmartScreen reputation warnings.
- Auto-update is built in but off until releases are signed; install v0.6.0 by hand.
- Without the Claude Code hook, "needs you" is a guess after 15 quiet seconds.
- Windows notifications are polled every 8 seconds, so they can show a few seconds late.

## Testing focus

Fullscreen games (Nutch should hide and come back), dragging files in and out of the Shelf,
the agent chip while Claude Code or Codex works, mic/camera dots during a call, and a
calendar event 15 minutes out. See `../v0.5.0/TESTING.md` for the base checklist.
