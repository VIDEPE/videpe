# Known issues

Problems in VIDEPE that we know about and haven't fixed yet, and what you can do in the meantime. Found another one? Let us know on [GitHub](https://github.com/VIDEPE/videpe/issues).

## Wrong warning about "average" or "median" when you load a montage

**Found in:** version 1.0.0

**What you see:** you drop a montage file that uses Average or Median as a reference, or open a scene with such a montage. VIDEPE then warns that the recording is missing a channel:

> "my_montage.mtg" applied.
> Recording is missing 1 channel.
> It references: (average) — these rows won't be shown.

**What's going on:** the warning is wrong. VIDEPE mistakes `average` and `median` for channel names. The montage is loaded correctly, and the rows are shown with the right reference.

**What you can do:** ignore `average` and `median` in this warning. Other names in it really are missing from your recording, and the rows that use them aren't shown. You don't get this warning if you load the file with **Load** in the [Montage Editor](montage-editor.md#loading-a-montage-file).
