# Turning on auto-update

Nutch v0.6.0 ships the Tauri updater, but it stays off until the build has a signing key.
The private key proves updates come from you: keep it out of git and never share it.

1. Create the key pair once, and choose a password when asked:

   ```powershell
   npx tauri signer generate -w "$env:USERPROFILE\.tauri\nutch.key"
   ```

2. Add this to `src-tauri/tauri.conf.json`, pasting the contents of `nutch.key.pub` as `pubkey`:

   ```json
   "bundle": { "createUpdaterArtifacts": true },
   "plugins": {
     "updater": {
       "pubkey": "<contents of nutch.key.pub>",
       "endpoints": ["https://github.com/lilkasalananshortie/nutch/releases/latest/download/latest.json"],
       "windows": { "installMode": "passive" }
     }
   }
   ```

3. Build with the key in the environment:

   ```powershell
   $env:TAURI_SIGNING_PRIVATE_KEY = Get-Content "$env:USERPROFILE\.tauri\nutch.key" -Raw
   $env:TAURI_SIGNING_PRIVATE_KEY_PASSWORD = "<your password>"
   npm run tauri build
   ```

4. Create a GitHub release and upload the `-setup.exe`, its `.sig`, and a `latest.json`:

   ```json
   {
     "version": "0.6.1",
     "notes": "What changed",
     "pub_date": "2026-12-20T00:00:00Z",
     "platforms": {
       "windows-x86_64": { "signature": "<contents of the .sig file>", "url": "https://github.com/lilkasalananshortie/nutch/releases/download/v0.6.1/Nutch_0.6.1_x64-setup.exe" }
     }
   }
   ```

Nutch checks once, 20 seconds after it starts. Settings → Updates checks on demand.
Testers on a build without the key (v0.6.0) install the first signed version by hand once.
