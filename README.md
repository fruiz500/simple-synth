# Simple Synth

A polyphonic synthesizer that runs entirely in your web browser. It is one of the "Simple" family of apps: every control does one clear, visible job, nothing needs a server, and your presets and settings stay on your device.

It is plain HTML, CSS and JavaScript with **no build step, no dependencies and no external requests** (no CDNs, no web fonts, no analytics). It installs as a Progressive Web App and then works offline.

Live version: <https://synth.simple-apps.org>

## Features

- **Play surfaces**, selectable from one menu:
  - **Piano**, with 2 or 3 stacked manuals in Tall mode
  - **Ondes Martenot**: a glide ribbon for the right hand and an intensity key (the *touche*) for the left
  - **Scale Bars**: notes locked to a key and scale, with stepped or continuous (theremin-like) pitch
  - **Chords + Lead**: diatonic chord pads (or a Navichord-style hex lattice), a two-octave lead strip (one to five on request)
  - **Fretboard**: guitar, ukulele, violin or custom tunings, with slide, strum and bowed modes (bow strip on the right, left-hand vibrato)
  - A **Lefty** switch swaps the two halves of the Chords, Ondes and Fretboard surfaces for left-handed players; the Fretboard becomes a left-handed neck with the nut on the right; the Piano (with a MIDI keyboard) and sideways Scale Bars run in reverse, just for fun
- **Chord-aware arpeggiator** (degree patterns that keep their length, with a Custom pattern box that accepts flats, sharps, rests and octave marks; plus random and strum): no key needed. One held key plays its major chord, two keys are read as a chord by their interval (C + B♭ is C7), and held chords are recognized in any inversion. Optionally, one key plays the chord of the current key built on it. Works with the Piano, Scale Bars, Chords + Lead and MIDI keyboards
- **Sound engine**: two oscillators with sine, triangle, saw, square, narrow-pulse, supersaw and vowel waves, FM, noise, a Karplus-Strong plucked string, ten organ drawbars, and single-cycle waveform extraction from any audio file. 8 to 32 voices, mono/legato/glide, velocity response.
- **Filter, envelopes and LFO**: low-, high-, band-pass and notch with a 12/24 dB slope; amplitude and filter ADSR; one LFO with fade-in, to pitch, filter, volume, FM depth or pan.
- **Effects**: bass/treble, amp drive, two chained modulation slots (chorus, phaser, flanger, rotary (Leslie), tremolo, stereo tremolo, ring modulator), stereo width, delay, four reverbs, compressor, master pan, and an always-on limiter.
- **SoundFonts and samples**: `.sf2` and `.sf3` banks are read straight from disk, slice by slice, so multi-hundred-megabyte files work. Your own samples can be recorded or opened, then trimmed (with auto-trim), cleaned of background noise, saved as .wav, turned into single-cycle oscillator waves, looped with a crossfade and given a root note (detected automatically) in the Sample Editor; they are kept in the browser and mapped across the keyboard.
- **Dice**: each card can randomize its own settings within musical limits, as a starting point for new presets.
- **MIDI**: Web MIDI input with learn mode, pitch bend, sustain and mod wheel. Record your playing to `.wav` and `.mid`. Play `.mid` files through any sound, with sample-accurate scheduling.
- **MIDI Tools**: transpose, change mode (for example C major to C minor), change speed, detect the key, and save the result as a new `.mid`.
- **Presets**: 49 factory presets in ten groups (including four Ondes Martenot presets), unlimited saved presets, JSON import/export, 50-step undo and redo.
- **AI Preset Maker** (optional): describe a sound in words and a model of your choice sets the controls. You supply your own key and server; nothing is sent until you press a button.
- **A full manual** in `help.html`, with search and a recipes section.

## Running it

There is nothing to build. Serve the folder with any static web server:

```
python3 -m http.server 8000
```

then open <http://localhost:8000>. A server (or HTTPS) is needed for Web MIDI, for installing the app, and for offline use. Opening `index.html` directly from disk also plays sound, but without those.

To host it, copy the files to any static host over HTTPS. Browsers need a secure origin for the service worker and MIDI.

## Browser support

Current Chrome and Edge (computer and Android) support everything. Safari plays everything except Web MIDI, which it does not offer. Touch screens are first-class; the layout is designed for tablets in landscape.

## Files

| File | Purpose |
| --- | --- |
| `index.html`, `style.css` | The app's page and styles |
| `app.js` | Startup, controls, presets, dialogs, knobs, updater |
| `engine.js` | Voices, oscillators, envelopes, filter, Karplus-Strong worklet |
| `fx.js` | Effects chain, limiter, analyser |
| `play.js` | All play surfaces, arpeggiator, computer-keyboard input |
| `midi.js` | Web MIDI input and learn |
| `recorder.js` | Audio and MIDI recording, MIDI file player, MIDI Tools |
| `soundfont.js` | SF2/SF3 parser and sample playback |
| `extractor.js` | Single-cycle waveform extraction and drawbars |
| `presets.js` | Parameter definitions and factory presets |
| `ai.js` | Optional AI Preset Maker |
| `sw.js`, `manifest.json`, `icon*` | Offline support and installation |
| `help.html` | The user manual |

All code lives in one namespace, `globalThis.SimpleSynth`, and the files load in the order given in `index.html`.

## Releasing a new version

Change `VERSION` in `app.js` and `CACHE` in `sw.js` to the same new value. Installed copies check for a newer version when they start and offer an update bar.

## Contributing

Bug reports and pull requests are welcome. Please keep to the project's philosophy: a feature should be simple to explain, should earn its place on the screen, and should need no network. Ship styles and libraries with the app; do not add external requests. Use American spelling in text shown to users.

## License

Copyright © 2026 Francisco Ruiz.

Simple Synth is free software: you can redistribute it and/or modify it under the terms of the GNU General Public License as published by the Free Software Foundation, either version 3 of the License, or (at your option) any later version.

It is distributed in the hope that it will be useful, but **without any warranty**; without even the implied warranty of merchantability or fitness for a particular purpose. See the [GNU General Public License](LICENSE) for more details.
