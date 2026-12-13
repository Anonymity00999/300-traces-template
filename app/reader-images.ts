import manifest from "./data/reader-images.json" with { type: "json" };

type Rendition = { url: string; width: number; height: number };
export const readerPhotos: Readonly<Record<string, Rendition>> = manifest.photos;

// Fit the minimum cover height of 490px even when the viewport is narrower.
// Vite's preload links and the React picture must select exactly the same file.
function source(images: readonly Rendition[], media: string, sizes: string) {
  return {
    media,
    sizes,
    srcSet: images.map(image => `${image.url} ${image.width}w`).join(", "),
    original: images[images.length - 1].url,
  };
}

export const coverSources = [
  source(manifest.covers.mobile, "(max-width: 580px)", "(max-width: 472px) 472px, 100vw"),
  source(manifest.covers["4k"], "(width > 580px)", "(max-width: 872px) 872px, 100vw"),
] as const;
