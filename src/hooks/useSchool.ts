import { useQuery } from "@tanstack/react-query";
import { useMemo } from "react";
import { supabase } from "@/integrations/supabase/client";
import { useBusiness } from "@/hooks/useBusiness";
import { useMe } from "@/hooks/useDepartments";

export type Student = {
  id: string;
  full_name: string;
  student_code: string | null;
  class_name: string | null;
  guardian_name: string | null;
  guardian_phone: string | null;
  status: string;
  note: string | null;
};

export type StudentFee = {
  id: string;
  student_id: string;
  kind: string;
  term: string | null;
  description: string;
  amount: number;
  due_date: string | null;
  created_at: string;
  voided_at: string | null;
  voided_reason: string | null;
};

export type StudentPayment = {
  id: string;
  student_id: string;
  amount: number;
  method: string;
  payment_account_id: string | null;
  receipt_no: string | null;
  note: string | null;
  paid_on: string;
  created_at: string;
  voided_at: string | null;
  voided_reason: string | null;
};

export type SchoolPurchase = {
  id: string;
  supplier_id: string | null;
  supplier_name: string | null;
  description: string;
  category_name: string | null;
  amount: number;
  amount_paid: number;
  purchase_date: string;
  note: string | null;
  voided_at: string | null;
  voided_reason: string | null;
};

/** A school business, and whether this person is allowed to run its money screens. */
export function useSchoolMode() {
  const { data: business, isLoading: bizLoading } = useBusiness();
  const { data: me, isLoading: meLoading } = useMe();
  return {
    isSchool: (business as { org_type?: string } | null | undefined)?.org_type === "school",
    canManage: !!me && (me.isOwner || me.isManager),
    loading: bizLoading || meLoading,
  };
}

export function useStudents() {
  return useQuery({
    queryKey: ["students"],
    queryFn: async () => {
      const { data, error } = await supabase
        .from("students")
        .select("id, full_name, student_code, class_name, guardian_name, guardian_phone, status, note")
        .order("full_name");
      if (error) throw error;
      return (data ?? []) as Student[];
    },
  });
}

export function useStudentFees() {
  return useQuery({
    queryKey: ["student-fees"],
    queryFn: async () => {
      const { data, error } = await supabase
        .from("student_fees")
        .select("id, student_id, kind, term, description, amount, due_date, created_at, voided_at, voided_reason")
        .order("created_at", { ascending: false });
      if (error) throw error;
      return (data ?? []) as StudentFee[];
    },
  });
}

export function useStudentPayments() {
  return useQuery({
    queryKey: ["student-payments"],
    queryFn: async () => {
      const { data, error } = await supabase
        .from("student_payments")
        .select("id, student_id, amount, method, payment_account_id, receipt_no, note, paid_on, created_at, voided_at, voided_reason")
        .order("paid_on", { ascending: false })
        .order("created_at", { ascending: false });
      if (error) throw error;
      return (data ?? []) as StudentPayment[];
    },
  });
}

export type StudentBalance = { billed: number; discounts: number; paid: number; balance: number };

/** Billed − discounts − paid, worked out per student from the records themselves. */
export function useStudentBalances() {
  const fees = useStudentFees();
  const payments = useStudentPayments();
  const map = useMemo(() => {
    const out: Record<string, StudentBalance> = {};
    const get = (id: string) => (out[id] ??= { billed: 0, discounts: 0, paid: 0, balance: 0 });
    // Corrected records are kept for the history but never counted in a balance.
    for (const f of fees.data ?? []) {
      if (f.voided_at) continue;
      const row = get(f.student_id);
      if (f.kind === "discount") row.discounts += Number(f.amount);
      else row.billed += Number(f.amount);
    }
    for (const p of payments.data ?? []) {
      if (p.voided_at) continue;
      get(p.student_id).paid += Number(p.amount);
    }
    for (const row of Object.values(out)) row.balance = row.billed - row.discounts - row.paid;
    return out;
  }, [fees.data, payments.data]);
  return { map, fees, payments, isLoading: fees.isLoading || payments.isLoading };
}

export function useSchoolSuppliers() {
  return useQuery({
    queryKey: ["school-suppliers"],
    queryFn: async () => {
      const { data, error } = await supabase
        .from("school_suppliers")
        .select("id, name, phone, note")
        .order("name");
      if (error) throw error;
      return (data ?? []) as { id: string; name: string; phone: string | null; note: string | null }[];
    },
  });
}

export function useSchoolPurchases() {
  return useQuery({
    queryKey: ["school-purchases"],
    queryFn: async () => {
      const { data, error } = await supabase
        .from("school_purchases")
        .select("id, supplier_id, supplier_name, description, category_name, amount, amount_paid, purchase_date, note, voided_at, voided_reason")
        .order("purchase_date", { ascending: false })
        .order("created_at", { ascending: false })
        .limit(200);
      if (error) throw error;
      return (data ?? []) as SchoolPurchase[];
    },
  });
}

export function monthStartIso(d = new Date()) {
  return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, "0")}-01`;
}

export function useSchoolBudgets(month: string) {
  return useQuery({
    queryKey: ["school-budgets", month],
    queryFn: async () => {
      const { data, error } = await supabase
        .from("school_budgets")
        .select("id, period_month, category_name, planned_amount")
        .eq("period_month", month)
        .order("category_name");
      if (error) throw error;
      return (data ?? []) as { id: string; period_month: string; category_name: string; planned_amount: number }[];
    },
  });
}

export function todayIso(d = new Date()) {
  return new Date(d.getTime() - d.getTimezoneOffset() * 60000).toISOString().slice(0, 10);
}
