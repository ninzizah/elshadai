import { useQuery } from "@tanstack/react-query";
import { supabase } from "@/integrations/supabase/client";
import { useBusiness } from "@/hooks/useBusiness";
import { useMe } from "@/hooks/useDepartments";
import type { PaymentMethod } from "@/lib/business-types";

export type ProjectStatus = "planning" | "active" | "on_hold" | "completed";

export type Project = {
  id: string;
  business_id: string;
  name: string;
  beneficiary: string | null;
  location: string | null;
  project_type: string | null;
  start_date: string | null;
  expected_end_date: string | null;
  actual_end_date: string | null;
  budget: number;
  responsible_name: string | null;
  description: string | null;
  status: ProjectStatus;
  created_at: string;
};

export type Stage = {
  id: string;
  project_id: string;
  name: string;
  sort_order: number;
  weight: number;
  planned_start: string | null;
  planned_end: string | null;
  actual_start: string | null;
  actual_end: string | null;
  progress_pct: number;
  note: string | null;
};

export type Material = {
  id: string;
  project_id: string;
  name: string;
  unit: string;
  min_qty: number;
  note: string | null;
};

export type MaterialUsage = {
  id: string;
  project_id: string;
  material_id: string;
  quantity: number;
  used_on: string;
  note: string | null;
  voided_at: string | null;
  voided_reason: string | null;
};

export type Supplier = {
  id: string;
  name: string;
  contact_person: string | null;
  phone: string | null;
  address: string | null;
  category: string | null;
  note: string | null;
};

export type Purchase = {
  id: string;
  project_id: string;
  supplier_id: string | null;
  supplier_name: string | null;
  material_id: string | null;
  description: string;
  quantity: number;
  unit: string | null;
  unit_price: number;
  amount: number;
  amount_paid: number;
  method: PaymentMethod;
  purchase_date: string;
  receipt_url: string | null;
  note: string | null;
  voided_at: string | null;
  voided_reason: string | null;
};

export type SupplierPayment = {
  id: string;
  purchase_id: string;
  amount: number;
  method: PaymentMethod;
  paid_on: string;
  note: string | null;
  voided_at: string | null;
  voided_reason: string | null;
};

export type ProjectExpense = {
  id: string;
  project_id: string;
  category: string;
  description: string;
  amount: number;
  spent_on: string;
  method: PaymentMethod;
  payee: string | null;
  receipt_url: string | null;
  note: string | null;
  voided_at: string | null;
  voided_reason: string | null;
};

export type Worker = {
  id: string;
  project_id: string;
  full_name: string;
  job_role: string | null;
  daily_rate: number;
  phone: string | null;
  is_active: boolean;
};

export type Attendance = {
  id: string;
  project_id: string;
  worker_id: string;
  work_date: string;
  arrival_time: string | null;
  departure_time: string | null;
  status: "present" | "late" | "absent" | "leave";
  hours_worked: number;
  labor_cost: number;
  note: string | null;
};

export type Activity = {
  id: string;
  project_id: string;
  activity_date: string;
  work_done: string;
  problems: string | null;
  note: string | null;
};

export type Evidence = {
  id: string;
  project_id: string;
  stage_id: string | null;
  linked_type: string | null;
  linked_id: string | null;
  kind: string;
  file_url: string | null;
  caption: string | null;
  taken_on: string;
  created_at: string;
};

/** The eight stages a building goes through, created with every new project. */
export const DEFAULT_STAGES = [
  "sitePreparation",
  "foundation",
  "walls",
  "roofing",
  "electrical",
  "plumbing",
  "finishing",
  "completion",
] as const;

export const EXPENSE_CATEGORIES = ["materials", "labor", "transport", "equipment", "services", "other"] as const;

export const SUPPLIER_CATEGORIES = [
  "cement",
  "bricks",
  "sand",
  "steel",
  "timber",
  "plumbing",
  "electrical",
  "transport",
  "equipment",
  "other",
] as const;

export const MATERIAL_UNITS = ["bag", "piece", "kg", "ton", "liter", "m", "m2", "m3", "truck", "box"] as const;

export function todayIso() {
  return new Date().toISOString().slice(0, 10);
}

/** Is this business doing construction, and may this person manage it? */
export function useConstructionMode() {
  const { data: business, isLoading: bl } = useBusiness();
  const { data: me, isLoading: ml } = useMe();
  const isConstruction = (business as { org_type?: string } | null | undefined)?.org_type === "construction";
  return {
    isConstruction,
    onlyConstruction: isConstruction,
    canManage: !!me && (me.isOwner || me.isManager),
    loading: bl || ml,
  };
}

export function useProjects() {
  return useQuery({
    queryKey: ["construction-projects"],
    queryFn: async () => {
      const { data, error } = await supabase
        .from("construction_projects")
        .select("*")
        .order("created_at", { ascending: false });
      if (error) throw error;
      return (data ?? []) as Project[];
    },
  });
}

export function useProject(id: string) {
  return useQuery({
    queryKey: ["construction-project", id],
    queryFn: async () => {
      const { data, error } = await supabase.from("construction_projects").select("*").eq("id", id).maybeSingle();
      if (error) throw error;
      return (data ?? null) as Project | null;
    },
    enabled: !!id,
  });
}

export function useStages(projectId: string) {
  return useQuery({
    queryKey: ["construction-stages", projectId],
    queryFn: async () => {
      const { data, error } = await supabase
        .from("construction_stages")
        .select("*")
        .eq("project_id", projectId)
        .order("sort_order");
      if (error) throw error;
      return (data ?? []) as Stage[];
    },
    enabled: !!projectId,
  });
}

export function useMaterials(projectId: string) {
  return useQuery({
    queryKey: ["construction-materials", projectId],
    queryFn: async () => {
      const { data, error } = await supabase
        .from("construction_materials")
        .select("*")
        .eq("project_id", projectId)
        .order("name");
      if (error) throw error;
      return (data ?? []) as Material[];
    },
    enabled: !!projectId,
  });
}

export function useMaterialUsage(projectId: string) {
  return useQuery({
    queryKey: ["construction-usage", projectId],
    queryFn: async () => {
      const { data, error } = await supabase
        .from("construction_material_usage")
        .select("*")
        .eq("project_id", projectId)
        .order("used_on", { ascending: false });
      if (error) throw error;
      return (data ?? []) as MaterialUsage[];
    },
    enabled: !!projectId,
  });
}

export function useSuppliers() {
  return useQuery({
    queryKey: ["construction-suppliers"],
    queryFn: async () => {
      const { data, error } = await supabase.from("construction_suppliers").select("*").order("name");
      if (error) throw error;
      return (data ?? []) as Supplier[];
    },
  });
}

/** Purchases for one project, or every purchase when no project is given. */
export function usePurchases(projectId?: string) {
  return useQuery({
    queryKey: ["construction-purchases", projectId ?? "all"],
    queryFn: async () => {
      let q = supabase.from("construction_purchases").select("*").order("purchase_date", { ascending: false });
      if (projectId) q = q.eq("project_id", projectId);
      const { data, error } = await q;
      if (error) throw error;
      return (data ?? []) as Purchase[];
    },
  });
}

export function useSupplierPayments(purchaseIds?: string[]) {
  return useQuery({
    queryKey: ["construction-supplier-payments", purchaseIds?.join(",") ?? "all"],
    queryFn: async () => {
      let q = supabase.from("construction_supplier_payments").select("*").order("paid_on", { ascending: false });
      if (purchaseIds && purchaseIds.length > 0) q = q.in("purchase_id", purchaseIds);
      const { data, error } = await q;
      if (error) throw error;
      return (data ?? []) as SupplierPayment[];
    },
  });
}

export function useProjectExpenses(projectId?: string) {
  return useQuery({
    queryKey: ["construction-expenses", projectId ?? "all"],
    queryFn: async () => {
      let q = supabase.from("construction_expenses").select("*").order("spent_on", { ascending: false });
      if (projectId) q = q.eq("project_id", projectId);
      const { data, error } = await q;
      if (error) throw error;
      return (data ?? []) as ProjectExpense[];
    },
  });
}

export function useWorkers(projectId: string) {
  return useQuery({
    queryKey: ["construction-workers", projectId],
    queryFn: async () => {
      const { data, error } = await supabase
        .from("construction_workers")
        .select("*")
        .eq("project_id", projectId)
        .order("full_name");
      if (error) throw error;
      return (data ?? []) as Worker[];
    },
    enabled: !!projectId,
  });
}

export function useAttendance(projectId: string, date?: string) {
  return useQuery({
    queryKey: ["construction-attendance", projectId, date ?? "all"],
    queryFn: async () => {
      let q = supabase
        .from("construction_attendance")
        .select("*")
        .eq("project_id", projectId)
        .order("work_date", { ascending: false });
      if (date) q = q.eq("work_date", date);
      const { data, error } = await q;
      if (error) throw error;
      return (data ?? []) as Attendance[];
    },
    enabled: !!projectId,
  });
}

export function useActivities(projectId: string) {
  return useQuery({
    queryKey: ["construction-activity", projectId],
    queryFn: async () => {
      const { data, error } = await supabase
        .from("construction_activity")
        .select("*")
        .eq("project_id", projectId)
        .order("activity_date", { ascending: false });
      if (error) throw error;
      return (data ?? []) as Activity[];
    },
    enabled: !!projectId,
  });
}

export function useEvidence(projectId: string) {
  return useQuery({
    queryKey: ["construction-evidence", projectId],
    queryFn: async () => {
      const { data, error } = await supabase
        .from("construction_evidence")
        .select("*")
        .eq("project_id", projectId)
        .order("taken_on", { ascending: false });
      if (error) throw error;
      return (data ?? []) as Evidence[];
    },
    enabled: !!projectId,
  });
}

/** Weighted progress of a project, from its stages. */
export function stageProgress(stages: Stage[]) {
  const weight = stages.reduce((s, x) => s + Math.max(0, Number(x.weight)), 0);
  if (!weight) return 0;
  return Math.round((stages.reduce((s, x) => s + Number(x.progress_pct) * Math.max(0, Number(x.weight)), 0) / weight) * 10) / 10;
}

/** What a project has cost so far, and what is left of its budget. */
export function projectMoney(project: Project, purchases: Purchase[], expenses: ProjectExpense[]) {
  const livePurchases = purchases.filter((p) => !p.voided_at && p.project_id === project.id);
  const liveExpenses = expenses.filter((e) => !e.voided_at && e.project_id === project.id);
  const purchased = livePurchases.reduce((s, p) => s + Number(p.amount), 0);
  const expensed = liveExpenses.reduce((s, e) => s + Number(e.amount), 0);
  const spent = purchased + expensed;
  const budget = Number(project.budget);
  return {
    purchased,
    expensed,
    spent,
    budget,
    remaining: budget - spent,
    utilisation: budget > 0 ? (spent / budget) * 100 : null,
    owed: livePurchases.reduce((s, p) => s + Math.max(0, Number(p.amount) - Number(p.amount_paid)), 0),
  };
}

/** A link that shows a stored photo or document for a short while. */
export async function evidenceUrl(path: string) {
  const { data } = await supabase.storage.from("construction-evidence").createSignedUrl(path, 3600);
  return data?.signedUrl ?? null;
}
