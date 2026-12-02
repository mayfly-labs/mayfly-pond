// Which images a Pond has found to fail, so it never switches to one again: the logic of failed-image.mts, which reads and writes.
// bootc says which image is booted and which is staged by the digest of its manifest, so that is what is remembered.

/** The fields of `bootc status --format=json` the guard reads. */
export interface BootcDeployments {
  readonly status?: {
    readonly booted?: { readonly image?: { readonly imageDigest?: string } } | null;
    readonly staged?: { readonly image?: { readonly imageDigest?: string } } | null;
  };
}

/** How many failed images a Pond remembers: the newest, so a file that only ever grows can't. */
export const REMEMBERED = 20;

/** The digest of the image that is booted, or staged for the next boot, if bootc says. */
export function digestOf(bootc: BootcDeployments, which: "booted" | "staged"): string | undefined {
  const digest = bootc.status?.[which]?.image?.imageDigest;
  return typeof digest === "string" && /^sha256:[0-9a-f]{64}$/.test(digest) ? digest : undefined;
}

/** The file's digests, one a line, with no blank or unlikely lines. */
export function parseFailed(text: string): string[] {
  return text.split("\n").map((line) => line.trim()).filter((line) => /^sha256:[0-9a-f]{64}$/.test(line));
}

/** The failed images with one more, once, and no more than are remembered. */
export function remember(failed: readonly string[], digest: string): string[] {
  return [...failed.filter((one) => one !== digest), digest].slice(-REMEMBERED);
}

/** Whether the image staged for the next boot is one that failed here before. Not when bootc says nothing is staged. */
export function stagedHasFailed(bootc: BootcDeployments, failed: readonly string[]): boolean {
  const staged = digestOf(bootc, "staged");
  return staged !== undefined && failed.includes(staged);
}
