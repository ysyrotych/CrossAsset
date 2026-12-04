// Reference dates for event studies. Only well-documented dates — the planner may use these
// instead of guessing. (Dates are the day of the event / announcement.)

export const EVENT_SETS: { name: string; events: [string, string][] }[] = [
  { name: "Fed first rate cut of an easing cycle", events: [["1995-07-06", "Jul 1995"], ["1998-09-29", "Sep 1998"], ["2001-01-03", "Jan 2001"], ["2007-09-18", "Sep 2007"], ["2019-07-31", "Jul 2019"], ["2024-09-18", "Sep 2024"]] },
  { name: "Fed first rate hike of a tightening cycle", events: [["1994-02-04", "Feb 1994"], ["1999-06-30", "Jun 1999"], ["2004-06-30", "Jun 2004"], ["2015-12-16", "Dec 2015"], ["2022-03-16", "Mar 2022"]] },
  { name: "S&P 500 cycle peaks before bear markets", events: [["2000-03-24", "Mar 2000"], ["2007-10-09", "Oct 2007"], ["2020-02-19", "Feb 2020"], ["2022-01-03", "Jan 2022"]] },
  { name: "S&P 500 bear-market lows", events: [["2002-10-09", "Oct 2002"], ["2009-03-09", "Mar 2009"], ["2020-03-23", "Mar 2020"], ["2022-10-12", "Oct 2022"]] },
  { name: "Market shocks", events: [["1987-10-19", "Black Monday"], ["1998-08-17", "Russia/LTCM"], ["2001-09-17", "9/11 reopen"], ["2008-09-15", "Lehman"], ["2011-08-05", "US downgrade"], ["2013-05-22", "Taper tantrum"], ["2015-08-11", "China deval"], ["2016-06-23", "Brexit vote"], ["2018-02-05", "Volmageddon"], ["2020-02-24", "COVID selloff"], ["2023-03-10", "SVB failure"], ["2025-04-02", "Liberation Day tariffs"]] },
  { name: "US presidential elections", events: [["2000-11-07", "2000"], ["2004-11-02", "2004"], ["2008-11-04", "2008"], ["2012-11-06", "2012"], ["2016-11-08", "2016"], ["2020-11-03", "2020"], ["2024-11-05", "2024"]] },
  { name: "Tech/AI milestones", events: [["2000-03-10", "Nasdaq peak 2000"], ["2022-11-30", "ChatGPT launch"], ["2023-05-24", "Nvidia AI guide"]] },
];

export function eventCatalogText(): string {
  return EVENT_SETS.map((s) => `${s.name}: ${s.events.map(([d, l]) => `${d} (${l})`).join(", ")}`).join("\n");
}
