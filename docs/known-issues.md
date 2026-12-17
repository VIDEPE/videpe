# Known issues

Problems in VIDEPE that we know about and haven't fixed yet, and what you can do in the meantime. Found another one? Let us know on [GitHub](https://github.com/VIDEPE/videpe/issues).

## Some recordings with a dash in their channel names can't be opened

**Found in:** version 1.0.0

**What you see:** the recording doesn't open, and you get an error such as "Duplicate channel name(s): fp1. Each channel must have a unique name.", although all names in the file are different.

**What's going on:** to compare channel names, VIDEPE ignores everything after the first dash, so that `Fp1-Ref` is recognized as `Fp1`. Channels that only differ after the dash then look the same. This happens with:

- **Scalp EEG saved as bipolar:** `Fp1-F7` and `Fp1-F3` both become `fp1`.
- **Names with a dash before the number:** `A-1` and `A-2` both become `a`.

SEEG saved as bipolar pairs of neighboring contacts, such as `A1-A2` and `A2-A3`, does open.

**What you can do:**

- **For scalp EEG saved as bipolar:** open the recording with its original reference if you have it, and choose a bipolar montage in the [Montage Editor](montage-editor.md).
- **Otherwise:** rename the channels in other software, so that they don't have a dash.

## ECG and other non-EEG channels count in the average reference

**Found in:** version 1.0.0

**What you see:** in a recording that also has an ECG, EOG or EMG channel, for example:

- **Traces with the average reference** can all show the same extra signal, such as the heartbeat.
- **The topography and the 3D electrodes** can look too positive or too negative, because all values are shifted by the same amount.
- **ESI** can be wrong if a channel it needs is marked as bad, or if the inverse solution wasn't made for average-referenced EEG. Otherwise, the shift mostly cancels out.

**What's going on:** VIDEPE calculates the average from all channels that aren't marked as bad, whatever their type. Setting the ECG to type Other doesn't leave it out. The effect is largest with few electrodes: an ECG of 900 µV shifts 32 EEG channels by about 27 µV, but 256 channels by only about 3.5 µV. If a recording has both scalp EEG and SEEG, the two are averaged together too.

**What you can do:**

- **For the traces:** use [Median instead of Average](montage-editor.md#2-choose-the-references) as the reference. A few large channels hardly change it, and the ECG stays in view. Bipolar montages and traces without a reference aren't affected.
- **For the topography, 3D electrodes and ESI:** mark these channels as bad in the [Montage Editor](montage-editor.md#setting-up-the-channels). Their traces are then hidden too, until you undo it.

## Filtered traces fade in and out at the start and end of a recording

**Found in:** version 1.0.0

**What you see:** with a filter on, the traces fade in and out over about the first and last 16 seconds of a long recording.

**What's going on:** VIDEPE tapers the edges of the signal to avoid filter artifacts. See [Filtering](filtering.md#the-start-and-end-of-a-recording) for the details.

**What you can do:** don't read amplitudes there, or turn the filters off to see the real signal.

## ESI sources on the cortical surface are drawn in the wrong place

**Found in:** version 1.0.0

**What you see:** the ESI volume looks scattered or has gaps. This happens if the sources in your inverse solution aren't on a regular 3D grid, for example because they're on the cortical surface.

**What's going on:** VIDEPE can only draw a volume from a regular grid, and doesn't check whether the sources are on one.

**What you can do:** switch **Volume** off on the layer's card. The sources are then drawn as spheres in the right place.
