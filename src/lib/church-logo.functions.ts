import { createServerFn } from "@tanstack/react-start";
import { requireSupabaseAuth } from "@/integrations/supabase/auth-middleware";
import { z } from "zod";

const MAX_BYTES = 2 * 1024 * 1024;

/** Detect the real image type from the file's first bytes; the browser's claimed type is ignored. */
function sniff(b: Uint8Array): { ext: string; type: string } | null {
  if (b.length > 8 && b[0] === 0x89 && b[1] === 0x50 && b[2] === 0x4e && b[3] === 0x47) return { ext: "png", type: "image/png" };
  if (b.length > 3 && b[0] === 0xff && b[1] === 0xd8 && b[2] === 0xff) return { ext: "jpg", type: "image/jpeg" };
  const ascii = (s: number, e: number) => String.fromCharCode(...b.slice(s, e));
  if (b.length > 12 && ascii(0, 4) === "RIFF" && ascii(8, 12) === "WEBP") return { ext: "webp", type: "image/webp" };
  const head = new TextDecoder("utf-8", { fatal: false }).decode(b.slice(0, 1024)).replace(/^\uFEFF/, "").trimStart();
  if (/^(<\?xml[^>]*>\s*)?(<!--[\s\S]*?-->\s*)*<svg[\s>]/i.test(head)) return { ext: "svg", type: "image/svg+xml" };
  return null;
}

/** SVG can carry scripts; refuse anything active or that loads outside content. */
function svgIsSafe(b: Uint8Array) {
  const s = new TextDecoder().decode(b);
  return !/<script|<foreignObject|<iframe|<embed|<object|<!ENTITY|<!DOCTYPE|\son[a-z]+\s*=|javascript:|(?:href|src)\s*=\s*["']\s*(?:https?:|data:text|\/\/)|url\(\s*["']?\s*(?:https?:|\/\/)/i.test(s);
}

export const uploadChurchLogo = createServerFn({ method: "POST" })
  .middleware([requireSupabaseAuth])
  .inputValidator((input: unknown) => z.object({ base64: z.string().min(8).max(3_000_000) }).parse(input))
  .handler(async ({ data, context }) => {
    const { supabase } = context;
    const [{ data: businessId }, { data: roles }] = await Promise.all([
      supabase.rpc("current_business_id" as any),
      supabase.rpc("my_church_roles" as any),
    ]);
    if (!businessId || !((roles as string[] | null) ?? []).includes("pastor")) throw new Error("NOT_ALLOWED");

    const bytes = Uint8Array.from(atob(data.base64), (c) => c.charCodeAt(0));
    if (bytes.length > MAX_BYTES) throw new Error("TOO_LARGE");
    const kind = sniff(bytes);
    if (!kind) throw new Error("BAD_TYPE");
    if (kind.ext === "svg" && !svgIsSafe(bytes)) throw new Error("UNSAFE_SVG");

    const path = `${businessId}/logo-${Date.now()}.${kind.ext}`;
    const { supabaseAdmin } = await import("@/integrations/supabase/client.server");
    const up = await supabaseAdmin.storage.from("church-logos").upload(path, bytes, { contentType: kind.type });
    if (up.error) throw new Error(up.error.message);

    // Saving the pointer goes through the user's own permissions (pastor-only policy).
    const { data: old } = await (supabase as any).from("church_branding").select("logo_path").maybeSingle();
    const { error } = await (supabase as any).from("church_branding")
      .upsert({ business_id: businessId, logo_path: path }, { onConflict: "business_id" });
    if (error) {
      await supabaseAdmin.storage.from("church-logos").remove([path]);
      throw new Error(error.message);
    }
    if (old?.logo_path && old.logo_path !== path) await supabaseAdmin.storage.from("church-logos").remove([old.logo_path]);
    return { path };
  });
