// One-time export from the hosted Highgrow app (highgrow-connect on Lovable
// Cloud / Supabase) into a file the desktop app can import
// (Settings → Your data → Import a file).
//
// How to use:
// 1. Open the hosted app in your browser and sign in.
// 2. Open the browser's developer console on that page.
// 3. Paste this whole file, then run:
//      await highgrowExport({ url: "https://<project>.supabase.co", key: "<anon key>" })
//    The URL and anon (publishable) key are the VITE_SUPABASE_URL and
//    VITE_SUPABASE_PUBLISHABLE_KEY values of the hosted project.
//    Pass workspace: "Name" if you belong to more than one workspace.
// 4. Your browser downloads highgrow-export-<date>.json.
//
// It only reads data your signed-in account can already see.

/* eslint-disable no-undef */
async function highgrowExport({ url, key, workspace } = {}) {
  if (!url || !key) throw new Error("Pass { url, key } for the hosted project.");
  const tokenKey = Object.keys(localStorage).find((k) => /^sb-.*-auth-token$/.test(k));
  const session = tokenKey ? JSON.parse(localStorage.getItem(tokenKey) || "null") : null;
  const token = session?.access_token ?? session?.currentSession?.access_token;
  if (!token) throw new Error("Sign in to the hosted app on this page first.");
  const headers = { apikey: key, Authorization: `Bearer ${token}` };

  const get = async (path, from, to) => {
    const res = await fetch(`${url}/rest/v1/${path}`, {
      headers: { ...headers, Range: `${from}-${to}`, "Range-Unit": "items" },
    });
    if (!res.ok && res.status !== 206)
      throw new Error(`${path}: ${res.status} ${await res.text()}`);
    return res.json();
  };

  const orgs = await get("organizations?select=id,name", 0, 999);
  const org = workspace
    ? orgs.find((o) => o.name === workspace)
    : orgs.length === 1
      ? orgs[0]
      : null;
  if (!org)
    throw new Error(
      `Choose a workspace with { workspace: "Name" }: ${orgs.map((o) => o.name).join(", ")}`,
    );

  const TABLES = {
    pipeline_stages: "id",
    sending_identities: "id",
    send_guard: "org_id",
    email_templates: "id",
    leads: "id",
    contacts: "id",
    notes: "id",
    tasks: "id",
    activity_logs: "id",
    email_events: "id",
    email_suppressions: "id",
    social_collaborators: "id",
    creator_interactions: "id",
    discovered_creators: "id",
  };
  const tables = {};
  for (const [t, orderBy] of Object.entries(TABLES)) {
    const rows = [];
    for (let from = 0; ; from += 1000) {
      const page = await get(
        `${t}?select=*&org_id=eq.${org.id}&order=${orderBy}.asc`,
        from,
        from + 999,
      );
      rows.push(...page);
      if (page.length < 1000) break;
    }
    tables[t] = rows;
    console.log(`${t}: ${rows.length}`);
  }

  const bundle = {
    format: "highgrow-export",
    version: 1,
    exported_at: new Date().toISOString(),
    organization: { id: org.id, name: org.name },
    tables,
  };
  const blob = new Blob([JSON.stringify(bundle)], { type: "application/json" });
  const a = document.createElement("a");
  a.href = URL.createObjectURL(blob);
  a.download = `highgrow-export-${new Date().toISOString().slice(0, 10)}.json`;
  a.click();
  return Object.fromEntries(Object.entries(tables).map(([t, r]) => [t, r.length]));
}
