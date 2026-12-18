/** A text as it is compared and shown: without the "&" that marks a Windows menu's key, and with single spaces. */
export declare const plain: (s: string) => string;
/** Lower case that is the same on every computer: toLocaleLowerCase makes "FILE" "fıle" in Turkish. */
export declare const fold: (s: string) => string;
