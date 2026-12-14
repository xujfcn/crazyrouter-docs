// Runs attribution.js in a simulated docs page and checks the cr_attribution
// cookie and the link rewrite. Usage: node scripts/verify-attribution.mjs
import { readFileSync } from "node:fs";
import vm from "node:vm";
import assert from "node:assert/strict";

const source = readFileSync(new URL("../attribution.js", import.meta.url), "utf8");

function runPage({ href, referrer = "", cookie = "" }) {
  const url = new URL(href);
  const jar = new Map();
  if (cookie) jar.set("cr_attribution", cookie);
  const written = [];
  const document = {
    referrer,
    get cookie() {
      return [...jar].map(([k, v]) => `${k}=${v}`).join("; ");
    },
    set cookie(value) {
      written.push(value);
      const pair = value.split(";")[0];
      const i = pair.indexOf("=");
      jar.set(pair.slice(0, i), pair.slice(i + 1));
    },
    addEventListener() {},
  };
  const window = { location: { hostname: url.hostname, origin: url.origin, pathname: url.pathname, search: url.search, protocol: url.protocol, href } };
  vm.runInNewContext(source, { window, document, URL, URLSearchParams, Date, JSON, encodeURIComponent, decodeURIComponent });
  const raw = jar.get("cr_attribution");
  return { window, written, cookie: raw && JSON.parse(decodeURIComponent(raw)), rawCookie: raw };
}

const google = runPage({ href: "https://docs.crazyrouter.com/en/chat/openai/completions", referrer: "https://www.google.com/search?q=x" });
assert.match(google.written[0], /Domain=\.crazyrouter\.com/);
assert.match(google.written[0], /Secure/);
assert.equal(google.cookie.first_touch.landing_referrer, "https://www.google.com/search");
assert.equal(google.cookie.first_touch.entry_tool, "docs");
assert.equal(google.cookie.first_touch.entry_host, "docs.crazyrouter.com");
assert.equal(google.cookie.first_touch.utm_source, undefined);
assert.equal(google.cookie.source_site, "crazyrouter_docs");

// An existing sourced first touch (e.g. a Google Ads click on the main site) is never replaced.
const paid = JSON.stringify({ first_touch: { gclid: "CLICK", utm_source: "google", landing_page: "/" }, last_touch: { gclid: "CLICK", utm_source: "google" } });
const later = runPage({ href: "https://docs.crazyrouter.com/en/quickstart", referrer: "https://github.com/x/y", cookie: encodeURIComponent(paid) });
assert.equal(later.cookie.first_touch.gclid, "CLICK");
assert.equal(later.cookie.last_touch.landing_referrer, "https://github.com/x/y");

// A direct docs visit keeps both touches as they were.
const direct = runPage({ href: "https://docs.crazyrouter.com/en/quickstart", cookie: encodeURIComponent(paid) });
assert.equal(direct.cookie.first_touch.gclid, "CLICK");
assert.equal(direct.cookie.last_touch.utm_source, "google");

// A sourceless first touch (only a landing page) is filled in by a real source.
const sourceless = JSON.stringify({ first_touch: { landing_page: "/sign-in" }, last_touch: { landing_page: "/sign-in" } });
const filled = runPage({ href: "https://docs.crazyrouter.com/?utm_source=newsletter&utm_campaign=dec", cookie: encodeURIComponent(sourceless) });
assert.equal(filled.cookie.first_touch.utm_source, "newsletter");
assert.equal(filled.cookie.first_touch.utm_campaign, "dec");

// Navigation inside our own property is not a source.
const internal = runPage({ href: "https://docs.crazyrouter.com/en/quickstart", referrer: "https://crazyrouter.com/en/pricing" });
assert.equal(internal.cookie.first_touch.landing_referrer, undefined);

// Other hosts (previews, local dev) never write the shared cookie.
assert.equal(runPage({ href: "https://crazyrouter-docs.mintlify.app/en/quickstart", referrer: "https://www.google.com/" }).written.length, 0);

// Links to the main site: docs is the entry, never utm_source.
const { retagMainSiteLink } = google.window.__crDocsAttribution;
for (const href of [
  "https://crazyrouter.com/en/models/openai?utm_source=docs&utm_medium=related",
  "https://crazyrouter.com/en/models/openai?entry_host=docs.crazyrouter.com&entry_tool=docs",
]) {
  const anchor = { href };
  retagMainSiteLink(anchor);
  const url = new URL(anchor.href);
  assert.equal(url.searchParams.get("utm_source"), null, href);
  assert.equal(url.searchParams.get("utm_medium"), null, href);
  assert.equal(url.searchParams.get("entry_tool"), "docs", href);
  assert.equal(url.searchParams.get("entry_host"), "docs.crazyrouter.com", href);
  assert.equal(url.searchParams.get("entry_path"), "/en/chat/openai/completions", href);
}
const external = { href: "https://github.com/xujfcn" };
retagMainSiteLink(external);
assert.equal(external.href, "https://github.com/xujfcn");
const campaign = { href: "https://crazyrouter.com/register?utm_source=partner&aff=X" };
retagMainSiteLink(campaign);
assert.equal(new URL(campaign.href).searchParams.get("utm_source"), "partner");
assert.equal(new URL(campaign.href).searchParams.get("aff"), "X");

console.log("docs attribution: all checks passed");
