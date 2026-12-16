import { useMemo, useState } from "react";
import { useTranslation } from "react-i18next";
import { Send, Eye, BookOpen } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Textarea } from "@/components/ui/textarea";
import { Label } from "@/components/ui/label";
import { Tabs, TabsContent, TabsList, TabsTrigger } from "@/components/ui/tabs";
import { useSongs } from "@/hooks/useWorship";
import { SONG_LANGS, sectionLabel, slidesFor, type SongLang } from "@/lib/church-worship";
import { cn } from "@/lib/utils";

export type ProjPick = { title: string | null; text: string };

/** One search box for the operator: stored songs, Bible (when a source exists), or typed text. */
export function ProjectorSearch({ onPreview, onSend }: { onPreview: (p: ProjPick) => void; onSend: (p: ProjPick) => void }) {
  const { t, i18n } = useTranslation();
  const songs = useSongs();
  const [q, setQ] = useState("");
  const [open, setOpen] = useState<string | null>(null);
  const [lang, setLang] = useState<Record<string, SongLang>>({});
  const [title, setTitle] = useState("");
  const [text, setText] = useState("");

  const results = useMemo(() => {
    const term = q.trim().toLowerCase();
    const list = songs.data ?? [];
    if (!term) return list.slice(0, 20);
    return list.filter((s) => s.title.toLowerCase().includes(term)
      || Object.values(s.versions ?? {}).some((v) => v?.sections?.some((x) => x.text.toLowerCase().includes(term)))).slice(0, 30);
  }, [q, songs.data]);

  return (
    <Tabs defaultValue="songs" className="w-full">
      <TabsList className="grid w-full grid-cols-3">
        <TabsTrigger value="songs">{t("presentation.tabSongs")}</TabsTrigger>
        <TabsTrigger value="bible">{t("presentation.tabBible")}</TabsTrigger>
        <TabsTrigger value="custom">{t("presentation.tabCustom")}</TabsTrigger>
      </TabsList>

      <TabsContent value="songs" className="space-y-3">
        <Input value={q} onChange={(e) => setQ(e.target.value)} placeholder={t("presentation.searchSongs")} className="h-11" aria-label={t("presentation.searchSongs")} />
        {songs.isSuccess && results.length === 0 && <p className="text-sm text-muted-foreground">{t("presentation.noSongs")}</p>}
        <ul className="max-h-[28rem] space-y-2 overflow-y-auto">
          {results.map((s) => {
            const langs = SONG_LANGS.filter((l) => s.versions?.[l]?.sections?.length);
            const chosen = lang[s.id] ?? (langs.includes(i18n.language as SongLang) ? (i18n.language as SongLang) : langs[0]);
            const sl = slidesFor(s.versions?.[chosen]);
            return (
              <li key={s.id} className="rounded-md border">
                <button type="button" className="flex w-full items-center justify-between p-3 text-left" onClick={() => setOpen(open === s.id ? null : s.id)}>
                  <span className="font-medium">{s.title}</span>
                  <span className="text-xs uppercase text-muted-foreground">{langs.join(" · ")}</span>
                </button>
                {open === s.id && (
                  <div className="space-y-2 border-t p-3">
                    {langs.length > 1 && (
                      <div className="flex flex-wrap gap-1">
                        {langs.map((l) => <Button key={l} size="sm" variant={l === chosen ? "default" : "outline"} onClick={() => setLang({ ...lang, [s.id]: l })}>{l.toUpperCase()}</Button>)}
                      </div>
                    )}
                    {sl.map((x, i) => (
                      <div key={i} className="rounded border p-2">
                        <div className="text-xs text-muted-foreground">{sectionLabel(t, x.label)}</div>
                        <p className="line-clamp-3 whitespace-pre-wrap text-sm">{x.text}</p>
                        <div className="mt-2 flex gap-2">
                          <Button size="sm" variant="outline" onClick={() => onPreview({ title: s.title, text: x.text })}><Eye className="mr-1 h-4 w-4" />{t("presentation.preview")}</Button>
                          <Button size="sm" onClick={() => onSend({ title: s.title, text: x.text })}><Send className="mr-1 h-4 w-4" />{t("presentation.send")}</Button>
                        </div>
                      </div>
                    ))}
                  </div>
                )}
              </li>
            );
          })}
        </ul>
      </TabsContent>

      <TabsContent value="bible">
        <div className="flex gap-3 rounded-md border bg-muted/40 p-4 text-sm">
          <BookOpen className="h-5 w-5 shrink-0 text-muted-foreground" />
          <div className="space-y-2">
            <p className="font-medium">{t("presentation.bibleUnavailableTitle")}</p>
            <p className="text-muted-foreground">{t("presentation.bibleUnavailable")}</p>
          </div>
        </div>
      </TabsContent>

      <TabsContent value="custom" className="space-y-3">
        <div className="space-y-1">
          <Label htmlFor="ct-title">{t("presentation.customTitle")}</Label>
          <Input id="ct-title" maxLength={120} value={title} onChange={(e) => setTitle(e.target.value)} className="h-11" />
        </div>
        <div className="space-y-1">
          <Label htmlFor="ct-text">{t("presentation.customText")}</Label>
          <Textarea id="ct-text" maxLength={1500} rows={5} value={text} onChange={(e) => setText(e.target.value)} placeholder={t("presentation.customPlaceholder")} />
          <p className={cn("text-right text-xs text-muted-foreground")}>{text.length}/1500</p>
        </div>
        <div className="flex gap-2">
          <Button variant="outline" disabled={!text.trim()} onClick={() => onPreview({ title: title.trim() || null, text: text.trim() })}><Eye className="mr-1 h-4 w-4" />{t("presentation.preview")}</Button>
          <Button disabled={!text.trim()} onClick={() => onSend({ title: title.trim() || null, text: text.trim() })}><Send className="mr-1 h-4 w-4" />{t("presentation.send")}</Button>
        </div>
      </TabsContent>
    </Tabs>
  );
}
