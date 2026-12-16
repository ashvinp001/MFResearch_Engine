/**
 * App entry — hash router for the Prosperr website.
 *
 *   #/                    Home (landing page)
 *   #/portfolio-analyzer  Portfolio Analyzer (CAS → reports)
 *   #/fund-research       Fund Research (#/fund-research/<category> for one category)
 *   #/fund-scorecard      Fund Scorecard (internal: funds rated and ranked per category)
 *   #/model-portfolio     Portfolio Builder
 *   #/calculators         Calculators (#/calculators/<calculator> for one calculator)
 *
 * Every navigation mounts a fresh page, so no client data carries over.
 * Who is signed in decides the tabs: the team login does not see the Fund Scorecard (shared/access.js); the
 * server refuses its settings to that login as well.
 */

import { mountSiteShell } from "./shell.js";
import { ROUTES, SITE_NAV } from "./shared/site-config.js";
import { access, hiddenRoutes, signOut } from "./shared/access.js";
import { renderHomePage } from "./pages/home-page.js";
import { renderFundResearchPage } from "./pages/fund-research-page.js";
import { renderFundScorecardPage } from "./pages/fund-scorecard-page.js";
import { renderModelPortfolioPage } from "./pages/model-portfolio-page.js";
import { renderCalculatorsPage } from "./pages/calculators-page.js";
import { mountPortfolioAnalyzer } from "./portfolio-analyzer/workflow.js";

const who = await access();
const hidden = hiddenRoutes(who.role);
const shell = mountSiteShell(document.getElementById("app"), {
  hidden,
  account: who.signedIn ? { label: who.role === "admin" ? "Admin" : "Team", onSignOut: signOut } : null,
});

const PAGES = {
  [ROUTES.HOME]: (view) => renderHomePage(view),
  [ROUTES.PORTFOLIO_ANALYZER]: (view) => mountPortfolioAnalyzer(view).showUpload(),
  [ROUTES.FUND_RESEARCH]: (view, sub) => renderFundResearchPage(view, sub),
  [ROUTES.FUND_SCORECARD]: (view, sub) => renderFundScorecardPage(view, sub),
  [ROUTES.MODEL_PORTFOLIO]: (view) => renderModelPortfolioPage(view),
  [ROUTES.CALCULATORS]: (view, sub) => renderCalculatorsPage(view, sub),
};

// Moving between tabs cross-fades the page (the browser's View Transitions); the menu and Arth stay still. Browsers
// without it, and visitors who ask for reduced motion, get the instant change.
const fade = typeof document.startViewTransition === "function" && !matchMedia("(prefers-reduced-motion: reduce)").matches;
let firstRender = true;

function render() {
  if (fade && !firstRender) {
    // The page area is named only during the fade, so pop-ups on a page are never held below the menu.
    document.documentElement.classList.add("is-page-fade");
    document.startViewTransition(show).finished.finally(() => document.documentElement.classList.remove("is-page-fade"));
    return;
  }
  firstRender = false;
  show();
}

function show() {
  // Fund Research, Fund Scorecard and Calculators have sub-pages: #/<page>/<item>.
  const parent = [ROUTES.FUND_RESEARCH, ROUTES.FUND_SCORECARD, ROUTES.CALCULATORS].find((r) => location.hash.startsWith(`${r}/`));
  const [base, sub] = parent ? [parent, location.hash.slice(parent.length + 1)] : [location.hash, null];
  const route = PAGES[base] && !hidden.includes(base) ? base : ROUTES.HOME;   // a hidden page opens Home
  if (hidden.includes(base)) history.replaceState(null, "", ROUTES.HOME);    // …and the address shows Home too
  shell.setActive(route);
  // Browser tab: the logo icon plus the page's own name, e.g. "Portfolio Analyzer".
  document.title = SITE_NAV.find((link) => link.href === route)?.label ?? "Home";
  PAGES[route](shell.view, sub);
  window.scrollTo(0, 0);
}

// The research assistant, when its files are present (they are kept out of the repository): it reads the data and the
// engine's results and changes nothing. Without it the site runs exactly the same. Started before the first page, so
// its files are not queued behind a data-heavy page's requests (Portfolio Builder) and it shows straight away.
// Started before the page so its small files are not queued behind the page's data; the page does not wait for it
// (the robot shows as its recorded movement at once; the live 3D one is built later, when the browser is idle).
import("./assistant/assistant.js")
  .then((m) => { m.mountAssistant(); })
  .catch((error) => console.debug("Research assistant not loaded:", error.message));
window.addEventListener("hashchange", render);
render();
