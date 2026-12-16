import { useQuery } from "@tanstack/react-query";
import { supabase } from "@/integrations/supabase/client";
import type { PaymentMethod } from "@/lib/business-types";

// Payroll tables are newer than the generated types; keep a loose client here.
// eslint-disable-next-line @typescript-eslint/no-explicit-any
export const db = supabase as any;

export type SchoolStaff = {
  id: string;
  staff_code: string | null;
  full_name: string;
  position: string | null;
  department: string | null;
  employment_type: string;
  start_date: string | null;
  basic_salary: number;
  allowances: number;
  deductions: number;
  payment_method: PaymentMethod;
  bank_name: string | null;
  account_number: string | null;
  status: string;
};

export type PayrollRun = {
  id: string;
  period_month: string;
  status: "draft" | "review" | "approved" | "paid" | "corrected";
  corrects_run_id: string | null;
  already_paid: number;
  corrected_reason: string | null;
  total_gross: number;
  total_deductions: number;
  total_advances: number;
  total_net: number;
  paid_on: string | null;
  payment_method: PaymentMethod | null;
};

export type PayrollLine = {
  id: string;
  run_id: string;
  staff_id: string;
  basic_salary: number;
  allowances: number;
  adjustments: number;
  gross: number;
  deductions: number;
  advance_repayment: number;
  net: number;
};

export type StaffAdvance = {
  id: string;
  staff_id: string;
  amount: number;
  advance_date: string;
  reason: string | null;
  repayment_method: "payroll" | "cash";
  installments: number;
  monthly_repayment: number;
  repaid_amount: number;
  status: "draft" | "submitted" | "approved" | "paid" | "repaid";
  paid_on: string | null;
};

export const EMPLOYMENT_TYPES = ["full_time", "part_time", "contract", "volunteer"] as const;

export function useSchoolStaff() {
  return useQuery({
    queryKey: ["school-staff"],
    queryFn: async () => {
      const { data, error } = await db.from("school_staff").select("*").order("full_name");
      if (error) throw error;
      return (data ?? []) as SchoolStaff[];
    },
  });
}

export function usePayrollRuns() {
  return useQuery({
    queryKey: ["payroll-runs"],
    queryFn: async () => {
      const { data, error } = await db.from("payroll_runs").select("*").order("period_month", { ascending: false });
      if (error) throw error;
      return (data ?? []) as PayrollRun[];
    },
  });
}

export function usePayrollLines() {
  return useQuery({
    queryKey: ["payroll-lines"],
    queryFn: async () => {
      const { data, error } = await db.from("payroll_lines").select("*");
      if (error) throw error;
      return (data ?? []) as PayrollLine[];
    },
  });
}

export function useStaffAdvances() {
  return useQuery({
    queryKey: ["staff-advances"],
    queryFn: async () => {
      const { data, error } = await db.from("staff_advances").select("*").order("advance_date", { ascending: false });
      if (error) throw error;
      return (data ?? []) as StaffAdvance[];
    },
  });
}

export const PAYROLL_KEYS = [["school-staff"], ["payroll-runs"], ["payroll-lines"], ["staff-advances"], ["payroll-corrections"], ["audit"], ["finance"], ["gl"]];
