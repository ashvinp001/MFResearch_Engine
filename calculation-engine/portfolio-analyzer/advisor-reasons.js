/**
 * The reason for a call the ADVISOR chose (v2.6, owner): written to support that call, from the fund's own numbers and
 * its place in the portfolio — never a claim the numbers do not back.
 *
 *   Hold    — why no more is needed (the segment / category / holding already has enough), then the fund's good points
 *             if it is doing well; otherwise the numbers that are good; otherwise plainly that it will be reviewed.
 *   Invest  — its best points, and room in its Large / Mid / Small segment when there is.
 *   Sell    — what supports the exit: a large holding, behind its category or benchmark, a segment above the client's
 *             mix, the category covered by other funds; a fund that has done well is said to have done well.
 *   Partial — the amount, why part is sold, and why the rest stays.
 *   Mixed   — (the logic's own Hold of an average fund) its good points, then what holds it back.
 *
 * Every sentence comes from a fact checked here (fundFacts). Client wording: the report prints it as is; the screen
 * shows it after "Set to … by the advisor."
 */

import { isNum } from "../analytics/stats.js";
import { shortFundName } from "./fund-names.js";

const fmt1 = (x) => Math.abs(x).toFixed(1);
const pct = (x) => `${x.toFixed(1)}%`;
const signed = (x) => `${x < 0 ? "−" : ""}${Math.abs(x).toFixed(1)}%`;
const cap1 = (t) => t.charAt(0).toUpperCase() + t.slice(1);
const join = (list) => (list.length <= 1 ? list.join("") : `${list.slice(0, -1).join(", ")} and ${list.at(-1)}`);
const MIN_PP = 0.1;   // a gap smaller than this is "in line", never "ahead" or "behind"
const SEG = { large: "large caps", mid: "mid caps", small: "small caps" };
const dominant = (cap) => Object.keys(cap).sort((a, b) => cap[b] - cap[a])[0];

/** The same fund always gets the same wording variant; different funds read differently. */
function variant(name, n, salt = "") {
  let h = 0;
  for (const ch of `${salt}|${name}`) h = (h * 31 + ch.charCodeAt(0)) >>> 0;
  return h % n;
}
const pick = (name, salt, list) => list[variant(name, list.length, salt)];
// The return measures: when any of these is behind, the fund is never called "doing well".
const RETURN_IDS = ["cat3", "cat5", "bench3", "tracking"];

/** The fund's good and weak points, each a checked fact: { id, text }. */
export function fundFacts(fund) {
  const g = fund.graded ?? {}, x = g.excess ?? {}, b = g.benchmarkExcess ?? {}, st = fund.stats ?? {}, med = fund.median ?? {};
  const bench = g.benchmarkName ? `its benchmark (${g.benchmarkName})` : "its benchmark";
  const good = [], weak = [];
  const measured = [x.e3, x.e5, b.b3, x.e1].some(isNum);
  if (g.engine === "passive") {
    // An index fund's job is to follow its index: b3 is its tracking difference.
    if (isNum(b.b3) && b.b3 >= -1) good.push({ id: "tracking", text: `it has followed ${bench} closely, within ${fmt1(b.b3)} percentage points a year` });
    else if (isNum(b.b3)) weak.push({ id: "tracking", text: `it has trailed ${bench} by ${fmt1(b.b3)} percentage points a year, more than an index fund should` });
    return { good, weak, measured };
  }
  if (isNum(x.e3) && x.e3 > MIN_PP) good.push({ id: "cat3", text: `it has beaten its category average by ${fmt1(x.e3)} percentage points a year over 3 years` });
  if (isNum(x.e3) && x.e3 < -MIN_PP) weak.push({ id: "cat3", text: `it has trailed its category average by ${fmt1(x.e3)} percentage points a year over 3 years` });
  if (isNum(x.e5) && x.e5 > MIN_PP) good.push({ id: "cat5", text: `it is ${fmt1(x.e5)} percentage points a year ahead of its category over 5 years` });
  if (isNum(x.e5) && x.e5 < -MIN_PP) weak.push({ id: "cat5", text: `it is ${fmt1(x.e5)} percentage points a year behind its category over 5 years` });
  if (isNum(b.b3) && b.b3 > MIN_PP) good.push({ id: "bench3", text: `it has beaten ${bench} by ${fmt1(b.b3)} percentage points a year over 3 years` });
  if (isNum(b.b3) && b.b3 < -MIN_PP) weak.push({ id: "bench3", text: `it has trailed ${bench} by ${fmt1(b.b3)} percentage points a year over 3 years` });
  if (st.quartile3y === 1 && isNum(st.rank3y) && isNum(st.n3y)) good.push({ id: "rank", text: `it ranks ${st.rank3y} of ${st.n3y} funds in its category over 3 years` });
  if (st.quartile3y === 4 && isNum(st.rank3y) && isNum(st.n3y)) weak.push({ id: "rank", text: `it ranks ${st.rank3y} of ${st.n3y} funds in its category over 3 years, in the bottom quarter` });
  if (isNum(st.consistency) && st.consistency >= 65) good.push({ id: "consistency", text: `it has stayed ahead of the category median in ${Math.round(st.consistency)}% of rolling 3-year periods` });
  if (isNum(st.consistency) && st.consistency < 40) weak.push({ id: "consistency", text: `it has stayed ahead of the category median in only ${Math.round(st.consistency)}% of rolling 3-year periods` });
  if (isNum(st.sharpe3y) && isNum(med.sharpe3y) && st.sharpe3y > med.sharpe3y + 0.01) good.push({ id: "sharpe", text: `it has earned more return for the risk taken than its category (Sharpe ${st.sharpe3y.toFixed(2)} against ${med.sharpe3y.toFixed(2)})` });
  if (isNum(st.sharpe3y) && isNum(med.sharpe3y) && st.sharpe3y < med.sharpe3y - 0.01) weak.push({ id: "sharpe", text: `it has earned less return for the risk taken than its category (Sharpe ${st.sharpe3y.toFixed(2)} against ${med.sharpe3y.toFixed(2)})` });
  if (isNum(st.maxDrawdown3y) && isNum(med.maxDrawdown3y) && st.maxDrawdown3y > med.maxDrawdown3y + 0.5) good.push({ id: "fall", text: `it fell less than its category in the worst fall of the last 3 years (${signed(st.maxDrawdown3y)} against ${signed(med.maxDrawdown3y)})` });
  if (isNum(st.maxDrawdown3y) && isNum(med.maxDrawdown3y) && st.maxDrawdown3y < med.maxDrawdown3y - 0.5) weak.push({ id: "fall", text: `it fell more than its category in the worst fall of the last 3 years (${signed(st.maxDrawdown3y)} against ${signed(med.maxDrawdown3y)})` });
  if (isNum(x.e1) && x.e1 > 0.5) good.push({ id: "cat1", text: `it is ${fmt1(x.e1)} percentage points ahead of its category over the last year` });
  if (isNum(x.e1) && x.e1 < -0.5) weak.push({ id: "cat1", text: `it is ${fmt1(x.e1)} percentage points behind its category over the last year` });
  return { good, weak, measured };
}

/** The fund's place in the portfolio after this review: its share, its category, its fund house and its segment. */
function placeFacts(fund, plan) {
  const { kept = [], rows = kept, now = (r) => r.weightPct, split = null, basket = null } = plan;
  const share = now(fund) ?? fund.weightPct;
  const category = fund.scheme?.category ?? null;
  const same = category ? kept.filter((r) => r.scheme?.category === category) : [];
  const catShare = same.reduce((t, r) => t + now(r), 0);
  const others = same.filter((r) => r !== fund).length;
  // Among the 3 largest of all the funds held before this review (a fund being sold is no longer "kept").
  const order = [...rows].sort((a, b) => b.weightPct - a.weightPct);
  const largest = order.slice(0, 3).includes(fund), top = order[0] === fund;
  // The Large / Mid / Small segment this fund adds to: its main segment, and only when the fund holds more of it than the
  // portfolio does — adding to the fund raises that segment, selling it lowers it. Equity funds only (as the mix rule):
  // a hybrid or an index fund is never given a mix reason.
  let seg = null;
  if (fund.cap && split && basket && fund.graded?.engine !== "passive" && fund.scheme?.assetClass === "Equity") {
    const k = dominant(fund.cap);
    if (fund.cap[k] > split[k] + 0.5) seg = { name: SEG[k], share: split[k], target: basket[k], mix: basket.label };
  }
  return { share, category: category?.replace(/ Funds?$/, "") ?? null, catShare, catFunds: same.length, others, largest, top, seg };
}

/** Commodity, overseas and fund-of-funds holdings are kept for their role, not judged against peers. */
function roleOf(fund) {
  const e = fund.graded?.engine;
  if (e === "commodity") return "it gives your portfolio its gold / silver allocation";
  if (e === "overseas") return "it gives your portfolio its international exposure";
  if (e === "fof") return "it gives your portfolio a diversified mix through its underlying funds";
  return null;
}

/**
 * choice: "invest" | "hold" | "sell" | "partial". to: where the money goes (sell / partial). trim: { fromPct, toPct }.
 * totalRupees: portfolio value, for the amount of a partial sale. Returns client wording (one short paragraph).
 */
export function advisorReason({ choice, fund, plan, to = null, trim = null, totalRupees = null }) {
  const name = fund.scheme ? shortFundName(fund.scheme.schemeName, fund.scheme.plan) : shortFundName(fund.holding?.schemeName ?? "This fund");
  const { good, weak, measured } = fundFacts(fund);
  const returnsBehind = weak.some((f) => RETURN_IDS.includes(f.id));
  const holdOpen = () => pick(name, "hold", [`We recommend holding ${name} at its current level.`, `We suggest keeping ${name} as it is, without adding more for now.`, `${name} stays in your portfolio at its current level.`, `We recommend keeping your current holding in ${name}.`]);
  const review = () => pick(name, "review", ["We will review it again at the next review.", "We will look at it again at the next review.", "It stays under review for the next review."]);
  const place = placeFacts(fund, plan);
  const role = roleOf(fund);
  const out = [];

  if (choice === "mixed") {
    const open = holdOpen();
    out.push(open);
    // "not adding" is said once: the opening sentence may already say it.
    const noAdd = /without adding/.test(open) ? "" : " We are not adding to it for now.";
    if (role) out.push(`${cap1(role)}; it is kept for that role rather than for its returns.`);
    else if (good.length && weak.length) out.push(`${pick(name, "mixed", ["Its record is mixed:", "The picture is mixed:", "Its results are mixed:"])} ${good[0].text}, but ${weak[0].text}.${noAdd} ${review()}`);
    else if (good.length) out.push(`On the positive side, ${good[0].text}; nothing else stands out.${noAdd}`);
    else if (weak.length) out.push(`${cap1(weak[0].text)}.${noAdd} ${review()}`);
    else if (measured) out.push(`Its results are close to its category.${noAdd} ${review()}`);
    else out.push(`${noAdd.trim()} ${review()}`.trim());
  } else if (choice === "hold") {
    out.push(holdOpen());
    // Why no more is needed — the first that is true.
    if (place.seg && place.seg.share >= place.seg.target - 3) {
      const where = place.seg.share > place.seg.target ? `above the ${place.seg.target}%` : `close to the ${place.seg.target}%`;
      out.push(`${cap1(place.seg.name)} are already ${pct(place.seg.share)} of your equity, ${where} for your ${place.seg.mix} mix, so there is no need to add more here.`);
    } else if (place.category && place.catFunds > 1) {
      out.push(pick(name, "cat", [`You already hold ${place.catFunds} ${place.category} funds (${pct(place.catShare)} of the portfolio together), which covers this category.`,
        `This category is already covered: you hold ${place.catFunds} ${place.category} funds, ${pct(place.catShare)} of the portfolio together.`]));
    } else if (place.share >= 10) {
      out.push(pick(name, "size", [`At ${pct(place.share)} of your portfolio, your holding in this fund is already sizeable.`, `Your holding is already a sizeable ${pct(place.share)} of the portfolio.`]));
    } else {
      out.push(pick(name, "size", [`Your current holding of ${pct(place.share)} of the portfolio is enough for now.`, `Your current ${pct(place.share)} of the portfolio in this fund is enough for now.`]));
    }
    // Performance: good points only — "doing well" only with two good points and no return measure behind.
    if (role) out.push(`${cap1(role)}.`);
    else if (good.length >= 2 && !returnsBehind) out.push(`${pick(name, "well", ["The fund itself is doing well:", "Its own record is good:", "The fund has performed well:"])} ${join(good.slice(0, 2).map((f) => f.text))}.`);
    else if (good.length) out.push(`${pick(name, "pos", ["On the positive side,", "In its favour,", "A good point:"])} ${good[0].text}.`);
    else if (weak.length) out.push(`Its record has been behind (${weak[0].text}), so we are not adding to it. ${review()}`);
    else out.push(review());
  } else if (choice === "invest") {
    out.push(pick(name, "invest", [`We recommend adding to ${name}.`, `${name} is suitable for fresh investment.`, `We recommend ${name} for new money.`, `New investment can go into ${name}.`]));
    if (role) out.push(`${cap1(role)}.`);
    if (good.length) out.push(`${cap1(join(good.slice(0, 3).map((f) => f.text)))}.`);
    else if (!role) out.push(`We recommend it as part of your plan and will keep its record against its ${fund.graded?.engine === "passive" ? "index" : "category"} under review.`);
    // Room in its segment — only for the segment this fund adds to (placeFacts), so the claim is always true.
    if (place.seg && place.seg.share < place.seg.target - 3) {
      out.push(`${cap1(place.seg.name)} are ${pct(place.seg.share)} of your equity, below the ${place.seg.target}% for your ${place.seg.mix} mix, so new money here also improves your balance.`);
    }
  } else if (choice === "sell" || choice === "partial") {
    const partial = choice === "partial" && trim;
    if (partial) {
      const amount = isNum(totalRupees) ? ` about ₹${Math.round((totalRupees * (trim.fromPct - trim.toPct)) / 100).toLocaleString("en-IN")}` : "";
      out.push(`We recommend selling part of ${name}:${amount}, bringing it from ${pct(trim.fromPct)} to ${pct(trim.toPct)} of your portfolio${to ? `, and moving that money to ${to}` : ""}.`);
    } else {
      out.push(pick(name, "sell", [`We recommend exiting ${name}${to ? ` and moving the money to ${to}` : ""}.`, `We recommend selling ${name}${to ? ` and reinvesting the proceeds in ${to}` : ""}.`, `${name} is to be sold${to ? `, with the money moved to ${to}` : ""}.`]));
    }
    // What supports the sale — every reason that is true, most important first.
    const why = [];
    if (place.largest && fund.weightPct >= 10) why.push(`at ${pct(fund.weightPct)} it is ${place.top ? "your largest holding" : "one of your largest holdings"}`);
    if (place.seg && place.seg.share > place.seg.target + 3) why.push(`${place.seg.name} are ${pct(place.seg.share)} of your equity, above the ${place.seg.target}% for your ${place.seg.mix} mix`);
    if (place.others > 0) why.push(`you hold ${place.others} other ${place.category} fund${place.others > 1 ? "s" : ""}, so this category stays covered`);
    if (weak.length) why.push(`${weak.slice(0, 2).map((f) => f.text).join("; ")}`);
    if (why.length) out.push(`${cap1(why.slice(0, 3).join("; "))}.`);
    else out.push(partial ? pick(name, "bal", ["Reducing it keeps your portfolio better balanced.", "A smaller holding keeps your portfolio better balanced."])
      : pick(name, "simp", ["Exiting it simplifies your portfolio and concentrates your money in your core funds.", "This simplifies your portfolio and keeps your money in your core funds."]));
    if (!weak.length && good.length) {
      out.push(partial ? `The rest stays invested, as the fund itself has done well: ${good[0].text}.` : `The fund itself has done well — ${good[0].text} — so this is a portfolio decision, not a view on the fund.`);
    } else if (partial) out.push("The rest stays invested.");
  }
  return out.join(" ");
}
