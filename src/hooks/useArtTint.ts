import { useEffect, useState } from "react";

/** Average colour of the album artwork, darkened so white text on it stays readable. */
export function useArtTint(dataUrl: string | null | undefined) {
  const [tint, setTint] = useState<string | null>(null);
  useEffect(() => {
    if (!dataUrl) { setTint(null); return; }
    let active = true;
    const image = new Image();
    image.onload = () => {
      const canvas = document.createElement("canvas");
      canvas.width = canvas.height = 8;
      const context = canvas.getContext("2d");
      if (!context || !active) return;
      context.drawImage(image, 0, 0, 8, 8);
      const pixels = context.getImageData(0, 0, 8, 8).data;
      let r = 0, g = 0, b = 0;
      for (let i = 0; i < pixels.length; i += 4) { r += pixels[i]; g += pixels[i + 1]; b += pixels[i + 2]; }
      const count = pixels.length / 4;
      // Scale so the brightest channel sits around 90/255: a deep tint, never a bright wash.
      const scale = 90 / Math.max(1, r / count, g / count, b / count);
      setTint(`rgb(${Math.round(r / count * scale)}, ${Math.round(g / count * scale)}, ${Math.round(b / count * scale)})`);
    };
    image.src = dataUrl;
    return () => { active = false; };
  }, [dataUrl]);
  return tint;
}
