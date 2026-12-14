# Sandshift 3D

A heavy machinery dig-site game that runs on a phone, offline, in a WebView.

Three machines, four materials that behave differently, twelve levels and a free site.

## The loop

Swing the arm over the pile, sink the bucket, curl it to take a bite, then swing to the
hopper and open up. Material is a height field, not a static mesh: every cell carries a
material and relaxes toward its own angle of repose, so sand slumps at 34 degrees, clay
stands at 52, gravel at 41 and snow runs at 26. A deep cut caves in behind the bucket,
and what you dump slides where it wants.

## Machines

- **Excavator** - tracks, slewing turret, boom, arm, 1.6 m3 bucket. Digs and dumps.
- **Loader** - wheeled, front bucket, 2.1 m3. Scoop by driving into a pile with the bucket
  low and curling back; lift and dump over the hopper or the truck bed.
- **Dump truck** - 7 m3 bed, tips off the back. Park it under the excavator, then drive it
  to the hopper and tip.

## Controls

- Left stick: swing + boom (excavator) / steer + drive (loader, truck)
- Right stick: arm + bucket (excavator) / lift + curl (loader) / bed tip (truck)
- Drag to orbit, pinch to zoom, VIEW cycles site / close / top
- Desktop: WASD, Q E, Z X

## Levels

Twelve levels with a goal and a three-star time, plus a free site with everything
unlocked. Progress, stars and best times are saved locally. Level 4 and up hand you more
than one machine; the chips at the top left switch between them.

## Sound

Everything is synthesised with WebAudio: a diesel engine that follows the load, a
hydraulic whine on arm movement, granular dig and pour sounds coloured per material, a
thud when material lands, and a wind bed. No audio files.

## Ads

One native banner, below the game, drawn by the Android shell (Google Mobile Ads). The
page is told the banner height so the HUD never sits under it. The build ships with
Google's test app id and test banner unit; Sandshift gets its own AdMob app before the
first Play release.

## Files

- `index.html` - page shell, all screens and styles
- `src/config.js` - field size, material table, capacities
- `src/field.js` - the material height field (dig, pour, relax, queries)
- `src/machines.js` - the three machines, built from boxes and cylinders
- `src/world.js` - renderer, sky, lights, procedural textures, site dressing, dust
- `src/audio.js` - the WebAudio synth
- `src/levels.js` - the twelve levels and the free site
- `src/main.js` - screens, level flow, input, camera, interactions, HUD
- `vendor/` - three.js r187 with its postprocessing addons, vendored so the game runs
  with no network at all
- `android/` - the Android shell (WebView + AdMob banner)

## Build the APK

Needs JDK 17 and an Android SDK with platform 34 and build-tools 34.

```
cd android
echo "sdk.dir=/path/to/android-sdk" > local.properties
# keystore.properties next to this file, with storeFile/storePassword/keyAlias/keyPassword
./gradlew assembleRelease
```

`app/build/outputs/apk/release/app-release.apk` comes out signed with the keystore named
in `keystore.properties`. Every game and app is signed with the old `myKeyStore.keystore`
from Drive; never create a new keystore. The keystore and its passwords are never
committed to this repository.

## Serve it in a browser

```
python3 -m http.server 8080
```

then open http://localhost:8080/ (ES modules need http, not file://).
