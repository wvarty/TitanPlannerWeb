# 0018. The browser app hosted on Vercel

Status: proposed, 2026-12-26.

The page of `apps/web` for computers, in Chrome and Edge, over https. `corepack pnpm web:vercel` (`apps/web/scripts/vercel.ts`) builds it into `.vercel/output`, by Vercel's Build Output API: the page without source maps, the headers `scripts/pages.ts` gives, and one function, the relay (`scripts/vercel-relay.ts`). `vercel.json` names that command.

**The relay in public.** It takes only the hosts of `src/relay-hosts.ts`, only GET and HEAD, and only requests that a browser marks as this page's own (`Sec-Fetch-Site`). That stops other sites, not a program that sends the header itself: a rate limit belongs in Vercel's firewall. What it passes on is marked as a download in a sandbox, so that a file on github.com can't run as a page of this site. Terrain is kept in Vercel's cache for a week.

**What it is not for.** An iPhone or iPad has no serial ports in any browser, and its browsers open no `ws://` link from an https page: there it can't reach a radio. UDP, TCP and SITL need the desktop app (0015).
