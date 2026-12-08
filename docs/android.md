# Android app (Capacitor)

The Android app is the same web app wrapped with [Capacitor](https://capacitorjs.com),
so it can use device hardware the browser can't reach. The GitHub Pages web
version stays the way iPhone and laptop users get the app; every check, screen
and rule is shared code.

## What is different in the Android app

- **Phone barometer** (Tools tab, altimeter tool): reads the device pressure
  sensor for station pressure, pressure altitude, the altitude the phone reads on
  the entered setting, and the setting the phone implies at the ground elevation.
  It is a cross-check, not a certified altimeter. The section is hidden on the web
  and on devices without a barometer.
- **Data files** (TFRs, MTRs, METAR/TAF, frequencies, population) load from the
  GitHub Pages site, since the app carries only its own code. The Pages workflow
  keeps them about 15 minutes fresh, the same as the web version.
- The service worker still runs inside the app, so map tiles and the last data
  files are kept for use away from the trailer, as in the web version.
- Updates: the web version updates itself. The Android app updates when a new APK
  is installed (or, later, through the Play Store or agency MDM).

## Getting a test build onto a tablet

1. On GitHub, open **Actions > Android app**, pick the latest green run, and
   download **ffs-suas-planner-debug-apk** under Artifacts (it is a zip).
2. Unzip it and copy the `.apk` to the device (or download it on the device and
   unzip with the Files app).
3. Open the `.apk`. Android asks to allow installs from that app (Files or
   Chrome) the first time. Allow it, then tap **Install**.
4. Each new build has a higher version number and installs over the last one,
   keeping saved plans.

Debug builds are signed with a throwaway key and are for testing only. Agency
IT may block sideloading on managed devices.

## Building it yourself

Needs Node.js 24 or newer (the Capacitor CLI requires it), JDK 21 and Android
Studio (or the Android SDK).

```bash
npm install
npm run android:build   # type check, build the web app for the app, copy it into android/
npm run android:open    # open android/ in Android Studio, then Run on a device
# or, without Android Studio:
cd android && ./gradlew assembleDebug   # APK in android/app/build/outputs/apk/debug/
```

## Adding a hardware feature

Use an existing Capacitor plugin when there is one (for example
`@capacitor/geolocation`, `@capacitor/motion`, `@capacitor/filesystem`,
`@capacitor/local-notifications`). Where there isn't, write a small plugin in
`android/app/src/main/java/gov/fl/ffs/suasplanner/`, register it in
`MainActivity.java`, and call it from a bridge file in `src/native/` (see
`BarometerPlugin.java` and `src/native/barometer.ts`). Keep the web version
working: check `Capacitor.isNativePlatform()` and hide the feature on the web.

## Before a Play Store or MDM release

- **App ID** is `gov.fl.ffs.suasplanner` (in `capacitor.config.ts` and
  `android/app/build.gradle`). It can't change after the first store release, so
  confirm it with the program first.
- **Signing key:** make a release keystore, keep it somewhere safe (losing it
  means a store app can never be updated), and add it to the workflow as
  repository secrets for a `assembleRelease`/`bundleRelease` job.
- **Distribution:** Google Play developer account ($25 once), or hand the signed
  APK/AAB to agency MDM.
