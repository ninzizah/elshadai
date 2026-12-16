import { useTranslation } from "react-i18next";
import { useEffect, useState } from "react";
import { Globe } from "lucide-react";
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuTrigger,
} from "@/components/ui/dropdown-menu";
import { Button } from "@/components/ui/button";
import { LANG_LABELS, SUPPORTED_LANGS, type LangCode } from "@/lib/i18n";
import { supabase } from "@/integrations/supabase/client";
import { useQueryClient } from "@tanstack/react-query";

export function LanguageSwitcher() {
  const { i18n } = useTranslation();
  const qc = useQueryClient();
  // The server always renders the fallback label; the detected language is only
  // applied after hydration so server and client markup match.
  const [mounted, setMounted] = useState(false);
  useEffect(() => setMounted(true), []);
  const label = mounted ? (LANG_LABELS[i18n.language as LangCode] ?? LANG_LABELS.en) : LANG_LABELS.en;

  async function pick(lang: LangCode) {
    await i18n.changeLanguage(lang);
    const { data: session } = await supabase.auth.getSession();
    if (session.session) {
      // Saved per person, so each user keeps their own language.
      await (supabase as any)
        .from("user_preferences")
        .upsert({ user_id: session.session.user.id, language: lang }, { onConflict: "user_id" });
      qc.invalidateQueries({ queryKey: ["my-language"] });
    }
  }

  return (
    <DropdownMenu>
      <DropdownMenuTrigger asChild>
        <Button variant="ghost" size="sm" className="gap-2">
          <Globe className="h-4 w-4" />
          <span className="hidden sm:inline">{label}</span>
        </Button>
      </DropdownMenuTrigger>
      <DropdownMenuContent align="end">
        {SUPPORTED_LANGS.map((l) => (
          <DropdownMenuItem key={l} onClick={() => pick(l)}>
            {LANG_LABELS[l]}
          </DropdownMenuItem>
        ))}
      </DropdownMenuContent>
    </DropdownMenu>
  );
}