// Which time zone names a Pond takes from its owner's phone: the setup page's server and the root unit that applies one both
// ask. The name comes from a browser, through a sandbox only as far as a file root reads, so it is only ever used once it has
// passed this: letters, digits and a few signs, in one to three parts, as the names in /usr/share/zoneinfo are.

const NAME = /^[A-Za-z][A-Za-z0-9_+-]*(\/[A-Za-z][A-Za-z0-9_+-]*){0,2}$/;
/** More than any name in the database, and no more. */
const LONGEST = 64;

/** The zone, if text is the name of one: "Europe/Lisbon", "UTC", "America/Argentina/Buenos_Aires". */
export function validZone(text: unknown): string | undefined {
  if (typeof text !== "string") return undefined;
  const name = text.trim();
  return name.length <= LONGEST && NAME.test(name) ? name : undefined;
}
