// Launch plans: hand-written Notes campaigns for a specific article, each Note paired with a Substack Studio figure.
// Every number comes from the article or from the Studio's live figures (daily total returns, Jan 2, 2020 to Dec 4, 2026).

export interface LaunchNote {
  id: string; day: string; slot: string; format: string; goal: "reach" | "convert" | "community" | "authority";
  topic: string; text: string; why: string; studioFig: string; link: "article" | "tool" | ""; source: string;
}
export interface LaunchPlan { id: string; title: string; url: string; tool: string; published: string; notes: LaunchNote[] }

const ARTICLE = "Article: A VERY Beginner's Guide to Quantitative Portfolio Analysis, Part I";
const LIVE = "Substack Studio live figure (Yahoo adjusted closes, Jan 2 2020 to Dec 4 2026)";

export const LAUNCHES: LaunchPlan[] = [{
  id: "quant-guide-1",
  title: "A VERY Beginner's Guide to Quantitative Portfolio Analysis, Part I",
  url: "https://yuliansyrotych.substack.com/p/a-very-beginners-guide-to-quantitative",
  tool: "https://crossasset-portfolio-analytics.vercel.app/",
  published: "2026-12-06",
  notes: [
    // ── Launch day ────────────────────────────────────────────────────────────
    {
      id: "qg1-01", day: "2026-12-06", slot: "Today · post now (article went live 4:38 pm ET)", format: "article_hook", goal: "convert", topic: "Launch: same money, different risk",
      studioFig: "f11", link: "article", source: `${ARTICLE}; Exhibit 11 (${LIVE})`,
      why: "Launch note. Long band (1,200+ chars, 22% breakout). Opens on a concrete experiment, pays off with the most surprising number in the article, link card at the end.",
      text: `Two portfolios, $100,000 each, five holdings at 20% apiece.

The first holds five AI-linked names (Nvidia, AMD, Broadcom, Microsoft, Meta). The second spreads the money across US stocks, international stocks, small caps, Treasuries, gold.

Put them on an allocation pie chart and you can't tell them apart. So I ran the covariance matrix on both, using every trading day since January 2020.

The tech portfolio's volatility came out at 36.9%. The cross-asset one, 13.9%. Average correlation between the tech names was 0.54, which is a lot when every one of them is supposed to be a separate bet.

What surprised me more was where the risk sits. Each holding is exactly 20% of the money, yet in the cross-asset portfolio small caps account for 33% of the variance and Treasuries for 2%. Most brokerage apps show you the first number and leave out the second.

I wrote a beginner's guide to the maths behind all of this: what correlation actually measures, the one formula that gives you portfolio volatility for two stocks or two thousand, why adding more stocks stops helping much sooner than people think, and how to find the position that's really driving your portfolio.

I explain every symbol. If you can read a bar chart you can follow it.

Part II (Sharpe ratios, beta, and what happens to all of this in a crash) comes next.`,
    },
    {
      id: "qg1-02", day: "2026-12-06", slot: "Today · ~7 pm ET", format: "history", goal: "reach", topic: "1908: long cars, short carriages",
      studioFig: "f3", link: "", source: `${ARTICLE} (1908 long/short example)`,
      why: "Cartoon + story in the 100–279 band. Stands alone, built for restacks; the comic is the most shareable asset in the article.",
      text: `1908. You're sure cars will replace horses, so you buy the automobile maker and short the carriage company.

Adoption disappoints. The car stock falls and the carriage stock recovers.

Two industries, opposite directions, and somehow you lose on both.`,
    },
    {
      id: "qg1-03", day: "2026-12-06", slot: "Today · ~9 pm ET", format: "question", goal: "community", topic: "Where is your risk?",
      studioFig: "f10", link: "", source: "Article Step 3 (60%/15% volatility, 50/50 split)",
      why: "Reply magnet (replies weigh more than likes). Real question, then a number that makes people want to check their own portfolio.",
      text: `Honest question for anyone who invests: do you know how much of your portfolio's risk comes from your biggest position?

Put half your money in a stock with 60% volatility and half in one with 15%. On paper that's 50/50. Measured by variance, the first one is 94% of your risk.`,
    },

    // ── Week 1 ────────────────────────────────────────────────────────────────
    {
      id: "qg1-04", day: "2026-12-07", slot: "Mon · 7:30 am ET", format: "data_point", goal: "reach", topic: "20 stocks: 6.7% to 30%",
      studioFig: "f6", link: "", source: "Article Step 2 (20 holdings, 30% vol each)",
      why: "Short puzzle note. The answer range is the hook; early-morning slots have a small edge for accounts under 10k followers.",
      text: `20 stocks, 30% volatility each, equal weights. How volatile is the portfolio?

Anywhere from about 6.7% to 30%, and the stock count barely matters. The average correlation between them decides almost all of it.`,
    },
    {
      id: "qg1-05", day: "2026-12-07", slot: "Mon · 6 pm ET", format: "explainer", goal: "authority", topic: "The σ√ρ floor",
      studioFig: "f7", link: "", source: "Article Step 2 (limit σ√ρ, 30% vol, ρ = 0.5)",
      why: "Shows the maths without jargon overload. One formula, one worked number, one implication.",
      text: `Favourite result from the maths of diversification.

Keep adding stocks forever and portfolio volatility doesn't fall to zero. It levels off at σ√ρ, the volatility of a single stock times the square root of the average correlation.

With 30% volatility and an average correlation of 0.5, that floor is 21.2%. An infinite number of stocks, and you still carry more than 70% of the risk of owning one.`,
    },
    {
      id: "qg1-06", day: "2026-12-08", slot: "Tue · 7 am ET", format: "contrarian", goal: "reach", topic: "Tech made 9.9x. Still not diversified.",
      studioFig: "f17", link: "", source: `Exhibit 17 (${LIVE})`,
      why: "Takes the obvious objection head-on with real numbers. Contrarian framing drives replies from both sides.",
      text: `$100,000 split equally across Nvidia, AMD, Broadcom, Microsoft and Meta in January 2020 would be worth $985,878 today.

The same money in five different asset classes: $192,644.

So why did I spend 3,000 words calling the tech one less diversified? Because the 9.9x came with a −53.3% drawdown along the way, and all five names were riding the same AI trade. The return was real. So was the single point of failure.`,
    },
    {
      id: "qg1-07", day: "2026-12-08", slot: "Tue · 8 pm ET", format: "chart", goal: "convert", topic: "Identical pie charts",
      studioFig: "f1", link: "article", source: `${ARTICLE}; Exhibit 1`,
      why: "Second article push, two days after launch, with a different angle and figure so it doesn't read as a repost.",
      text: `These two portfolios have identical pie charts. Five holdings, 20% each.

One is five companies tied to AI spending. The other is five different asset classes. A single bad quarter for AI capex could hit all five names in the first one at once.

I wrote up how to see the difference using three pieces of maths, from scratch.`,
    },
    {
      id: "qg1-08", day: "2026-12-09", slot: "Wed · 7:30 am ET", format: "data_point", goal: "reach", topic: "Negative correlation, 4x the risk",
      studioFig: "f4", link: "", source: "Article ($10,000 long/short, 30% vol, ρ ±0.9)",
      why: "Counter-intuitive fact in the short band. 'Negative correlation is the good kind' is a belief most readers hold.",
      text: `Negative correlation is supposed to be the good kind. Then you short one of the two stocks.

$10,000 long, $10,000 short, both with 30% volatility. At +0.9 correlation the trade's dollar volatility is about $1,342. At −0.9 it's $5,848.

Same stocks. Four times the risk.`,
    },
    {
      id: "qg1-09", day: "2026-12-09", slot: "Wed · 7 pm ET", format: "community", goal: "community", topic: "What do you own 'for diversification'?",
      studioFig: "", link: "", source: "None (opinion)",
      why: "Pure conversation starter, no image. Answers become material for Part II and Notes later in the week.",
      text: `What's the one thing in your portfolio you mainly own "for diversification"?

Gold, bonds, international stocks, bitcoin, a dull utility you never look at. I'm curious what people actually hold and whether it has ever done its job when you needed it.`,
    },
    {
      id: "qg1-10", day: "2026-12-10", slot: "Thu · 7 am ET", format: "chart", goal: "authority", topic: "Nvidia's beta: 1.85",
      studioFig: "f8", link: "", source: `Exhibit 8 (${LIVE})`,
      why: "Single-stat chart note on the most-searched stock. The R² line adds the analyst nuance that earns follows.",
      text: `Nvidia's beta to the S&P 500 since 2020: 1.85.

For every 1% the market moved on a given day, Nvidia tended to move about 1.85% the same way. The R² is 0.49 though, so the market explains roughly half of Nvidia's daily moves. The other half is just Nvidia.`,
    },
    {
      id: "qg1-11", day: "2026-12-10", slot: "Thu · 8 pm ET", format: "micro", goal: "reach", topic: "4x volatility, 16x variance",
      studioFig: "f10", link: "", source: "Article Step 3",
      why: "Ultra-short (under 100 chars, the best breakout band) with a chart doing the work.",
      text: `50/50 by money. 94/6 by risk.

Four times the volatility is sixteen times the variance.`,
    },
    {
      id: "qg1-12", day: "2026-12-11", slot: "Fri · 7:30 am ET", format: "chart", goal: "authority", topic: "Stocks and bonds: 0.09",
      studioFig: "f16", link: "", source: `Exhibit 16 (${LIVE})`,
      why: "Macro-relevant chart with three labelled regimes; the 2022 reference is something every investor remembers.",
      text: `For most of the last two decades, bonds cushioned stock losses. The 12-month rolling correlation between SPY and IEF sat below zero.

Then the 2022 inflation shock flipped it positive and both fell together. Today it's at 0.09.

If your portfolio model uses one correlation estimated over twenty years, it's assuming that regime change never happens.`,
    },
    {
      id: "qg1-13", day: "2026-12-11", slot: "Fri · 7 pm ET", format: "article_hook", goal: "convert", topic: "Free tool: delete your 'diversifier'",
      studioFig: "f5", link: "tool", source: "CrossAsset portfolio analytics (free tool); Exhibit 5",
      why: "Converts interest into a product touch. Gives the reader a specific experiment to run, which is what makes people click.",
      text: `I built a free tool that runs the maths from my last article on your own portfolio.

Enter your holdings and weights and it shows the correlation matrix, the portfolio's volatility and how much each position contributes to risk.

One experiment worth trying: remove the asset you bought "for diversification" and see how much changes. Sometimes it's almost nothing.`,
    },
    {
      id: "qg1-14", day: "2026-12-12", slot: "Sat · 7 am ET", format: "chart", goal: "reach", topic: "Bonds vs gold as a hedge",
      studioFig: "f18", link: "", source: `Exhibit 18 (${LIVE})`,
      why: "Practical 'what would I actually do' chart with two clean minimums. Saves and restacks.",
      text: `Start with the five-stock tech portfolio (36.9% volatility) and move money into one other asset.

Into Treasuries, volatility bottoms at 7.2% with 95% in bonds. Into gold, it bottoms at 17.8% with 84% in gold.

Neither is a recommendation. It shows that what a new asset does depends on how it moves with what you already own.`,
    },
    {
      id: "qg1-15", day: "2026-12-13", slot: "Sun · 9 am ET", format: "learning", goal: "authority", topic: "w′Σw",
      studioFig: "", link: "", source: "Article Step 2",
      why: "Personal, short, nerdy. Builds the 'student who loves the maths' identity and sets up Part II.",
      text: `The formula I like most from writing this series is also the shortest.

σ² = w′Σw

Two assets or two thousand, it's the same calculation. Every weight, volatility and correlation in your portfolio, in one line. Part II is about what it can't tell you.`,
    },
  ],
}];
