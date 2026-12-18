/** The settings in the order they show, TP's names for them, and what each does. TP Radio/Sikradio.Layout.cs, Sikradio.resx. A radio writes some with "/" for the last "_". */
type Row = readonly [id: string, name: string, does: string]
export const groups: readonly { title: string; rows: readonly Row[] }[] = [
  { title: 'The same on both radios', rows: [
    ['NETID', 'Net ID', 'Radios only hear others with the same one'], ['AIR_SPEED', 'Air data rate', 'A lower one reaches farther'], ['MIN_FREQ', 'Lowest frequency', 'It hops from here to the highest one'],
    ['MAX_FREQ', 'Highest frequency', 'Keep to the band your country allows'], ['NUM_CHANNELS', 'Channels', 'How many frequencies it hops between'], ['ECC', 'Error correction', 'Repairs errors, for half the data rate'],
    ['MAVLINK', 'Framing', 'Low latency is for flying with a joystick'], ['MAX_WINDOW', 'Max window', "The longest one sends before it is the other's turn"], ['ENCRYPTION_LEVEL', 'Encryption', 'So that nobody else can listen in'],
  ] },
  { title: 'Each radio', rows: [
    ['SERIAL_SPEED', 'Serial speed', 'That of what the radio is plugged into'], ['TXPOWER', 'Transmit power', 'Turn it down for tests up close'], ['DUTY_CYCLE', 'Duty cycle', 'The most of the time it may send'],
    ['LBT_RSSI', 'Listen before talk', 'Waits while others are sending'], ['OPPRESEND', 'Resend', 'Sends packets twice when there is time for it'], ['RTSCTS', 'Flow control', 'Needs the RTS and CTS wires'],
    ['ANT_MODE', 'Antennas', 'The antennas it sends and listens with'], ['RATE_FREQBAND', 'Country and band', 'Sets the frequencies and speeds allowed there'], ['FORMAT', 'Settings format', "The version of the radio's list of settings"],
  ] },
  { title: 'Pins', rows: [
    ['GPI1_1R_CIN', 'R/C input, pin 1.1', 'Takes in PPM, for the other radio to give out'], ['GPO1_1R_COUT', 'R/C output, pin 1.1', 'Gives out the PPM the other radio takes in'],
    ['GPO1_3SBUSIN', 'SBUS input, pin 1.3', 'Takes in SBUS, for the other radio to give out'], ['GPO1_3SBUSOUT', 'SBUS output, pin 1.3', 'Gives out the SBUS the other radio takes in'],
    ['GPO1_1SBUSIN', 'SBUS input, pin 1.1', 'Takes in SBUS, for the other radio to give out'], ['GPO1_1SBUSOUT', 'SBUS output, pin 1.1', 'Gives out the SBUS the other radio takes in'],
    ['FSFRAMELOSS', 'Failsafe after', 'Lost in a row, before the R/C output is in failsafe'], ['GPO1_3STATLED', 'Status LED, pin 1.3', "An LED on the pin shows the link as the radio's own does"],
    ['GPO1_0TXEN485', 'RS-485 sending, pin 1.0', 'Is on while it sends to an RS-485 bus'], ['GPI1_2AUXIN', 'Aux input, pin 1.2', 'Receives for a second serial port'], ['GPO1_3AUXOUT', 'Aux output, pin 1.3', 'Sends for a second serial port'],
    ['AUXSER_SPEED', 'Aux serial speed', 'Of the second serial port'],
  ] },
  { title: 'Networks of several radios', rows: [
    ['NODEID', 'Node ID', "Each radio's own number. 0 is the base"], ['NODEDESTINATION', 'Destination', 'The radio it sends to'], ['DESTID', 'Destination', 'The radio it sends to'], ['NODECOUNT', 'Node count', 'How many radios there are'],
    ['NETCOUNT', 'Net count', 'How many networks there are'], ['SYNCANY', 'Sync any', 'Keeps time with any radio, not only the base'], ['MASTERBACKUP', 'Master backup', 'Takes over when the base is gone'],
  ] },
]
export const order = groups.flatMap((g) => g.rows.map((r) => r[0]))
