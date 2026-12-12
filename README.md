# Papaya Vault

**Zero-knowledge encrypted vault for Android.** Images, videos, files, notes — all encrypted locally with AES-256-GCM, passphrase-protected with Argon2id + TOTP 2FA. No account, no cloud, no telemetry.

<p align="center">
  <img src=".github/feature-graphic.png" alt="Papaya Vault" width="720">
</p>

## Install

Grab the latest signed APK from the [Releases](../../releases) page.

| | |
| --- | --- |
| **Min Android** | 5.1 (API 22) |
| **Target Android** | 15 (API 35) |
| **APK size** | ~3.6 MB |
| **Permissions** | Camera, media, notifications, biometric (all runtime, optional) |
| **Privacy policy** | [docs/privacy-policy.html](docs/privacy-policy.html) |

Verify the APK before installing:

```sh
sha256sum -c Papaya-1.0.apk.sha256
```

Release signing cert SHA-256: `F8:B3:B2:F8:4A:50:EE:4E:87:4B:3E:3E:D9:83:02:7C:4D:1C:05:B7:0B:C8:F3:8C:97:D0:2F:6F:FD:C3:94:5A`

## Security

- **Argon2id** key derivation (3 iterations, 64 MiB memory, 32-byte output)
- **AES-256-GCM** per-blob encryption with per-item AAD (id|kind as additional authenticated data)
- **TOTP-SHA1** (RFC 6238) as mandatory 2nd factor on unlock
- **FLAG_SECURE** on the Activity window — blocks screenshots, screen recording, display mirroring. Togglable in Settings.
- **5 auto-lock triggers**: idle timer, `visibilitychange`, `pagehide`, Capacitor `appStateChange`, back-button-on-Images with confirm
- **Safety Locker**: second passphrase derives an independent key — items in the locker are invisible until the locker is opened
- **No cloud backup**: `allowBackup=false` + data-extraction-rules exclude all domains

## Build from source

```sh
git clone https://github.com/USER/papaya-vault.git
cd papaya-vault
npm install
npx cap sync android
cd android && ./gradlew assembleDebug
```

Output: `android/app/build/outputs/apk/debug/app-debug.apk`

To build a signed release APK, create `android/keystore.properties` with your signing key and run `./gradlew assembleRelease`.

## Project layout

```
www/            # The web app (HTML + CSS + classic-script JS, no bundler)
  vendor/      # Vendored hash-wasm (argon2) + hand-written QR generator
android/       # Capacitor Android wrapper + custom PapayaSecurity plugin
docs/          # Privacy policy (served via GitHub Pages)
```

## Stack

- [Capacitor 6.2](https://capacitorjs.com/) — native wrapper
- [@capacitor/app](https://capacitorjs.com/docs/apis/app), [haptics](https://capacitorjs.com/docs/apis/haptics), [status-bar](https://capacitorjs.com/docs/apis/status-bar) — official plugins
- **Custom native plugin `PapayaSecurity`** (Java) — runtime FLAG_SECURE toggle, permission management, app settings launcher
- [hash-wasm](https://github.com/Daninet/hash-wasm) — Argon2id in WebAssembly (vendored)
- Hand-written minimal QR generator (6KB, ISO/IEC 18004, versions 1-10 ECC level M)

## License

MIT — do what you want, no warranty.
