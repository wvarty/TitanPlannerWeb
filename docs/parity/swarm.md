# Swarm

Titan Planner (TP): `Swarm/`, `Controls/SwarmControl.cs`. Ours: `packages/core/src/swarm`, `core/src/host/swarm.ts`, `packages/ui/src/fly/swarm`. The loops run in the link host: one at a time, from a press on Start until Stop, until the window closes, or until nothing was heard of the leader for 5 s. Tests: `packages/core/test/swarm/swarm.test.ts` (swarm.test, simulated vehicles), `apps/desktop/test/swarm.sitl.test.ts` (swarm.sitl, three ArduPlanes on one link), `apps/desktop/tests/tools.spec.ts` (tools.spec).

| TP | Ours | Proof |
|---|---|---|
| P-SWARM-01: the aircraft of every link, with ticks, mode, altitude, parameters | `fly/swarm/index.tsx` | tools.spec |
| Commands to those ticked and each one's answer: Set Mode, Arm, Disarm, RTL | `commands.ts` | tools.spec; swarm.sitl (mode and arm to three) |
| The Stacked Orbit, in the tab below the list, with the same ticks | `fly/stacked-orbit/StackedOrbit.tsx` in `index.tsx` | tools.spec (shown, ticks shared); its own document has the rest |
| P-SWARM-03, Formation: leader, places on a grid seen from above or behind, Update Pos, Arm, Takeoff (5 m), Guided, Auto, Disarm, Land | `Formation.tsx`, `Grid.tsx` | tools.spec (drag, start, stop); swarm.test |
| Copters: position and velocity of the place ten times a second, and the leader's heading | `core/swarm/formation.ts` | swarm.test (simulated copters); on ArduCopter: not proven |
| Planes: attitude and thrust, with TP's two controllers | `PlaneStation` | swarm.test; swarm.sitl (two planes stay within 50 m of their places for a minute, while the leader flies in Cruise) |
| Follow the Leader: the leader's trail, each a distance behind the one before | `core/swarm/path.ts`, `run.ts`, `FollowLeader.tsx` | swarm.test; swarm.sitl (two copters behind a third, around a corner) |
| Follow Swarm: ground master, air master, its phases from taking off to landing, separation, lead, V, interleave, making way | `core/swarm/waypoint-leader.ts`, `FollowSwarm.tsx` | swarm.test flies all phases with simulated copters; swarm.sitl (two copters ahead of a third, from taking off to landing) |
| Sequence: layouts, steps, number of drones, image behind, Takeoff (2 m), Run Step, Reset, TP's file | `core/swarm/sequence.ts`, `Sequence.tsx` | swarm.test (file, places); opens: tools.spec; swarm.sitl (three copters take up two layouts) |
| P-MAP-16: the others at half opacity; their lines, or hidden, by GMapMarkerBase_InactiveStyle | `map/VehicleLayer.tsx` | tools.spec (opacity); the other two: not proven |

## Bugs in TP fixed here

- `Swarm/FollowPath.cs` SendCommand never moved to the next place, so every follower flew to the same point. Its trail was counted from the oldest end, so they stayed where the leader had set off, and it grew without end.
- `FollowPath.cs`: a follower whose pilot took it out of Guided was put back. Ours leaves it alone and says so.
- `Swarm/Formation.cs`: a leader that went silent was followed at its last place for ever. Ours ends after 5 s.
- `Formation.cs`: the leader's height above its own home was sent as a height above each follower's. Ours adds the difference of the two homes.
- `Formation.cs`: the bank had no limit; past 180 degrees the plane would have turned the other way. The difference of two headings wasn't taken around north.
- `Swarm/FormationControl.cs`: vehicles began 1 m apart, the first one in the leader's place, and Update Pos set the heights to 0. Ours begin 10 m apart and keep the heights, and Start is refused while two share a place.
- `Swarm/WaypointLeader/DroneGroup.cs`: a vehicle that would not arm was asked again ten times a second. Ours stops with its answer. The parameters it writes are named before Start, and after it with what they were; as in TP they stay written.
- `DroneGroup.cs` GetOffPathDistance: somebody behind a leg's start counted as beside it. Headings were compared without going around north.
- `Swarm/Sequence/LayoutEditor.cs`: taking a drone away removed the one whose ID was the count, if there was one.

## Different

- TP ticks only planes, as its ticks are for the Stacked Orbit. The commands work on any vehicle, so any can be ticked; the Stacked Orbit still takes only planes.
- Follow the Leader's distance can be set, and starts at 10 m; TP has 2 m, fixed.
- The gimbal's side of `Formation.cs` can't be reached from TP's screens, so it isn't here. `Swarm/FollowLeader` and `Swarm/SRB` have no way in either.
