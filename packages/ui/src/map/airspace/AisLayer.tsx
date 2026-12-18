import { useState } from 'react'
import boats from './boats.png?url'
import { MapMarker } from '../layers.tsx'
import { useMap } from '../MapView.tsx'
import { useAis, vesselText } from './ais.ts'
import { Tip } from './AdsbLayer.tsx'

/** TP GMapMarkerAISBoat: the green boat of its sprite sheet (8 by 14 pictures of 30 px; column 3, row 0), 40 px, turned to the heading. */
const SIZE = 40, SCALE = SIZE / 30

/** The ships vehicles tell of with AIS_VESSEL; the tooltip shows while the pointer is over one. TP FlightData.cs "draw AIS". */
export function AisLayer() {
  const map = useMap()
  const vessels = useAis((s) => s.vessels)
  const [over, setOver] = useState<number>()
  const tip = vessels.find((v) => v.mmsi === over)
  return (
    <>
      {vessels.map((v) => (
        <MapMarker key={v.mmsi} at={v} z={2}>
          <div
            role="img" aria-label={`AIS vessel ${v.mmsi}`}
            onMouseEnter={() => setOver(v.mmsi)} onMouseLeave={() => setOver((o) => (o === v.mmsi ? undefined : o))}
            style={{
              width: SIZE, height: SIZE, transform: `rotate(${v.heading - map.getBearing()}deg)`,
              background: `url(${boats}) ${-90 * SCALE}px 0 / ${240 * SCALE}px ${420 * SCALE}px no-repeat`,
            }}
          />
        </MapMarker>
      ))}
      {tip && <Tip at={tip} text={vesselText(tip)} />}
    </>
  )
}
