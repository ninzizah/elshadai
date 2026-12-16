import { createServerFn } from "@tanstack/react-start";
import { z } from "zod";
import { normalizePhone, parentEmail, parentPassword } from "./parent-auth.server";

const phoneSchema = z.string().trim().min(8).max(20);
const pinSchema = z.string().regex(/^\d{6}$/);

type Result =
  | { ok: true; access_token: string; refresh_token: string }
  | { ok: false; error: "invalid" | "locked" | "server" };

async function signIn(email: string, password: string): Promise<Result> {
  const { createClient } = await import("@supabase/supabase-js");
  const key = process.env["SUPABASE_PUBLISHABLE_KEY"]!;
  const client = createClient(process.env["SUPABASE_URL"]!, key, {
    auth: { persistSession: false, autoRefreshToken: false },
    global: {
      fetch: (input, init) => {
        const h = new Headers(init?.headers);
        if (key.startsWith("sb_") && h.get("Authorization") === `Bearer ${key}`) h.delete("Authorization");
        h.set("apikey", key);
        return fetch(input, { ...init, headers: h });
      },
    },
  });
  const { data, error } = await client.auth.signInWithPassword({ email, password });
  if (error || !data.session) return { ok: false, error: "invalid" };
  return { ok: true, access_token: data.session.access_token, refresh_token: data.session.refresh_token };
}

/** First time: phone + one-time code from the school, then choose a 6-digit PIN. */
export const activateParent = createServerFn({ method: "POST" })
  .inputValidator((d) => z.object({ phone: phoneSchema, code: z.string().regex(/^\d{8}$/), pin: pinSchema }).parse(d))
  .handler(async ({ data }): Promise<Result> => {
    try {
      const { supabaseAdmin } = await import("@/integrations/supabase/client.server");
      const phone = normalizePhone(data.phone);
      const { data: rows, error } = await (supabaseAdmin as any).rpc("parent_verify_code", { _phone: phone, _code: data.code });
      if (error) { console.error(error); return { ok: false, error: "server" }; }
      const matches = (rows ?? []) as { parent_id: string; existing_user: string | null }[];
      if (matches.length === 0) return { ok: false, error: "invalid" };
      const email = parentEmail(phone);
      const password = parentPassword(phone, data.pin);
      let userId = matches[0].existing_user;
      if (userId) {
        const { error: uErr } = await supabaseAdmin.auth.admin.updateUserById(userId, { password });
        if (uErr) { console.error(uErr); return { ok: false, error: "server" }; }
      } else {
        const { data: created, error: cErr } = await supabaseAdmin.auth.admin.createUser({
          email, password, email_confirm: true, user_metadata: { parent: true, phone },
        });
        if (cErr || !created.user) { console.error(cErr); return { ok: false, error: "server" }; }
        userId = created.user.id;
      }
      for (const m of matches) {
        await (supabaseAdmin as any).rpc("parent_complete_activation", { _parent_id: m.parent_id, _user_id: userId });
      }
      return await signIn(email, password);
    } catch (e) {
      console.error(e);
      return { ok: false, error: "server" };
    }
  });

/** Normal sign-in: phone + 6-digit PIN. Five wrong tries lock the account for 15 minutes. */
export const signInParent = createServerFn({ method: "POST" })
  .inputValidator((d) => z.object({ phone: phoneSchema, pin: pinSchema }).parse(d))
  .handler(async ({ data }): Promise<Result> => {
    try {
      const { supabaseAdmin } = await import("@/integrations/supabase/client.server");
      const phone = normalizePhone(data.phone);
      const { data: st } = await (supabaseAdmin as any).rpc("parent_login_state", { _phone: phone });
      const state = (st ?? [])[0] as { user_id: string | null; locked: boolean | null } | undefined;
      if (!state?.user_id) return { ok: false, error: "invalid" };
      if (state.locked) return { ok: false, error: "locked" };
      const res = await signIn(parentEmail(phone), parentPassword(phone, data.pin));
      await (supabaseAdmin as any).rpc("parent_login_result", { _phone: phone, _ok: res.ok });
      return res;
    } catch (e) {
      console.error(e);
      return { ok: false, error: "server" };
    }
  });
