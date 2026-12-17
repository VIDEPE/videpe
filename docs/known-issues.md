# Known issues

Problems in VIDEPE that we know about and haven't fixed yet, and what you can do in the meantime. Found another one? Let us know on [GitHub](https://github.com/VIDEPE/videpe/issues).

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

## Some BrainVision recordings are read wrongly, without an error

**Found in:** version 1.0.0

**What you see:** a recording opens, but the signals make no sense, and it's only half as long as it should be. In another case, the signals look normal but their amplitudes are wrong, for example 10 times too high.

**What's going on:** VIDEPE reads all BrainVision data as 32-bit decimal numbers (`IEEE_FLOAT_32`) in µV. Many recordings are stored as 16-bit integers (`INT_16`) instead, and some use another resolution or unit. VIDEPE doesn't check this.

**What you can do:** open the `.vhdr` file in a text editor. Your recording is read correctly if it says `BinaryFormat=IEEE_FLOAT_32`, and if the channel lines (`Ch1=…`) have a resolution of 1 or none, and µV as the unit. Otherwise, convert the recording to EDF with other software.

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

## Wrong warning about "average" or "median" when you load a montage

**Found in:** version 1.0.0

**What you see:** you drop a montage file that uses Average or Median as a reference, or open a scene with such a montage. VIDEPE then warns that the recording is missing a channel:

> "my_montage.mtg" applied.
> Recording is missing 1 channel.
> It references: (average) — these rows won't be shown.

**What's going on:** the warning is wrong. VIDEPE mistakes `average` and `median` for channel names. The montage is loaded correctly, and the rows are shown with the right reference.

**What you can do:** ignore `average` and `median` in this warning. Other names in it really are missing from your recording, and the rows that use them aren't shown. You don't get this warning if you load the file with **Load** in the [Montage Editor](montage-editor.md#loading-a-montage-file).
