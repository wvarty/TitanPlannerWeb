/** A text as it is compared and shown: without the "&" that marks a Windows menu's key, and with single spaces. */
export const plain = (s: string): string => s.replace(/&(?=\S)/g, '').replace(/[ \t]+/g, ' ').replace(/ ?\r?\n ?/g, '\n').trim()

/** Lower case that is the same on every computer: toLocaleLowerCase makes "FILE" "fıle" in Turkish. */
export const fold = (s: string): string => s.toLowerCase()
