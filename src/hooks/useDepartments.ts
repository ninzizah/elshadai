import { useQuery } from "@tanstack/react-query";
import { supabase } from "@/integrations/supabase/client";
import type { StaffRole } from "@/lib/business-types";

export type Department = {
  id: string;
  business_id: string;
  name: string;
  kind: string;
  is_active: boolean;
};

export function useDepartments() {
  return useQuery({
    queryKey: ["departments"],
    queryFn: async () => {
      const { data, error } = await supabase
        .from("departments")
        .select("id, business_id, name, kind, is_active")
        .order("name");
      if (error) throw error;
      return (data ?? []) as Department[];
    },
    staleTime: 60_000,
  });
}

export function useActiveDepartments() {
  const q = useDepartments();
  return { ...q, data: (q.data ?? []).filter((d) => d.is_active) };
}

export type Me = {
  userId: string | null;
  name: string;
  role: StaffRole;
  departmentId: string | null;
  isOwner: boolean;
  isManager: boolean;
  isAuditor: boolean;
};

/** Who am I in this business: the owner, or a staff member with a role/department. */
export function useMe() {
  return useQuery({
    queryKey: ["me"],
    queryFn: async (): Promise<Me> => {
      const { data: auth } = await supabase.auth.getUser();
      const user = auth.user;
      if (!user) {
        return {
          userId: null,
          name: "",
          role: "cashier",
          departmentId: null,
          isOwner: false,
          isManager: false,
          isAuditor: false,
        };
      }
      const { data: biz } = await supabase
        .from("businesses")
        .select("id, owner_name, owner_id")
        .eq("owner_id", user.id)
        .maybeSingle();
      if (biz) {
        return {
          userId: user.id,
          name: biz.owner_name,
          role: "owner",
          departmentId: null,
          isOwner: true,
          isManager: true,
          isAuditor: false,
        };
      }
      const { data: staff } = await supabase
        .from("staff_profiles")
        .select("full_name, role, department_id")
        .eq("user_id", user.id)
        .eq("is_active", true)
        .maybeSingle();
      const role = (staff?.role ?? "cashier") as StaffRole;
      return {
        userId: user.id,
        name: staff?.full_name ?? "",
        role,
        departmentId: staff?.department_id ?? null,
        isOwner: false,
        isManager: role === "manager",
        isAuditor: role === "auditor",
      };
    },
    staleTime: 60_000,
  });
}
