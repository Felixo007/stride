# STRIDE

A local triathlon dashboard with a German interface. Review running, cycling and swimming sessions, training volume, sleep and heart-rate trends in one place. The browser and Android clients keep separate archives.

## Start the web app

Install Node.js 22 or newer and run the following in the project folder. There are no npm dependencies.

```sh
npm test
npm start
```

Open [127.0.0.1:4387](http://127.0.0.1:4387) and select the demo for synthetic activities. Stop the server with Ctrl+C.

For your own data, copy `.env.example` to `.env` and set `GARMIN_API_KEY` to a valid Garmin Connect Personal API key. Check the connection in **Einstellungen** before importing history. This feature requires access to the external service.

Keep `.env` and `data/` private. The web archive is a local, unencrypted JSON file. Run the server only on a trusted device. Metrics are descriptive estimates.

## Android build on Windows

Use PowerShell 7, JDK 21, the Android SDK platform 36 and Android build tools 36. Pass the directories containing `bin/javac.exe` and `aapt2.exe` and the full path to `android.jar`. For example, with the corresponding environment variables already set, run the following.

```powershell
./android/build.ps1 -Jdk $env:JAVA_HOME -BuildTools $env:ANDROID_BUILD_TOOLS -AndroidJar $env:ANDROID_JAR
```

The build creates a new local signing identity on first use and verifies the resulting APK under `build/`. Back up `.local-signing/` privately for updates. Never commit it. The Android app requires Android 13 or newer. An APK signature check covers the package, not the physical device or live Garmin account.

The bundled Manrope typeface retains its [OFL notice](public/Manrope-OFL.txt).
