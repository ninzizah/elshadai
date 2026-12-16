import { useCallback, useEffect, useState } from "react";
import { useBusiness } from "@/hooks/useBusiness";
import { useDepartments, useMe } from "@/hooks/useDepartments";

const STORAGE_KEY = "elshadai.fullMode";

/**
 * Bakery Mode is a simplified surface over the normal screens.
 * - Staff assigned to a bakery department: always Bakery Mode.
 * - Business with a bakery type: Bakery Mode by default; owners/managers may
 *   switch to the full system (remembered on this device).
 * - Staff in a non-bakery department: never Bakery Mode.
 */
export function useBakeryMode() {
  const { data: business, isLoading: bizLoading } = useBusiness();
  const { data: me, isLoading: meLoading } = useMe();
  const { data: departments = [], isLoading: deptLoading } = useDepartments();

  const [fullMode, setFullModeState] = useState(false);
  useEffect(() => {
    try {
      setFullModeState(window.localStorage.getItem(STORAGE_KEY) === "1");
    } catch {
      /* ignore */
    }
  }, []);
  const setFullMode = useCallback((v: boolean) => {
    setFullModeState(v);
    try {
      window.localStorage.setItem(STORAGE_KEY, v ? "1" : "0");
    } catch {
      /* ignore */
    }
  }, []);

  const types = (business?.business_types ?? []) as string[];
  const isBakeryBusiness = types.includes("bakery");
  const bakeryDepartment = departments.find((d) => d.kind === "bakery" && d.is_active) ?? null;
  const myDept = me?.departmentId ? departments.find((d) => d.id === me.departmentId) ?? null : null;
  const isManager = !!me && (me.isOwner || me.isManager);
  const staffInBakery = !!me && !isManager && myDept?.kind === "bakery";
  const staffElsewhere = !!me && !isManager && !!myDept && myDept.kind !== "bakery";

  const canSwitch = isManager && isBakeryBusiness;
  const active = staffInBakery || (isBakeryBusiness && !staffElsewhere && !(canSwitch && fullMode));
  const loading = bizLoading || meLoading || deptLoading;

  return {
    active,
    loading,
    isBakeryBusiness,
    canSwitch,
    fullMode,
    setFullMode,
    bakeryDepartmentId: bakeryDepartment?.id ?? null,
    isManager,
  };
}
