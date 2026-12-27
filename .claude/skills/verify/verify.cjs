#!/usr/bin/env node
// Checks the site and TV pages in Chromium. Usage: see SKILL.md.
const fs = require("fs");
const http = require("http");
const os = require("os");
const path = require("path");
const { chromium } = require("playwright");

// What the owner decided. Written out here on purpose instead of read from the site,
// so that an accidental change of hours is caught.
const RULES = {
  whatsapp: "4976189730160",
  // day: 1 = Monday ... 7 = Sunday, Berlin time
  site: [
    { name: "trua", day: 2, time: "12:00", lunch: true, dinner: false },
    { name: "giao-ca", day: 2, time: "16:30", lunch: true, dinner: true },
    { name: "toi", day: 2, time: "19:00", lunch: false, dinner: true },
    { name: "thu-7", day: 6, time: "13:00", lunch: false, dinner: true },
    { name: "chu-nhat", day: 7, time: "13:00", lunch: false, dinner: false }
  ],
  tv: [
    { name: "trua", day: 2, time: "12:00", on: [1, 2, 3, 4, 5] },
    { name: "toi", day: 2, time: "19:00", on: [1, 2] },
    { name: "thu-7", day: 6, time: "13:00", on: [1, 2] },
    { name: "chu-nhat", day: 7, time: "13:00", on: [] }
  ],
  tvs: [1, 2, 3, 4, 5]
};

const ROOT = path.resolve(__dirname, "../../..");
const FAKE_ORDER_NUMBER = 555;

const options = { gone: [], has: [], only: "", url: "" };
for (let i = 2; i < process.argv.length; i += 2) {
  const key = process.argv[i].replace(/^--/, "");
  const value = process.argv[i + 1];
  if (!(key in options) || value === undefined) {
    console.error(`Unknown or incomplete option: ${process.argv[i]}`);
    process.exit(2);
  }
  if (Array.isArray(options[key])) options[key].push(value);
  else options[key] = value;
}
if (options.only && !["site", "tv"].includes(options.only)) {
  console.error("--only takes site or tv");
  process.exit(2);
}

const shots = fs.mkdtempSync(path.join(os.tmpdir(), "maiwok-verify-"));
let failures = 0;
let passes = 0;
function check(ok, name, detail = "") {
  if (ok) passes += 1;
  else failures += 1;
  console.log(`${ok ? "  ok  " : "  FAIL"} ${name}${!ok && detail ? `\n         ${detail}` : ""}`);
}

// Runs one scenario; a crash or timeout counts as a failure and the rest still runs.
async function scenario(name, run) {
  console.log(`\n${name}`);
  try {
    await run();
  } catch (error) {
    check(false, `${name}: stopped early`, String(error.message).split("\n").slice(0, 4).join(" "));
  }
}

const TYPES = {
  ".html": "text/html; charset=utf-8", ".js": "text/javascript; charset=utf-8", ".css": "text/css; charset=utf-8",
  ".json": "application/json", ".webp": "image/webp", ".png": "image/png", ".jpg": "image/jpeg",
  ".svg": "image/svg+xml", ".mp4": "video/mp4", ".pdf": "application/pdf"
};

function startServer() {
  const server = http.createServer((req, res) => {
    let file = path.join(ROOT, decodeURIComponent(new URL(req.url, "http://x").pathname));
    if (file.endsWith(path.sep)) file += "index.html";
    if (!file.startsWith(ROOT + path.sep) || !fs.existsSync(file) || !fs.statSync(file).isFile()) {
      res.writeHead(404).end();
      return;
    }
    const size = fs.statSync(file).size;
    const headers = { "Content-Type": TYPES[path.extname(file).toLowerCase()] || "application/octet-stream", "Accept-Ranges": "bytes" };
    const range = /^bytes=(\d+)-(\d*)$/.exec(req.headers.range || "");
    const start = range ? Number(range[1]) : 0;
    const end = range && range[2] ? Math.min(Number(range[2]), size - 1) : size - 1;
    if (range) headers["Content-Range"] = `bytes ${start}-${end}/${size}`;
    headers["Content-Length"] = end - start + 1;
    res.writeHead(range ? 206 : 200, headers);
    const stream = fs.createReadStream(file, { start, end });
    stream.on("error", () => res.destroy());
    res.on("close", () => stream.destroy());
    stream.pipe(res);
  });
  return new Promise((resolve) => server.listen(0, "127.0.0.1", () => resolve(server)));
}

// The next date with this weekday (from tomorrow on) at this Berlin time.
function berlinTime(day, time) {
  const date = new Date(Date.now() + 86400000);
  while ((date.getUTCDay() || 7) !== day) date.setUTCDate(date.getUTCDate() + 1);
  const wanted = `${date.toISOString().slice(0, 10)} ${time}`;
  for (const offset of [1, 2]) {
    const candidate = new Date(`${wanted.replace(" ", "T")}:00Z`).getTime() - offset * 3600000;
    const shown = new Date(candidate).toLocaleString("sv-SE", { timeZone: "Europe/Berlin" }).slice(0, 16);
    if (shown === wanted) return new Date(candidate);
  }
  throw new Error(`No Berlin time for ${wanted}`);
}

// A page with a fixed start time and all outside traffic answered or blocked here.
async function openPage(browser, base, { day, time, viewport, orderServer = "ok" }) {
  const context = await browser.newContext({
    viewport: viewport || { width: 390, height: 844 },
    timezoneId: "Europe/Berlin",
    locale: "de-DE",
    reducedMotion: "reduce",
    serviceWorkers: "block"
  });
  const log = { orders: [], whatsapp: [], errors: [], offline: false };
  const origin = new URL(base).origin;
  await context.route("**/*", async (route) => {
    const request = route.request();
    const url = new URL(request.url());
    if (url.origin === origin && request.method() === "GET") {
      return log.offline ? route.abort("internetdisconnected") : route.continue();
    }
    if (url.hostname === "script.google.com" && request.method() === "POST") {
      log.orders.push(JSON.parse(request.postData()));
      if (orderServer === "down") return route.abort();
      return route.fulfill({
        contentType: "application/json",
        headers: { "Access-Control-Allow-Origin": "*" },
        body: JSON.stringify({ ok: true, number: FAKE_ORDER_NUMBER })
      });
    }
    if (url.hostname === "wa.me") {
      log.whatsapp.push(url);
      return route.fulfill({ contentType: "text/html", body: "WhatsApp (blocked by verify)" });
    }
    return route.abort();
  });
  const page = await context.newPage();
  page.setDefaultTimeout(10000);
  page.on("pageerror", (error) => log.errors.push(error.message));
  page.on("response", (response) => {
    if (response.url().startsWith(origin) && response.status() >= 400) log.errors.push(`${response.status()} ${response.url()}`);
  });
  await page.clock.install({ time: berlinTime(day, time) });
  return { context, page, log };
}

const shot = (page, name) => page.screenshot({ path: path.join(shots, `${name}.png`) });

// Opens every category tab and every page of one menu; returns the shown dish ids and text.
async function walkMenu(page, tabs, grid, pager) {
  const ids = new Set();
  let text = "";
  const count = await page.locator(`${tabs} button`).count();
  for (let i = 0; i < count; i += 1) {
    await page.locator(`${tabs} button`).nth(i).click();
    for (;;) {
      for (const id of await page.locator(`${grid} [data-add]`).evaluateAll((nodes) => nodes.map((node) => node.dataset.add))) ids.add(id);
      text += `\n${await page.locator(grid).innerText()}`;
      const next = page.locator(`${pager} [data-page-action="next"]:not([disabled])`);
      if (!(await next.count())) break;
      await next.click();
    }
  }
  return { ids, text };
}

async function checkMenu(browser, base) {
  await scenario("Menu and pages", async () => {
    const { context, page, log } = await openPage(browser, base, { day: 2, time: "16:30", viewport: { width: 1280, height: 900 } });
    await page.goto(base);
    const data = await page.evaluate(() => {
      const plain = (item) => ({ id: item.id, name: item.name, price: item.price, image: item.image });
      return {
        lunch: lunchMenu.map(plain), dinner: dinnerMenu.map(plain),
        paused: pausedSushiItems.map(plain), hidden: HIDDEN_DISH_IDS
      };
    });
    const all = [...data.lunch, ...data.dinner];
    const duplicate = all.map((item) => item.id).filter((id, index, ids) => ids.indexOf(id) !== index);
    check(!duplicate.length, "every dish id is used once", duplicate.join(", "));
    const badPrice = all.filter((item) => !(typeof item.price === "number" && item.price > 0));
    check(!badPrice.length, "every dish has a price", badPrice.map((item) => item.id).join(", "));

    const lunch = await walkMenu(page, "#lunchCategoryTabs", "#lunchGrid", "#lunchPager");
    const dinner = await walkMenu(page, "#categoryTabs", "#dinnerGrid", "#dinnerPager");
    const compare = (shown, items, label) => {
      const missing = items.filter((item) => !shown.has(item.id)).map((item) => item.id);
      const extra = [...shown].filter((id) => !items.some((item) => item.id === id));
      check(!missing.length && !extra.length, `${label}: all ${items.length} dishes shown, nothing extra`, `missing: ${missing.join(", ") || "-"}; extra: ${extra.join(", ") || "-"}`);
    };
    compare(lunch.ids, data.lunch, "lunch menu");
    compare(dinner.ids, data.dinner, "dinner menu");

    const removed = [...data.paused.map((item) => item.id), ...data.hidden];
    const stillThere = removed.filter((id) => dinner.ids.has(id));
    check(!stillThere.length, "paused and hidden dishes are not in the dinner menu", stillThere.join(", "));
    const found = [];
    for (const item of data.paused) {
      await page.fill("#quickSearch", item.name);
      const names = await page.locator("#quickResults .quick-row strong").allInnerTexts();
      if (names.includes(item.name)) found.push(item.name);
    }
    check(!found.length, "paused dishes are not in the search", found.join(", "));
    await page.fill("#quickSearch", "");

    const images = [...new Set(all.map((item) => item.image))];
    const broken = await page.evaluate(async (list) => {
      const load = (src) => new Promise((resolve) => {
        const image = new Image();
        image.onload = () => resolve(null);
        image.onerror = () => resolve(src);
        image.src = src;
      });
      const shown = [...document.images].map((image) => image.getAttribute("src")).filter(Boolean);
      const wanted = new Set([...shown, ...list, ...list.map(thumbOf), ...imagePool.slice(0, 16), ...imagePool.slice(0, 16).map(thumbOf)]);
      return (await Promise.all([...wanted].map(load))).filter(Boolean);
    }, images);
    check(!broken.length, "all images load", broken.join(", "));

    const links = await page.evaluate(async () => {
      const bad = [];
      for (const link of document.querySelectorAll("a[href]")) {
        const href = link.getAttribute("href");
        if (href.startsWith("#")) {
          if (href.length > 1 && !document.getElementById(href.slice(1))) bad.push(href);
        } else if (link.origin === location.origin) {
          if (!(await fetch(link.href)).ok) bad.push(href);
        }
      }
      return bad;
    });
    check(!links.length, "links inside the site work", links.join(", "));

    const body = await page.evaluate(() => document.body.textContent);
    const visible = `${body}\n${lunch.text}\n${dinner.text}`.toLowerCase();
    for (const text of options.gone) check(!visible.includes(text.toLowerCase()), `gone: "${text}"`, "still on the page");
    for (const text of options.has) check(visible.includes(text.toLowerCase()), `shown: "${text}"`, "not on the page");
    await shot(page, "web-may-tinh");

    await page.setViewportSize({ width: 390, height: 844 });
    await page.goto(base);
    const overflow = await page.evaluate(() => document.documentElement.scrollWidth - window.innerWidth);
    check(overflow <= 1, "no sideways scrolling on a phone", `${overflow}px too wide`);
    await shot(page, "web-dien-thoai");
    await page.locator("#mittagsmenu").scrollIntoViewIfNeeded();
    await page.locator("#lunchGrid .menu-card").first().scrollIntoViewIfNeeded();
    await shot(page, "menu-trua-dien-thoai");
    await page.goto(new URL("hoc-menu/", base).href);
    await shot(page, "hoc-menu");
    check(!log.errors.length, "no errors on the pages", log.errors.join(" | "));
    await context.close();
  });
}

const setCart = (page, cart) => page.addInitScript((value) => sessionStorage.setItem("maiWokCart", value), JSON.stringify(cart));

async function fillAndSubmit(page) {
  await page.fill('#orderForm [name="name"]', "Test Verify");
  await page.fill('#orderForm [name="phone"]', "0761000000");
  await page.locator('#orderForm label:has([name="payment"])').first().click();
  check(await page.locator('#orderForm [name="payment"]').first().isChecked(), "payment can be chosen");
  await page.click("[data-submit-label]");
}

async function orderDish(page, id, sauce) {
  await page.fill("#quickSearch", id);
  const row = page.locator("#quickResults .quick-row").first();
  if (sauce) {
    await row.locator("[data-quick-add]").click();
    check(await page.locator("[data-cart-count]").first().innerText() === "0", "a dish with sauce needs a sauce first");
    await row.locator(".sauce-option", { hasText: sauce }).click();
  }
  await row.locator("[data-quick-add]").click();
}

async function checkOrdering(browser, base) {
  for (const rule of RULES.site) {
    await scenario(`Ordering: ${rule.name} (day ${rule.day}, ${rule.time})`, async () => {
      const { context, page, log } = await openPage(browser, base, rule);
      await page.goto(base);
      for (const [menu, open] of [["lunch", rule.lunch], ["dinner", rule.dinner]]) {
        const buttons = page.locator(`#${menu}Grid [data-add]`);
        const enabled = await page.locator(`#${menu}Grid [data-add]:not([disabled])`).count();
        check(enabled === (open ? await buttons.count() : 0) && (await buttons.count()) > 0, `${menu} is ${open ? "orderable" : "closed"}`, `${enabled} of ${await buttons.count()} buttons enabled`);
      }
      if (!rule.lunch && !rule.dinner) {
        await shot(page, `dat-mon-${rule.name}`);
        await context.close();
        return;
      }

      // Lunch: a card button. Dinner: the search, with a dish that needs a sauce.
      let dish;
      let sauce = "";
      if (rule.lunch) {
        const button = page.locator("#lunchGrid [data-add]").first();
        dish = await page.evaluate((id) => { const item = findItem(id); return { name: item.name, price: item.price }; }, await button.getAttribute("data-add"));
        await button.click();
      } else {
        [dish, sauce] = await page.evaluate(() => {
          const item = dinnerMenu.find((entry) => entry.sauces);
          return [{ id: item.id, name: item.name, price: item.price }, item.sauces[1]];
        });
        await orderDish(page, dish.id, sauce);
      }
      const total = await page.evaluate((price) => euro.format(price), dish.price);
      check(await page.locator("#cartTotal").textContent() === total, "cart total matches the dish price");

      await page.locator("[data-pickup-times] [data-time]").last().click();
      await shot(page, `dat-mon-${rule.name}`);
      await fillAndSubmit(page);
      await page.locator("#orderNotice .order-number").waitFor();
      const notice = await page.locator("#orderNotice").innerText();
      check(notice.includes(String(FAKE_ORDER_NUMBER)), "order number is shown", notice);
      check(log.orders.length === 1, "order goes to the server once", `${log.orders.length} times`);
      await page.waitForTimeout(500);
      const message = log.whatsapp[0]?.searchParams.get("text") || "";
      check(log.whatsapp.length === 1 && log.whatsapp[0].pathname === `/${RULES.whatsapp}`, "WhatsApp opens for the restaurant's number", log.whatsapp.map((url) => url.pathname).join(", ") || "did not open");
      check([dish.name, total, "Test Verify", sauce, String(FAKE_ORDER_NUMBER)].every((part) => message.includes(part)), "WhatsApp message has dish, sauce, price, name and number", message);
      check(!log.errors.length, "no errors on the page", log.errors.join(" | "));
      await shot(page, `dat-mon-${rule.name}-xong`);
      await context.close();
    });
  }

  await scenario("Ordering: lunch dish still in the cart in the evening", async () => {
    const { context, page, log } = await openPage(browser, base, { day: 2, time: "19:00" });
    await setCart(page, [{ id: "L1", qty: 1, note: "" }]);
    await page.goto(base);
    await fillAndSubmit(page);
    const notice = await page.locator("#orderNotice").innerText();
    check(await page.locator("#orderNotice.error").count() === 1 && !log.orders.length && !log.whatsapp.length, "order is refused with a message", notice);
    await context.close();
  });

  await scenario("Ordering: order server not reachable", async () => {
    const { context, page, log } = await openPage(browser, base, { day: 2, time: "12:00", orderServer: "down" });
    await setCart(page, [{ id: "L1", qty: 1, note: "" }]);
    await page.goto(base);
    await page.locator("[data-pickup-times] [data-time]").last().click();
    await fillAndSubmit(page);
    await page.locator("#orderNotice .order-number").waitFor();
    await page.waitForTimeout(500);
    const number = Number(await page.locator("#orderNotice .order-number strong").innerText());
    check(number >= 900 && number <= 999 && log.whatsapp.length === 1, "customer still gets a number and WhatsApp", `number ${number}, WhatsApp ${log.whatsapp.length}`);
    await context.close();
  });
}

// Reads the brightness of a screenshot. A picture has contrast; a white or black screen has none.
async function brightness(page, name) {
  const png = await shot(page, name);
  const helper = await page.context().newPage();
  const result = await helper.evaluate(async (data) => {
    const image = new Image();
    image.src = `data:image/png;base64,${data}`;
    await image.decode();
    const canvas = document.createElement("canvas");
    canvas.width = 160;
    canvas.height = 90;
    const draw = canvas.getContext("2d");
    draw.drawImage(image, 0, 0, 160, 90);
    const pixels = draw.getImageData(0, 0, 160, 90).data;
    const values = [];
    for (let i = 0; i < pixels.length; i += 4) values.push((pixels[i] + pixels[i + 1] + pixels[i + 2]) / 3);
    const mean = values.reduce((sum, value) => sum + value, 0) / values.length;
    const spread = Math.sqrt(values.reduce((sum, value) => sum + (value - mean) ** 2, 0) / values.length);
    return { mean: Math.round(mean), spread: Math.round(spread) };
  }, png.toString("base64"));
  await helper.close();
  return result;
}

async function checkPicture(page, name, label) {
  await page.waitForFunction(() => {
    const media = document.querySelector("#stage img, #stage video, #bild");
    return media && (media.tagName === "VIDEO" ? media.readyState >= 2 && media.currentTime > 0.2 : media.complete && media.naturalWidth > 0);
  }, null, { timeout: 20000, polling: 200 }).catch(() => {});
  const media = await page.evaluate(async () => {
    const node = document.querySelector("#stage img, #stage video, #bild");
    if (!node) return { problem: `nothing shown: ${document.body.innerText.trim() || "empty"}` };
    if (node.tagName !== "VIDEO") return node.naturalWidth ? {} : { problem: `image not loaded: ${node.src}` };
    return node.readyState >= 2 && node.currentTime > 0.2 ? {} : { problem: `video not playing: ${node.src}` };
  });
  const light = await brightness(page, name);
  check(!media.problem && light.spread >= 10, label, media.problem || `screen is ${light.mean > 127 ? "white" : "black"} (brightness ${light.mean}, contrast ${light.spread})`);
}

async function checkTv(browser, base) {
  const screen = { width: 1280, height: 720 };
  const tvUrl = (tv) => new URL(`tv/?tv=${tv}`, base).href;
  for (const rule of RULES.tv) {
    await scenario(`TV: ${rule.name} (day ${rule.day}, ${rule.time})`, async () => {
      for (const tv of RULES.tvs) {
        const { context, page, log } = await openPage(browser, base, { ...rule, viewport: screen });
        await page.goto(tvUrl(tv));
        await page.waitForFunction(() => window.TV_PLAYLISTS, null, { polling: 100 });
        if (rule.on.includes(tv)) {
          await checkPicture(page, `tv${tv}-${rule.name}`, `TV ${tv} shows its picture`);
        } else {
          const light = await brightness(page, `tv${tv}-${rule.name}`);
          check(light.mean === 0 && light.spread === 0, `TV ${tv} is off (black)`, `brightness ${light.mean}, contrast ${light.spread}`);
        }
        if (log.errors.length) check(false, `TV ${tv} has no errors`, log.errors.join(" | "));
        await context.close();
      }
    });
  }

  await scenario("TV: switches on at opening time, survives a network failure", async () => {
    const { context, page, log } = await openPage(browser, base, { day: 2, time: "10:45", viewport: screen });
    await page.goto(tvUrl(1));
    await page.waitForFunction(() => window.TV_PLAYLISTS, null, { polling: 100 });
    check(!(await page.locator("#stage video, #stage img").count()), "TV 1 is off before opening");
    // The page reloads itself after 10 minutes; the network is already gone by then.
    await page.clock.runFor(9 * 60 * 1000);
    log.offline = true;
    await page.clock.runFor(5 * 60 * 1000);
    log.offline = false;
    await page.clock.runFor(3 * 60 * 1000);
    await page.waitForTimeout(1000);
    await checkPicture(page, "tv1-mo-cua", "TV 1 switched on by itself");
    await page.clock.runFor(9 * 60 * 1000);
    log.offline = true;
    await page.clock.runFor(5 * 60 * 1000);
    await checkPicture(page, "tv1-mat-mang", "TV 1 keeps its picture without network");
    await context.close();
  });

  await scenario("TV: single-picture pages and old TV browsers", async () => {
    for (const file of ["box.html", "tv3.html"]) {
      const { context, page } = await openPage(browser, base, { day: 2, time: "12:00", viewport: screen });
      await page.goto(new URL(`tv/${file}`, base).href);
      await checkPicture(page, file.replace(".html", ""), `${file} shows its picture`);
      await context.close();
    }
    const { context, page } = await openPage(browser, base, { day: 2, time: "12:00", viewport: screen });
    await page.goto(tvUrl(1));
    const modern = await page.evaluate(async () => {
      const bad = [];
      for (const file of ["index.html", "playlist.js", "box.html", "tv3.html"]) {
        const text = await (await fetch(file)).text();
        const scripts = file.endsWith(".js") ? [text] : [...text.matchAll(/<script>([\s\S]*?)<\/script>/g)].map((match) => match[1]);
        const code = scripts.join("\n").replace(/\/\*[\s\S]*?\*\//g, "").replace(/(^|\s)\/\/.*$/gm, "");
        if (/=>|`|\b(let|const|class|async|await)\b/.test(code)) bad.push(file);
      }
      return bad;
    });
    check(!modern.length, "TV scripts use only old JavaScript (Samsung TVs)", modern.join(", "));
    await context.close();
  });
}

(async () => {
  const server = options.url ? null : await startServer();
  const base = options.url ? options.url.replace(/\/?$/, "/") : `http://127.0.0.1:${server.address().port}/`;
  // Locally every outside address goes to a dead proxy, as a second lock behind the routing in openPage.
  const browser = await chromium.launch(server ? { proxy: { server: "http://127.0.0.1:9", bypass: "127.0.0.1" } } : {});
  console.log(`Checking ${base}`);
  if (options.only !== "tv") {
    await checkMenu(browser, base);
    await checkOrdering(browser, base);
  }
  if (options.only !== "site") await checkTv(browser, base);
  await browser.close();
  server?.close();
  server?.closeAllConnections();
  console.log(`\n${failures ? "FAILED" : "PASSED"}: ${passes} ok, ${failures} failed\nScreenshots: ${shots}`);
  process.exitCode = failures ? 1 : 0;
})();
