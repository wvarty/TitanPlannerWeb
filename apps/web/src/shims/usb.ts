/** The usb package is WebUSB for Node. The browser has the devices the person allowed this site to use. */
export const usb = { getDevices: async (): Promise<unknown[]> => (await (navigator as { usb?: { getDevices(): Promise<unknown[]> } }).usb?.getDevices()) ?? [] }
