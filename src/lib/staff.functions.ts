import { createServerFn } from "@tanstack/react-start";
import { requireSupabaseAuth } from "@/integrations/supabase/auth-middleware";
import { z } from "zod";

const createSchema = z.object({
  fullName: z.string().trim().min(1).max(100),
  email: z.string().trim().email().max(255),
  phone: z.string().trim().min(6).max(30),
  password: z.string().min(6).max(72),
  departmentId: z.string().uuid().nullable().optional(),
  role: z.enum([
    "manager",
    "cashier",
    "bakery_staff",
    "kitchen_staff",
    "canteen_staff",
    "general_staff",
    "auditor",
  ]),
});

const updateSchema = z.object({
  staffId: z.string().uuid(),
  fullName: z.string().trim().min(1).max(100).optional(),
  departmentId: z.string().uuid().nullable().optional(),
  role: z
    .enum([
      "manager",
      "cashier",
      "bakery_staff",
      "kitchen_staff",
      "canteen_staff",
      "general_staff",
      "auditor",
    ])
    .optional(),
  isActive: z.boolean().optional(),
  password: z.string().min(6).max(72).optional(),
});

async function assertManager(supabase: any) {
  const { data: businessId } = await supabase.rpc("current_business_id");
  if (!businessId) throw new Error("No business for this account");
  const { data: manager } = await supabase.rpc("is_manager");
  if (!manager) throw new Error("Only the owner or a manager can manage staff");
  return businessId as string;
}

export const createStaff = createServerFn({ method: "POST" })
  .middleware([requireSupabaseAuth])
  .inputValidator((d: unknown) => createSchema.parse(d))
  .handler(async ({ data, context }) => {
    const businessId = await assertManager(context.supabase);
    const { supabaseAdmin } = await import("@/integrations/supabase/client.server");

    const email = data.email.trim().toLowerCase();

    const { data: existing } = await supabaseAdmin
      .from("staff_profiles")
      .select("id")
      .eq("phone", data.phone)
      .maybeSingle();
    if (existing) throw new Error("This phone number is already used by another account");

    const { data: created, error: authError } = await supabaseAdmin.auth.admin.createUser({
      email,
      password: data.password,
      email_confirm: true,
      user_metadata: {
        phone: data.phone,
        email,
        full_name: data.fullName,
        must_change_password: true,
      },
    });
    if (authError || !created.user) {
      const msg = authError?.message ?? "Could not create the staff login";
      throw new Error(/already/i.test(msg) ? "This email is already used by another account" : msg);
    }

    const { data: staffRow, error: insertError } = await supabaseAdmin
      .from("staff_profiles")
      .insert({
        user_id: created.user.id,
        business_id: businessId,
        full_name: data.fullName,
        phone: data.phone,
        department_id: data.departmentId ?? null,
        role: data.role,
      })
      .select("id")
      .single();
    if (insertError || !staffRow) {
      await supabaseAdmin.auth.admin.deleteUser(created.user.id);
      throw new Error(insertError?.message ?? "Could not create staff profile");
    }

    const { data: actor } = await context.supabase
      .from("businesses")
      .select("owner_name")
      .eq("id", businessId)
      .maybeSingle();
    const { error: auditError } = await supabaseAdmin.from("audit_log").insert({
      business_id: businessId,
      actor_id: context.userId,
      actor_name: actor?.owner_name ?? "Unknown",
      entity_type: "staff",
      entity_id: staffRow.id,
      action: "created",
      after_data: { full_name: data.fullName, email, phone: data.phone, role: data.role },
    });
    if (auditError) throw new Error(auditError.message);

    return { ok: true };
  });

export const updateStaff = createServerFn({ method: "POST" })
  .middleware([requireSupabaseAuth])
  .inputValidator((d: unknown) => updateSchema.parse(d))
  .handler(async ({ data, context }) => {
    const businessId = await assertManager(context.supabase);
    const { supabaseAdmin } = await import("@/integrations/supabase/client.server");

    const { data: staff, error: findError } = await supabaseAdmin
      .from("staff_profiles")
      .select("id, user_id, business_id, full_name, role, department_id, is_active")
      .eq("id", data.staffId)
      .maybeSingle();
    if (findError || !staff) throw new Error("Staff member not found");
    if (staff.business_id !== businessId) throw new Error("Staff member not found");

    const patch: {
      full_name?: string;
      department_id?: string | null;
      role?:
        | "manager"
        | "cashier"
        | "bakery_staff"
        | "kitchen_staff"
        | "canteen_staff"
        | "general_staff"
        | "auditor";
      is_active?: boolean;
    } = {};
    if (data.fullName !== undefined) patch["full_name"] = data.fullName;
    if (data.departmentId !== undefined) patch["department_id"] = data.departmentId;
    if (data.role !== undefined) patch["role"] = data.role;
    if (data.isActive !== undefined) patch["is_active"] = data.isActive;

    if (Object.keys(patch).length > 0) {
      const { error } = await supabaseAdmin.from("staff_profiles").update(patch).eq("id", staff.id);
      if (error) throw new Error(error.message);
    }

    if (data.password) {
      const { error } = await supabaseAdmin.auth.admin.updateUserById(staff.user_id, {
        password: data.password,
        user_metadata: { must_change_password: true },
      });
      if (error) throw new Error(error.message);
    }

    if (data.isActive !== undefined) {
      // Blocking sign-in for deactivated staff; restoring access when re-activated.
      const { error } = await supabaseAdmin.auth.admin.updateUserById(staff.user_id, {
        ban_duration: data.isActive ? "none" : "876000h",
      });
      if (error) throw new Error(error.message);
    }

    const { data: actor } = await context.supabase
      .from("businesses")
      .select("owner_name")
      .eq("id", businessId)
      .maybeSingle();
    const { error: auditError } = await supabaseAdmin.from("audit_log").insert({
      business_id: businessId,
      actor_id: context.userId,
      actor_name: actor?.owner_name ?? "Unknown",
      entity_type: "staff",
      entity_id: staff.id,
      action: "updated",
      before_data: {
        full_name: staff.full_name,
        role: staff.role,
        department_id: staff.department_id,
        is_active: staff.is_active,
      },
      after_data: { ...patch, password_reset: !!data.password },
    });
    if (auditError) throw new Error(auditError.message);

    return { ok: true };
  });
