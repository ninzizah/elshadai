import { useTranslation } from "react-i18next";
import { Checkbox } from "@/components/ui/checkbox";
import { Label } from "@/components/ui/label";
import { BUSINESS_TYPES, type BusinessType } from "@/lib/business-types";

export function BusinessTypePicker({
  value,
  onChange,
}: {
  value: BusinessType[];
  onChange: (next: BusinessType[]) => void;
}) {
  const { t } = useTranslation();

  function toggle(type: BusinessType, checked: boolean) {
    onChange(checked ? [...value, type] : value.filter((v) => v !== type));
  }

  return (
    <div className="space-y-2">
      <div className="text-sm font-medium">{t("businessTypes.question")}</div>
      <p className="text-xs text-muted-foreground">{t("businessTypes.hint")}</p>
      <div className="grid grid-cols-2 gap-2 sm:grid-cols-3">
        {/* School and construction are organisation types of their own, not business activities. */}
        {BUSINESS_TYPES.filter((tp) => tp !== "school" && tp !== "construction").map((type) => (
          <label
            key={type}
            htmlFor={`bt-${type}`}
            className="flex cursor-pointer items-center gap-2 rounded-md border p-2 text-sm"
          >
            <Checkbox
              id={`bt-${type}`}
              checked={value.includes(type)}
              onCheckedChange={(c) => toggle(type, c === true)}
            />
            <span>{t(`businessTypes.${type}`)}</span>
          </label>
        ))}
      </div>
      <Label className="sr-only">{t("businessTypes.title")}</Label>
    </div>
  );
}
