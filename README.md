# Sandshift 3D

A dig-site sandbox that runs in a phone browser. One excavator, one pile of sand that
behaves like sand, one hopper to fill.

Live: https://bothanout.github.io/sandshift/

## The loop

1. Swing the arm over the pile, drop the bucket in, curl it to take a bite.
2. Lift, swing to the hopper, open the bucket and pour it in.
3. The hopper fills up. Fill it to the target and the level goes up with a bigger load.
   Fresh sand is dropped on the site so there is always something to dig.

Sand is not a static mesh. It is a height field that relaxes toward a 34 degree angle of
repose every frame, so a deep cut caves in, a pile slumps, and material you dump slides
where it wants to. Digging removes volume from under the bucket lip and adds it to the
bucket load (1.6 m3 max); opening the bucket pours it back into the field or into the
hopper.

## Controls

- Left stick: swing the cab (x) and raise/lower the boom (y).
- Right stick: arm in/out (y) and bucket curl/dump (x).
- Drag the scene to orbit, pinch or wheel to zoom, VIEW cycles site / bucket / top.
- Desktop: W A S D for swing and boom, Q E for the arm, Z X for the bucket.

## Render stack

The same stack as the car wash demo and the render starter:

- `ACESFilmicToneMapping` with exposure, `SRGBColorSpace` output
- PMREM environment from `RoomEnvironment` for the paint and steel reflections
- Directional sun with PCF soft shadows (2048 map, normal bias)
- `EffectComposer` with `RenderPass` + `UnrealBloomPass` + `OutputPass`, plus a small
  grade pass (vignette and a touch of saturation)

Everything is procedural: the sand albedo and its normal map, the asphalt, the dust
sprite and the machine are all built at load. No downloaded models, no textures, no
audio files (the engine and sand crunch are synthesised with WebAudio).

## Files

- `index.html` - page shell, HUD, styles, import map
- `main.js` - the whole game: sand field, machine rig, hopper, input, loop

## Params

- `?ui=0` hides the HUD (used for screenshots)
- `?auto=1` runs a scripted dig/dump cycle (attract mode)
- `?cam=site|close|top` picks the starting camera

three@0.187.0 is loaded from jsDelivr, so the page needs a network connection the first
time it loads.
