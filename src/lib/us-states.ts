// US state metadata used for "near me" location UX on the Discover page.
// Adjacency drives "next state to expand into" suggestions, and the legal set
// helps prioritise states where cannabis retail leads are worth chasing.

export const STATE_NAMES: Record<string, string> = {
  AL: "Alabama",
  AK: "Alaska",
  AZ: "Arizona",
  AR: "Arkansas",
  CA: "California",
  CO: "Colorado",
  CT: "Connecticut",
  DE: "Delaware",
  DC: "Washington DC",
  FL: "Florida",
  GA: "Georgia",
  HI: "Hawaii",
  ID: "Idaho",
  IL: "Illinois",
  IN: "Indiana",
  IA: "Iowa",
  KS: "Kansas",
  KY: "Kentucky",
  LA: "Louisiana",
  ME: "Maine",
  MD: "Maryland",
  MA: "Massachusetts",
  MI: "Michigan",
  MN: "Minnesota",
  MS: "Mississippi",
  MO: "Missouri",
  MT: "Montana",
  NE: "Nebraska",
  NV: "Nevada",
  NH: "New Hampshire",
  NJ: "New Jersey",
  NM: "New Mexico",
  NY: "New York",
  NC: "North Carolina",
  ND: "North Dakota",
  OH: "Ohio",
  OK: "Oklahoma",
  OR: "Oregon",
  PA: "Pennsylvania",
  RI: "Rhode Island",
  SC: "South Carolina",
  SD: "South Dakota",
  TN: "Tennessee",
  TX: "Texas",
  UT: "Utah",
  VT: "Vermont",
  VA: "Virginia",
  WA: "Washington",
  WV: "West Virginia",
  WI: "Wisconsin",
  WY: "Wyoming",
};

// Land-border adjacency between US states (2-letter codes).
export const STATE_NEIGHBORS: Record<string, string[]> = {
  AL: ["FL", "GA", "TN", "MS"],
  AK: [],
  AZ: ["CA", "NV", "UT", "CO", "NM"],
  AR: ["MO", "TN", "MS", "LA", "TX", "OK"],
  CA: ["OR", "NV", "AZ"],
  CO: ["WY", "NE", "KS", "OK", "NM", "AZ", "UT"],
  CT: ["NY", "MA", "RI"],
  DE: ["MD", "PA", "NJ"],
  DC: ["MD", "VA"],
  FL: ["GA", "AL"],
  GA: ["FL", "AL", "TN", "NC", "SC"],
  HI: [],
  ID: ["WA", "OR", "NV", "UT", "WY", "MT"],
  IL: ["WI", "IA", "MO", "KY", "IN"],
  IN: ["IL", "KY", "OH", "MI"],
  IA: ["MN", "WI", "IL", "MO", "NE", "SD"],
  KS: ["NE", "MO", "OK", "CO"],
  KY: ["IN", "OH", "WV", "VA", "TN", "MO", "IL"],
  LA: ["TX", "AR", "MS"],
  ME: ["NH"],
  MD: ["VA", "WV", "PA", "DE", "DC"],
  MA: ["RI", "CT", "NY", "NH", "VT"],
  MI: ["OH", "IN", "WI"],
  MN: ["WI", "IA", "SD", "ND"],
  MS: ["LA", "AR", "TN", "AL"],
  MO: ["IA", "IL", "KY", "TN", "AR", "OK", "KS", "NE"],
  MT: ["ID", "WY", "SD", "ND"],
  NE: ["SD", "IA", "MO", "KS", "CO", "WY"],
  NV: ["CA", "OR", "ID", "UT", "AZ"],
  NH: ["ME", "MA", "VT"],
  NJ: ["NY", "PA", "DE"],
  NM: ["AZ", "UT", "CO", "OK", "TX"],
  NY: ["NJ", "PA", "CT", "MA", "VT"],
  NC: ["VA", "TN", "GA", "SC"],
  ND: ["MN", "SD", "MT"],
  OH: ["MI", "IN", "KY", "WV", "PA"],
  OK: ["KS", "MO", "AR", "TX", "NM", "CO"],
  OR: ["WA", "ID", "NV", "CA"],
  PA: ["NY", "NJ", "DE", "MD", "WV", "OH"],
  RI: ["CT", "MA"],
  SC: ["NC", "GA"],
  SD: ["ND", "MN", "IA", "NE", "WY", "MT"],
  TN: ["KY", "VA", "NC", "GA", "AL", "MS", "AR", "MO"],
  TX: ["NM", "OK", "AR", "LA"],
  UT: ["ID", "WY", "CO", "NM", "AZ", "NV"],
  VT: ["NY", "NH", "MA"],
  VA: ["MD", "DC", "NC", "TN", "KY", "WV"],
  WA: ["ID", "OR"],
  WV: ["OH", "PA", "MD", "VA", "KY"],
  WI: ["MN", "IA", "IL", "MI"],
  WY: ["MT", "ID", "UT", "CO", "NE", "SD"],
};

// States with adult-use OR medical cannabis retail markets worth prospecting.
export const CANNABIS_FRIENDLY = new Set([
  "AK",
  "AZ",
  "AR",
  "CA",
  "CO",
  "CT",
  "DE",
  "DC",
  "FL",
  "HI",
  "IL",
  "LA",
  "ME",
  "MD",
  "MA",
  "MI",
  "MN",
  "MS",
  "MO",
  "MT",
  "NV",
  "NH",
  "NJ",
  "NM",
  "NY",
  "ND",
  "OH",
  "OK",
  "OR",
  "PA",
  "RI",
  "SD",
  "UT",
  "VT",
  "VA",
  "WA",
  "WV",
]);

export function stateName(code: string | null | undefined): string {
  if (!code) return "";
  return STATE_NAMES[code.toUpperCase()] ?? code;
}

// Suggest states to expand into, prioritising cannabis-friendly markets first,
// then any remaining neighbours. Skips any code in `exclude` (states you've
// already prospected). Falls back to neighbours-of-neighbours, then any
// remaining cannabis-friendly state, so users always see fresh options.
export function suggestNextStates(
  code: string | null | undefined,
  limit = 4,
  exclude: Set<string> = new Set(),
): string[] {
  const excl = new Set(Array.from(exclude).map((s) => s.toUpperCase()));
  const from = code ? code.toUpperCase() : null;
  if (from) excl.add(from);

  const out: string[] = [];
  const push = (s: string) => {
    const up = s.toUpperCase();
    if (!STATE_NAMES[up]) return;
    if (excl.has(up)) return;
    if (out.includes(up)) return;
    out.push(up);
  };

  const rank = (arr: string[]) => {
    const friendly = arr.filter((s) => CANNABIS_FRIENDLY.has(s));
    const rest = arr.filter((s) => !CANNABIS_FRIENDLY.has(s));
    return [...friendly, ...rest];
  };

  // 1. Direct neighbours of the current state.
  const neighbors = from ? (STATE_NEIGHBORS[from] ?? []) : [];
  rank(neighbors).forEach(push);

  // 2. Neighbours-of-neighbours (2 hops away).
  if (out.length < limit) {
    const twoHop = new Set<string>();
    for (const n of neighbors) {
      for (const nn of STATE_NEIGHBORS[n] ?? []) twoHop.add(nn);
    }
    rank(Array.from(twoHop)).forEach(push);
  }

  // 3. Any remaining cannabis-friendly state — prospect fresh markets.
  if (out.length < limit) {
    rank(Array.from(CANNABIS_FRIENDLY)).forEach(push);
  }

  return out.slice(0, limit);
}
