# 0014. The SSH terminal draws with xterm.js

Status: accepted, 2026-12-18.

Titan Planner's SSH terminal reads the ANSI codes itself, into a text box, and knows some of them. Here `@xterm/xterm` 6.0.0 with `@xterm/addon-fit` 0.11.0 does (MIT, maintained, what VS Code's terminal uses, no dependencies). It is loaded with the window. The connection is `ssh2` in the services process, as 0010 has it, with the same remembered keys.

xterm.js writes `<style>` elements, which the app's content security policy refuses. The policy stays as it is: `packages/ui/src/windows/outputs/xterm-document.ts` gives xterm a document that makes style sheets by script of them.
