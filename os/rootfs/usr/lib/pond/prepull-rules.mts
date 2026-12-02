// Which images a Pond pulls before it switches to a new Mayfly: the ones that Mayfly pins, in the images.json its build leaves
// beside it. The file comes from an image the box has already checked for the owner's signature, and is read as any text is: only a
// short list of references pinned by digest is taken, since each is handed to Podman.

/** More than any Mayfly pins today, and a bound on what a list can ask a Pond to pull. */
export const MAX_IMAGES = 12;

// A registry, a path, an optional tag, and the digest that pins it: nothing Podman could take for an option or a transport.
const REFERENCE = /^[a-z0-9][a-z0-9.-]*(?::[0-9]+)?(?:\/[a-z0-9][a-z0-9._-]*)+(?::[\w][\w.-]{0,127})?@sha256:[0-9a-f]{64}$/;

/** The images in the text of an images.json, or what is wrong with it. */
export function imagesIn(text: string): { readonly images: readonly string[] } | { readonly problem: string } {
  let found: unknown;
  try {
    found = JSON.parse(text);
  } catch {
    return { problem: "images.json is not JSON" };
  }
  if (!Array.isArray(found)) return { problem: "images.json is not a list" };
  if (found.length > MAX_IMAGES) return { problem: `images.json lists more than ${MAX_IMAGES} images` };
  const bad = found.find((image) => typeof image !== "string" || !REFERENCE.test(image));
  return bad === undefined ? { images: [...new Set(found as string[])] } : { problem: `images.json lists ${JSON.stringify(bad).slice(0, 80)}, which isn't an image pinned by digest` };
}
