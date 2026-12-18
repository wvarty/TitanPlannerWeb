# 0003. Links are event driven

Status: accepted, 2026-12-17.

TP's `MAVLinkInterface` is a blocking reader: whoever waits for an answer reads packets itself, and `giveComport` keeps everyone else quiet meanwhile. `packages/core/src/link` keeps the messages, their order, timeouts and retry counts of each TP request but waits by subscription.

Consequences, each a difference from TP on purpose:

- Requests for different things run side by side. Only the same command, the same parameter or two mission transfers to one vehicle wait for each other. A disarm never waits for a mission or a parameter list.
- Setting a mode reports the vehicle's answer. TP sends `DO_SET_MODE` without waiting; the packets sent are the same.
- Set Waypoint is confirmed by a `MISSION_CURRENT` for that waypoint. TP takes any `MISSION_CURRENT`, which the vehicle also sends regularly, so it could report success early.
- A mission whose count the vehicle refuses stops there. TP carries on sending items.
- `COMMAND_INT` waits on `IN_PROGRESS` as `COMMAND_LONG` does. TP reports it as a failure.
- An integer parameter received in a float is kept whole. TP rounds it to seven digits, which changes values over 10,000,000.
