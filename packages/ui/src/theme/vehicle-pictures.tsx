/** The pictures on the tiles that start a simulated vehicle or install a firmware, on a 64 x 64 grid, in the text's color: what is second to the shape is half of it. */
const rotors = [[15, 17], [49, 17], [15, 47], [49, 47]] as const

/** A plane from above, with a boom under each wing and a rotor at each end of it. */
export const quadPlanePicture = (
  <>
    <path opacity=".5" d="M13.7 19h2.6v26h-2.6zM47.7 19h2.6v26h-2.6z" />
    {rotors.map(([x, y]) => <g key={`${x}${y}`}><circle cx={x} cy={y} r="8.5" fill="none" stroke="currentColor" strokeWidth="2.5" /><circle cx={x} cy={y} r="2.6" /></g>)}
    <path d="M32 4c2.3 0 3.6 3.4 3.6 7.5V26L61 29.5v5L35.6 36l-1.4 15.5 6.8 3.6V59l-9-1.6L23 59v-3.9l6.8-3.6L28.4 36 3 34.5v-5L28.4 26V11.5C28.4 7.4 29.7 4 32 4z" />
  </>
)
/** A submarine from its side: periscope, tower, three portholes and the propeller. */
export const subPicture = (
  <>
    <path d="M24 14h7v2.8h-4.2V20H33a3 3 0 0 1 2.9 2.2L37.5 28h-19l1.6-5.8A3 3 0 0 1 23 20h1z" />
    <path fillRule="evenodd" d="M16 27h22c8 0 13 3.2 17 7.5v7C51 45.8 46 49 38 49H16C8.8 49 4 44.3 4 38s4.8-11 12-11zM16 34.8a3.2 3.2 0 1 0 0 6.4 3.2 3.2 0 0 0 0-6.4zM27 34.8a3.2 3.2 0 1 0 0 6.4 3.2 3.2 0 0 0 0-6.4zM38 34.8a3.2 3.2 0 1 0 0 6.4 3.2 3.2 0 0 0 0-6.4z" />
    <path opacity=".5" d="M57 28.5c2.6 0 4 3.2 4 6.5 0 1.2-.6 2-1.6 2.5v1c1 .5 1.6 1.3 1.6 2.5 0 3.3-1.4 6.5-4 6.5z" />
  </>
)
