# 0013. Plugins are ES modules, each in a worker of its own

Status: accepted, 2026-12-18. Decision D-03 (provisional) in `spec/docs/11-decisions-needed.md`.

Titan Planner compiles C# plugins into its own process: one that hangs stops the loop of all of them, and one can do anything the app can. C# plugins cannot run here.

- A plugin is an ES module in `<data folder>/plugins/<name>/` with a `plugin.json`. It runs in a web worker: no window, no files, no Node, and the page's content policy blocks the network.
- The interface it adds is data (texts, values, buttons, tables), drawn by the app's own components. On the HUD it draws on a picture of its own, which is laid over the HUD.
- Sending to a vehicle, writing parameters and changing the plan each need a permission that `plugin.json` names. The person agrees when the plugin is first turned on, and is asked again when the list changes.
- A worker that leaves four pings in a row unanswered, three seconds apart, is ended, and what it added goes.
- The folder is served by the `app:` protocol of the built app. With Vite's dev server only the bundled plugins run.
