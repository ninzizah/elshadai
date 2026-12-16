import { useTranslation } from "react-i18next";
import { Store, GraduationCap, HardHat, Church, Handshake } from "lucide-react";
import { ORG_TYPES, type OrgType } from "@/lib/org-types";
import { cn } from "@/lib/utils";

const ICONS: Record<OrgType, typeof Store> = { business: Store, school: GraduationCap, construction: HardHat, church: Church, cooperative: Handshake };

export function OrgTypePicker({ value, onChange }: { value: OrgType; onChange: (v: OrgType) => void }) {
  const { t } = useTranslation();
  return (
    <fieldset className="space-y-2">
      <legend className="text-sm font-medium">{t("orgTypes.question")}</legend>
      <p className="text-xs text-muted-foreground">{t("orgTypes.hint")}</p>
      <div className="grid gap-2">
        {ORG_TYPES.map((type) => {
          const Icon = ICONS[type];
          const active = value === type;
          return (
            <button
              key={type}
              type="button"
              aria-pressed={active}
              onClick={() => onChange(type)}
              className={cn(
                "flex items-start gap-3 rounded-md border p-3 text-left transition-colors",
                active ? "border-primary bg-primary/5" : "hover:bg-muted/50",
              )}
            >
              <Icon className={cn("mt-0.5 h-5 w-5 shrink-0", active ? "text-primary" : "text-muted-foreground")} />
              <span>
                <span className="block text-sm font-semibold">{t(`orgTypes.${type}`)}</span>
                <span className="block text-xs text-muted-foreground">{t(`orgTypes.${type}Desc`)}</span>
              </span>
            </button>
          );
        })}
      </div>
    </fieldset>
  );
}
