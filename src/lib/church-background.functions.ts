import { createServerFn } from "@tanstack/react-start";
import { requireSupabaseAuth } from "@/integrations/supabase/auth-middleware";
import { z } from "zod";

const MAX_BYTES = 5 * 1024 * 1024;

/** Real image type from the first bytes; the browser's claimed type and filename are ignored. SVG is not accepted. */
function sniff(b: Uint8Array): { ext: string; type: string } | null {
  if (b.length > 8 && b[0] === 0x89 && b[1] === 0x50 && b[2] === 0x4e && b[3] === 0x47) return { ext: "png", type: "image/png" };
  if (b.length > 3 && b[0] === 0xff && b[1] === 0xd8 && b[2] === 0xff) return { ext: "jpg", type: "image/jpeg" };
  const ascii = (s: number, e: number) => String.fromCharCode(...b.slice(s, e));
  if (b.length > 12 && ascii(0, 4) === "RIFF" && ascii(8, 12) === "WEBP") return { ext: "webp", type: "image/webp" };
  return null;
}

/** Stores a projector background for the caller's own church. Pastor or projection operator only. */
export const uploadProjectorBackground = createServerFn({ method: "POST" })
  .middleware([requireSupabaseAuth])
  .inputValidator((input: unknown) => z.object({ base64: z.string().min(8).max(7_100_000) }).parse(input))
  .handler(async ({ data, context }) => {
    const { supabase } = context;
    const [{ data: businessId }, { data: roles }] = await Promise.all([
      supabase.rpc("current_business_id" as any),
      supabase.rpc("my_church_roles" as any),
    ]);
    const r = (roles as string[] | null) ?? [];
    if (!businessId || !(r.includes("pastor") || r.includes("projection_operator"))) throw new Error("NOT_ALLOWED");

    const bytes = Uint8Array.from(atob(data.base64), (c) => c.charCodeAt(0));
    if (bytes.length > MAX_BYTES) throw new Error("TOO_LARGE");
    const kind = sniff(bytes);
    if (!kind) throw new Error("BAD_TYPE");

    const path = `${businessId}/bg-${Date.now()}.${kind.ext}`;
    const { supabaseAdmin } = await import("@/integrations/supabase/client.server");
    const bucket = supabaseAdmin.storage.from("church-backgrounds");
    const up = await bucket.upload(path, bytes, { contentType: kind.type });
    if (up.error) throw new Error(up.error.message);

    // Keep storage tidy: only the saved background and this new one remain.
    const { data: saved } = await (supabase as any).from("church_presentation_settings").select("bg_kind, bg_value").maybeSingle();
    const keep = new Set([path, saved?.bg_kind === "custom" ? saved.bg_value : ""]);
    const { data: files } = await bucket.list(String(businessId), { limit: 100 });
    const stale = (files ?? []).map((f) => `${businessId}/${f.name}`).filter((p) => !keep.has(p));
    if (stale.length) await bucket.remove(stale);
    return { path };
  });
