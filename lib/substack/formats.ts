// Note formats shared by the generator prompt (server) and the format picker (client).

export const FORMATS: { id: string; label: string; hint: string }[] = [
  { id: "headline", label: "Headline, reframed", hint: "Take a real headline from the pool and add the one number or base rate the coverage missed. Cite the outlet." },
  { id: "league", label: "League table", hint: "Rank a set (YTD leaders/laggards, sectors, countries) with a chart; the point is the surprise in the ranking." },
  { id: "history", label: "This day in markets", hint: "A market anniversary, what happened, and the one parallel or contrast with today." },
  { id: "data_point", label: "Data point", hint: "One surprising number from today’s market facts, the comparison that makes it surprising, one line on what it might mean." },
  { id: "chart", label: "Chart of the day", hint: "A short setup line for a chart (the chart itself is built in AI Chart Studio). Hook + 2–3 lines of reading the chart." },
  { id: "guess_stock", label: "Guess the Stock", hint: "Their running series. 2–3 clues from the mystery-stock dossier (price multiple, worst drawdown and when, best/worst year), then ‘Answer tomorrow.’ Never name the company." },
  { id: "research_diary", label: "Research diary", hint: "‘I started looking at X and ended up somewhere else’: the writer’s signature curiosity arc, compressed to a Note." },
  { id: "contrarian", label: "Contrarian, with evidence", hint: "Push back on a popular market narrative with one hard number. Measured, not edgy." },
  { id: "explainer", label: "Explain one concept", hint: "Teach ONE thing (Sharpe, VaR, beta, depreciation…) with a concrete market example. Not a guide." },
  { id: "article_hook", label: "Article excerpt", hint: "A standalone insight lifted from one of their articles, valuable without clicking. Link only if it clearly extends." },
  { id: "question", label: "Real question", hint: "A specific question they genuinely want answered by people who know markets. Never ‘Thoughts?’." },
  { id: "learning", label: "Learning in public", hint: "Student/early-career POV: what a class, internship, model or mistake taught them. Specific, humble, no humblebrag." },
  { id: "community", label: "Community / generosity", hint: "Point at good finance writing or invite readers to share theirs. Pure value, no pitch." },
  { id: "micro", label: "Micro (<100 chars)", hint: "One sharp line. Highest breakout rate on Substack (24%). A number or an observation, nothing else." },
  { id: "long", label: "Long note (1,200+)", hint: "A mini-essay with one complete argument, numbers and a caveat. Second-best breakout band (22%)." },
];
