/** What an HC-05 (with "=") and an HC-06 (without) are told: each ignores the other's. TP ConfigHWBT.cs. */
/** speeds, in the order they are tried, with the HC-06's number for each */
export const bluetoothBauds: Readonly<Record<number, number>> = { 57600: 7, 38400: 6, 9600: 4, 19200: 5, 115200: 8, 1200: 1, 2400: 2, 4800: 3 }
export const bluetoothOrder = [57600, 38400, 9600, 19200, 115200, 1200, 2400, 4800] as const
export const bluetoothCommands = (name: string, baud: number, pin: string): string[] => [
  'AT', 'AT+VERSION', 'AT+ROLE=0\r\n', `AT+NAME=${name}\r\n`, `AT+NAME${name}`, `AT+BAUD=${baud}\r\n`, `AT+BAUD${bluetoothBauds[baud]}`, `AT+PSWD=${pin}\r\n`, `AT+PIN${pin}`, 'AT+RESET',
]
