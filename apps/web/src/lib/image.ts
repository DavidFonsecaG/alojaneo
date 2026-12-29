const MAX_FILE_BYTES = 40 * 1024 * 1024;

// Turn a photo someone picked into a JPEG data URL, scaled down to fit
// `maxSide`. The API only takes JPEG, PNG, WebP and GIF, and pictures saved from
// the web are often AVIF named ".jpg": anything the browser can show will do.
// It also keeps the booking page quick, whatever the camera produced.
// Throws an Error with a message for the person.
export async function photoToJpeg(file: File, maxSide: number): Promise<string> {
  if (file.size > MAX_FILE_BYTES) {
    throw new Error("That photo is over 40 MB. Choose a smaller one.");
  }
  const url = URL.createObjectURL(file);
  try {
    const img = new Image();
    img.src = url;
    try {
      await img.decode();
    } catch {
      throw new Error(
        /\.hei[cf]$/i.test(file.name)
          ? "This is an iPhone HEIC photo, which this browser can't open. Save it as JPEG and try again."
          : "We couldn't open that file as a photo. Try a JPEG or PNG.",
      );
    }
    const scale = Math.min(
      1,
      maxSide / Math.max(img.naturalWidth, img.naturalHeight),
    );
    const canvas = document.createElement("canvas");
    canvas.width = Math.max(1, Math.round(img.naturalWidth * scale));
    canvas.height = Math.max(1, Math.round(img.naturalHeight * scale));
    const ctx = canvas.getContext("2d");
    if (!ctx) throw new Error("We couldn't prepare that photo. Try another one.");
    // JPEG has no transparency; without this, clear areas turn black.
    ctx.fillStyle = "#ffffff";
    ctx.fillRect(0, 0, canvas.width, canvas.height);
    ctx.imageSmoothingQuality = "high";
    ctx.drawImage(img, 0, 0, canvas.width, canvas.height);
    return canvas.toDataURL("image/jpeg", 0.85);
  } finally {
    URL.revokeObjectURL(url);
  }
}
