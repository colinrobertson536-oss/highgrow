// Browser database client. Queries are sent to this app's own local server
// (/api/local-db), which runs them on the embedded database.
// Import it like this: import { supabase } from "@/integrations/supabase/client";
import {
  createLocalClient,
  type QueryResult,
  type QuerySpec,
} from "@/integrations/local-db/client";
import { LOCAL_API_HEADER } from "@/integrations/local-db/local-user";

async function executeRemote(spec: QuerySpec): Promise<QueryResult> {
  const res = await fetch("/api/local-db", {
    method: "POST",
    headers: { "content-type": "application/json", [LOCAL_API_HEADER]: "1" },
    body: JSON.stringify(spec),
  });
  return (await res.json()) as QueryResult;
}

export const supabase = createLocalClient(executeRemote, {
  async upload(bucket, path, file) {
    const form = new FormData();
    form.set("bucket", bucket);
    form.set("path", path);
    form.set("file", file instanceof Blob ? file : new Blob([file as BlobPart]));
    const res = await fetch("/api/local-storage", {
      method: "POST",
      headers: { [LOCAL_API_HEADER]: "1" },
      body: form,
    });
    if (!res.ok) throw new Error((await res.text()) || "Upload failed");
  },
  async remove(bucket, paths) {
    const res = await fetch("/api/local-storage", {
      method: "DELETE",
      headers: { "content-type": "application/json", [LOCAL_API_HEADER]: "1" },
      body: JSON.stringify({ bucket, paths }),
    });
    if (!res.ok) throw new Error((await res.text()) || "Delete failed");
  },
});
