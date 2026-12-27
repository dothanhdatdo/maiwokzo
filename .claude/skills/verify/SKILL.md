---
name: verify
description: Check the Mai Wok website and TV pages in a real browser before saying a change is done. Use after any edit to index.html, menu-data.js, script.js, style.css, hoc-menu/ or tv/ (menu, prices, hours, ordering, playlist, media), and when asked to test the site. Never sends a real order.
---

# Verify the Mai Wok site

Do not report a change as done until this passes and you have looked at the screenshots.

## 1. Run the check

From the repository root (needs Node and Playwright with Chromium):

```bash
node .claude/skills/verify/verify.cjs
```

It serves the working copy locally, sets the browser clock, and covers:

- **Menu:** every category and page shows exactly the dishes in `menu-data.js`; paused and hidden dishes are gone, also from the search; no broken images.
- **Ordering:** weekday lunch, the lunch/dinner overlap, evening and Saturday, each through to the WhatsApp message; Sunday closed; a lunch dish left in the cart after lunch; order server down.
- **TV 1–5:** on or off as scheduled, picture really visible (not white, not black), video moving, switching on by itself at opening time, still showing after the network drops.

Options:

| Option | Use |
|---|---|
| `--gone "Text"` | You removed something. Fails if the text is still anywhere on the page or in the menu. Repeatable. |
| `--has "Text"` | You added or renamed something. Fails if it is not shown. Repeatable. |
| `--only site` / `--only tv` | While fixing. Run everything once before reporting. |
| `--url https://dothanhdatdo.github.io/maiwokzo/` | Check the published site after a merge. Wait for GitHub Pages to finish first. |

Always pass `--gone` for a removal and `--has` for an addition. The general checks compare the page with the menu file, so they cannot know that a dish left in the file should have been removed.

## 2. Look at the screenshots

The script prints the folder. Open the ones your change touches and look for cut-off text, overlaps and wrong pictures. TV menus are pictures and videos exported from Canva: the script cannot read the prices in them, so compare them with `menu-data.js` by eye when a dish or price changed.

## 3. If something fails

Fix the cause and run again. Do not loosen a check to get a pass. The one exception is `RULES` at the top of `verify.cjs`: it holds the opening hours and TV schedule as the owner set them, so update it only when the owner asked for different hours.

## Never send a real order

Orders write to the restaurant's Google Sheet and open WhatsApp to the restaurant. The script answers both itself and blocks every other outside address. Do not test ordering by hand in a normal browser or with `curl` against `ORDER_ENDPOINT` or `STATS_ENDPOINT`.

## Report

Say in plain Vietnamese what was checked, what failed, and what was not checked (for example the real TV hardware, or the published site if you only ran it locally).
