# TittyJiggler

A procedural WebGL bust with physically driven jiggle, coupled to your phone's
accelerometer. Tilt the phone and they settle toward real-world down; walk and
they bounce; poke, grab, and fling with your fingers. **NSFW — stylized nudity,
18+.** A tech demo about soft-body feel, not a photo of any person.

**Live:** https://agiatreides.github.io/TittyJiggler/

## Controls

| Input                  | Effect                                              |
|------------------------|-----------------------------------------------------|
| Tilt / shake phone     | Gravity re-settles the tissue; impulses jiggle it   |
| Touch on flesh         | Poke dent; drag to grab, release to fling           |
| Drag on background     | Desktop fallback — shakes the "phone"               |
| Gear button            | Settings sheet (tap outside to close)               |
| Full screen            | Zero-UI mode; long-press anywhere (or Esc) to exit  |

Settings: breast size / perk↔sag / slender↔wide / separation / firmness /
asymmetry, three skin presets (Caucasian · Tan · Black) with a tone slider
inside each, areola size / shade / texture, nipple size and X/Y position —
a parameter space tuned to span the documented breast-shape taxonomy (round,
teardrop, bell, east-west, side-set, slender, athletic, relaxed, asymmetric).
Everything persists in localStorage.

The scene is always widescreen: phones held portrait get a CSS-rotated stage
(browsers cannot lock orientation outside fullscreen). The ⛶ button gives true
fullscreen + landscape lock on Android; iPhone Safari has no fullscreen API —
Add to Home Screen for a chromeless launch.

## How it works

- **No assets.** The bust is a closed-form surface — chest wall, clavicles,
  two asymmetric breast fields, arms — evaluated per-vertex in the vertex
  shader. Normals come from forward differences of the same function, so any
  deformation automatically shades correctly.
- **Physics:** per breast, a damped spring pair (primary + chasing ripple
  mode) in 3D, driven by `devicemotion` gravity deviation + high-passed
  impulses. Heavily damped on purpose — flesh, not rubber: one overshoot,
  maybe two. Nonlinear stiffening near max excursion stands in for Cooper's
  ligaments. Realism-capped: the slider range stays inside plausible tissue
  dynamics.
- **Skin:** procedural PBR — melanin ramp, hue zones, pore/mottle noise,
  Montgomery glands as voronoi bumps, wrap diffuse + red SSS bleed, dual-lobe
  GGX, blood-tinted occlusion in folds, ACES.
- **iOS:** motion needs a one-tap permission (Apple requirement) — the page
  asks on first touch, or use "Enable motion" in settings.

## Privacy

Entirely client-side. No tracking, no analytics, no network calls after load.
Sensor data never leaves the device.

## Dev

Any static server works:

```
python3 -m http.server 8787
```

Three.js r165 is vendored in `vendor/`. No build step.

## License

MIT
