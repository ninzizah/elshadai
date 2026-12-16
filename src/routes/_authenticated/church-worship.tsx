import { createFileRoute, Link } from "@tanstack/react-router";
import { useMemo, useState } from "react";
import { useTranslation } from "react-i18next";
import { useQuery, useQueryClient } from "@tanstack/react-query";
import { toast } from "sonner";
import { ArrowDown, ArrowUp, CheckCircle2, Music, Pencil, Plus, Presentation, Search, Trash2, X } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Textarea } from "@/components/ui/textarea";
import { Badge } from "@/components/ui/badge";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import { Dialog, DialogContent, DialogFooter, DialogHeader, DialogTitle } from "@/components/ui/dialog";
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select";
import { Tabs, TabsContent, TabsList, TabsTrigger } from "@/components/ui/tabs";
import { useChurchRoles, useServices, useSetItems, useSongs, serviceName } from "@/hooks/useWorship";
import { db, SECTION_TYPES, SONG_LANGS, sectionLabel, slidesFor, type SetItem, type Song, type SongLang, type Version } from "@/lib/church-worship";

export const Route = createFileRoute("/_authenticated/church-worship")({
  head: () => ({
    meta: [
      { title: "Worship — songs & setlists — Elshadai" },
      { name: "description", content: "Your church's song library and the song order for each service." },
      { property: "og:title", content: "Worship — songs & setlists — Elshadai" },
      { property: "og:description", content: "Church song library, service setlists and projection." },
      { property: "og:type", content: "website" },
      { name: "twitter:card", content: "summary" },
    ],
  }),
  component: WorshipPage,
});


function WorshipPage() {
  const { t } = useTranslation();
  const roles = useChurchRoles();
  const r = roles.data ?? [];
  const canLead = r.includes("pastor") || r.includes("choir_leader");
  const canProject = r.includes("pastor") || r.includes("projection_operator");
  return (
    <div className="mx-auto max-w-3xl space-y-6">
      <div className="flex flex-wrap items-start justify-between gap-3">
        <div className="flex items-start gap-3">
          <Music className="mt-1 h-7 w-7 text-primary" />
          <div>
            <h1 className="text-2xl font-bold">{t("worship.title")}</h1>
            <p className="text-muted-foreground">{t("worship.subtitle")}</p>
          </div>
        </div>
        <div className="flex flex-wrap gap-2">
          {canProject && <Button asChild size="lg"><Link to="/church-worship/projector"><Presentation className="mr-2 h-5 w-5" />{t("worship.projector")}</Link></Button>}
          <Button asChild size="lg" variant="outline"><Link to="/church-worship/display">{t("worship.openDisplay")}</Link></Button>
        </div>
      </div>
      <Tabs defaultValue="songs">
        <TabsList className="grid w-full grid-cols-2">
          <TabsTrigger value="songs">{t("worship.songs")}</TabsTrigger>
          <TabsTrigger value="setlists">{t("worship.setlists")}</TabsTrigger>
        </TabsList>
        <TabsContent value="songs"><SongLibrary canEdit={canLead} /></TabsContent>
        <TabsContent value="setlists"><Setlists canEdit={canLead} /></TabsContent>
      </Tabs>
    </div>
  );
}

function SongLibrary({ canEdit }: { canEdit: boolean }) {
  const { t } = useTranslation();
  const qc = useQueryClient();
  const songs = useSongs();
  const [q, setQ] = useState("");
  const [edit, setEdit] = useState<Song | "new" | null>(null);
  const shown = (songs.data ?? []).filter((s) => s.title.toLowerCase().includes(q.trim().toLowerCase()));

  async function remove(s: Song) {
    if (!confirm(t("worship.confirmDeleteSong"))) return;
    const { error } = await db.from("church_songs").delete().eq("id", s.id);
    if (error) return toast.error(error.message);
    qc.invalidateQueries({ queryKey: ["church-songs"] });
  }

  return (
    <div className="space-y-4 pt-4">
      <div className="flex flex-wrap gap-2">
        <div className="relative min-w-0 flex-1">
          <Search className="absolute left-3 top-3.5 h-5 w-5 text-muted-foreground" />
          <Input className="h-12 pl-10" placeholder={t("worship.search")} value={q} onChange={(e) => setQ(e.target.value)} />
        </div>
        {canEdit && <Button size="lg" className="h-12" onClick={() => setEdit("new")}><Plus className="mr-2 h-5 w-5" />{t("worship.addSong")}</Button>}
      </div>
      {shown.length === 0 ? <p className="text-muted-foreground">{t("worship.noSongs")}</p> : (
        <ul className="space-y-3">
          {shown.map((s) => (
            <li key={s.id} className="rounded-lg border p-4">
              <div className="flex items-start justify-between gap-3">
                <div className="min-w-0">
                  <div className="break-words font-medium">{s.title}</div>
                  <div className="mt-1 flex flex-wrap gap-1">
                    {SONG_LANGS.filter((l) => s.versions?.[l]).map((l) => <Badge key={l} variant="secondary">{t(`worship.langs.${l}`)}</Badge>)}
                    {s.song_key && <Badge variant="outline">{t("worship.key")}: {s.song_key}</Badge>}
                    {s.tempo && <Badge variant="outline">{s.tempo} BPM</Badge>}
                  </div>
                </div>
                {canEdit && (
                  <div className="flex shrink-0 gap-1">
                    <Button variant="outline" size="icon" aria-label={t("common.edit")} onClick={() => setEdit(s)}><Pencil className="h-4 w-4" /></Button>
                    <Button variant="ghost" size="icon" aria-label={t("common.delete")} onClick={() => remove(s)}><Trash2 className="h-4 w-4" /></Button>
                  </div>
                )}
              </div>
            </li>
          ))}
        </ul>
      )}
      {!canEdit && <p className="text-sm text-muted-foreground">{t("worship.leadersOnly")}</p>}
      {edit && <SongDialog song={edit === "new" ? null : edit} onClose={() => setEdit(null)} onSaved={() => { setEdit(null); qc.invalidateQueries({ queryKey: ["church-songs"] }); }} />}
    </div>
  );
}

function SongDialog({ song, onClose, onSaved }: { song: Song | null; onClose: () => void; onSaved: () => void }) {
  const { t, i18n } = useTranslation();
  const [title, setTitle] = useState(song?.title ?? "");
  const [key, setKey] = useState(song?.song_key ?? "");
  const [tempo, setTempo] = useState(song?.tempo?.toString() ?? "");
  const [versions, setVersions] = useState<Partial<Record<SongLang, Version>>>(song?.versions ?? {});
  const first = (SONG_LANGS.find((l) => versions[l]) ?? (SONG_LANGS.includes(i18n.language as SongLang) ? i18n.language : "rw")) as SongLang;
  const [lang, setLang] = useState<SongLang>(first);
  const [busy, setBusy] = useState(false);
  const v = versions[lang];

  const setV = (nv: Version | undefined) => setVersions((all) => { const c = { ...all }; if (nv) c[lang] = nv; else delete c[lang]; return c; });
  const upd = (fn: (v: Version) => Version) => setV(fn(v ?? { sections: [], order: [] }));

  function removeSection(i: number) {
    upd((x) => ({ sections: x.sections.filter((_, j) => j !== i), order: x.order.filter((o) => o !== i).map((o) => (o > i ? o - 1 : o)) }));
  }

  async function save() {
    if (!title.trim()) return toast.error(t("worship.titleRequired"));
    const clean: Partial<Record<SongLang, Version>> = {};
    for (const l of SONG_LANGS) {
      const x = versions[l];
      if (!x) continue;
      const keep = x.sections.map((s, i) => ({ s, i })).filter(({ s }) => s.text.trim());
      if (!keep.length) continue;
      const map = new Map(keep.map(({ i }, n) => [i, n]));
      clean[l] = { sections: keep.map(({ s }) => ({ type: s.type, text: s.text.trim() })), order: x.order.filter((o) => map.has(o)).map((o) => map.get(o)!) };
    }
    const row = { title: title.trim(), song_key: key.trim() || null, tempo: tempo ? Number(tempo) : null, versions: clean };
    setBusy(true);
    const { error } = song ? await db.from("church_songs").update(row).eq("id", song.id) : await db.from("church_songs").insert(row);
    setBusy(false);
    if (error) return toast.error(error.message);
    toast.success(t("worship.songSaved"));
    onSaved();
  }

  return (
    <Dialog open onOpenChange={(o) => !o && onClose()}>
      <DialogContent className="max-h-[92vh] overflow-y-auto sm:max-w-2xl">
        <DialogHeader><DialogTitle>{song ? t("worship.editSong") : t("worship.addSong")}</DialogTitle></DialogHeader>
        <div className="space-y-4">
          <div className="space-y-2"><Label>{t("worship.songTitle")}</Label><Input className="h-12" maxLength={160} value={title} onChange={(e) => setTitle(e.target.value)} /></div>
          <div className="grid grid-cols-2 gap-3">
            <div className="space-y-2"><Label>{t("worship.keyOptional")}</Label><Input className="h-12" maxLength={10} value={key} onChange={(e) => setKey(e.target.value)} /></div>
            <div className="space-y-2"><Label>{t("worship.tempoOptional")}</Label><Input className="h-12" inputMode="numeric" value={tempo} onChange={(e) => setTempo(e.target.value.replace(/\D/g, "").slice(0, 3))} /></div>
          </div>
          <div className="space-y-2">
            <Label>{t("worship.lyricsLanguage")}</Label>
            <div className="grid grid-cols-2 gap-2 sm:grid-cols-4">
              {SONG_LANGS.map((l) => (
                <Button key={l} type="button" variant={lang === l ? "default" : "outline"} onClick={() => setLang(l)}>
                  {t(`worship.langs.${l}`)}{versions[l] ? " ✓" : ""}
                </Button>
              ))}
            </div>
          </div>
          {!v ? (
            <div className="rounded-md border border-dashed p-4 text-center">
              <p className="mb-3 text-muted-foreground">{t("worship.noVersion")}</p>
              <Button type="button" onClick={() => setV({ sections: [{ type: "verse", text: "" }], order: [] })}><Plus className="mr-2 h-4 w-4" />{t("worship.addVersion")}</Button>
            </div>
          ) : (
            <div className="space-y-3">
              {v.sections.map((s, i) => (
                <div key={i} className="space-y-2 rounded-md border p-3">
                  <div className="flex items-center gap-2">
                    <Select value={s.type} onValueChange={(type) => upd((x) => ({ ...x, sections: x.sections.map((y, j) => (j === i ? { ...y, type } : y)) }))}>
                      <SelectTrigger className="h-11 flex-1"><SelectValue /></SelectTrigger>
                      <SelectContent>{SECTION_TYPES.map((x) => <SelectItem key={x} value={x}>{t(`worship.sections.${x}`)}</SelectItem>)}</SelectContent>
                    </Select>
                    <Button type="button" variant="ghost" size="icon" aria-label={t("common.delete")} onClick={() => removeSection(i)}><Trash2 className="h-4 w-4" /></Button>
                  </div>
                  <Textarea rows={4} value={s.text} onChange={(e) => upd((x) => ({ ...x, sections: x.sections.map((y, j) => (j === i ? { ...y, text: e.target.value } : y)) }))} />
                </div>
              ))}
              <Button type="button" variant="outline" onClick={() => upd((x) => ({ ...x, sections: [...x.sections, { type: "chorus", text: "" }] }))}><Plus className="mr-2 h-4 w-4" />{t("worship.addSection")}</Button>

              <div className="space-y-2 rounded-md bg-muted/40 p-3">
                <Label>{t("worship.playOrder")}</Label>
                <p className="text-sm text-muted-foreground">{t("worship.playOrderHint")}</p>
                <div className="flex flex-wrap gap-2">
                  {v.order.length === 0 && <span className="text-sm text-muted-foreground">{t("worship.orderDefault")}</span>}
                  {v.order.map((o, j) => (
                    <Badge key={j} className="gap-1 py-1 text-sm">
                      {j + 1}. {sectionLabel(t, slidesFor({ sections: v.sections, order: [o] })[0]?.label ?? v.sections[o]?.type ?? "")}
                      <button type="button" aria-label={t("common.delete")} onClick={() => upd((x) => ({ ...x, order: x.order.filter((_, k) => k !== j) }))}><X className="h-3 w-3" /></button>
                    </Badge>
                  ))}
                </div>
                <div className="flex flex-wrap gap-2">
                  {v.sections.map((s, i) => (
                    <Button key={i} type="button" size="sm" variant="outline" onClick={() => upd((x) => ({ ...x, order: [...x.order, i] }))}>
                      + {sectionLabel(t, slidesFor({ sections: v.sections, order: [i] })[0]?.label ?? s.type)}
                    </Button>
                  ))}
                </div>
              </div>
              <Button type="button" variant="ghost" className="text-destructive" onClick={() => setV(undefined)}>{t("worship.removeVersion")}</Button>
            </div>
          )}
        </div>
        <DialogFooter><Button size="lg" disabled={busy} onClick={save}>{busy ? t("common.saving") : t("common.save")}</Button></DialogFooter>
      </DialogContent>
    </Dialog>
  );
}


function Setlists({ canEdit }: { canEdit: boolean }) {
  const { t, i18n } = useTranslation();
  const qc = useQueryClient();
  const services = useServices();
  const songs = useSongs();
  const [sid, setSid] = useState<string | null>(null);
  const svc = services.data?.find((s) => s.id === sid) ?? null;
  const items = useSetItems(sid);
  const songById = useMemo(() => new Map((songs.data ?? []).map((s) => [s.id, s])), [songs.data]);
  const [pick, setPick] = useState("");
  const [pickLang, setPickLang] = useState<SongLang | "">("");
  const pickSong = pick ? songById.get(pick) : undefined;
  const langsOf = (s?: Song) => SONG_LANGS.filter((l) => s?.versions?.[l]);
  const refresh = () => { qc.invalidateQueries({ queryKey: ["church-setlist", sid] }); qc.invalidateQueries({ queryKey: ["church-services-setlist"] }); };

  async function add() {
    if (!sid || !pickSong) return;
    const language = (pickLang || langsOf(pickSong)[0]) as SongLang;
    const position = (items.data ?? []).reduce((m, x) => Math.max(m, x.position), -1) + 1;
    const { error } = await db.from("church_setlist_items").insert({ service_id: sid, song_id: pickSong.id, language, position });
    if (error) return toast.error(error.message);
    setPick(""); setPickLang(""); refresh();
  }
  async function move(i: number, d: -1 | 1) {
    const list = items.data ?? [];
    const a = list[i], b = list[i + d];
    if (!a || !b) return;
    const r1 = await db.from("church_setlist_items").update({ position: b.position }).eq("id", a.id);
    const r2 = await db.from("church_setlist_items").update({ position: a.position }).eq("id", b.id);
    if (r1.error || r2.error) toast.error((r1.error ?? r2.error).message);
    if (a.position === b.position) await db.from("church_setlist_items").update({ position: b.position + d }).eq("id", a.id);
    refresh();
  }
  async function removeItem(id: string) {
    const { error } = await db.from("church_setlist_items").delete().eq("id", id);
    if (error) return toast.error(error.message);
    refresh();
  }
  async function setReady(ready: boolean) {
    const { error } = await db.rpc("church_set_setlist_ready", { _service: sid, _ready: ready });
    if (error) return toast.error(error.message);
    toast.success(ready ? t("worship.markedReady") : t("worship.markedDraft"));
    refresh();
  }

  return (
    <div className="space-y-4 pt-4">
      <div className="space-y-2">
        <Label>{t("worship.chooseService")}</Label>
        <Select value={sid ?? ""} onValueChange={setSid}>
          <SelectTrigger className="h-12"><SelectValue placeholder={t("worship.chooseService")} /></SelectTrigger>
          <SelectContent>
            {(services.data ?? []).map((s) => <SelectItem key={s.id} value={s.id}>{serviceName(t, s, i18n.language)}{s.setlist_ready ? " ✓" : ""}</SelectItem>)}
          </SelectContent>
        </Select>
        {(services.data ?? []).length === 0 && <p className="text-sm text-muted-foreground">{t("worship.noServices")}</p>}
      </div>

      {svc && (
        <Card>
          <CardHeader className="flex flex-row flex-wrap items-center justify-between gap-2">
            <CardTitle className="text-lg">{t("worship.songOrder")}</CardTitle>
            {svc.setlist_ready ? <Badge className="gap-1"><CheckCircle2 className="h-4 w-4" />{t("worship.ready")}</Badge> : <Badge variant="secondary">{t("worship.draft")}</Badge>}
          </CardHeader>
          <CardContent className="space-y-4">
            {(items.data ?? []).length === 0 ? <p className="text-muted-foreground">{t("worship.emptySetlist")}</p> : (
              <ol className="space-y-2">
                {items.data!.map((it, i) => {
                  const s = songById.get(it.song_id);
                  return (
                    <li key={it.id} className="flex items-center gap-2 rounded-md border p-3">
                      <span className="w-6 text-muted-foreground">{i + 1}.</span>
                      <div className="min-w-0 flex-1">
                        <div className="break-words font-medium">{s?.title ?? "—"}</div>
                        <div className="text-sm text-muted-foreground">{t(`worship.langs.${it.language}`)}</div>
                      </div>
                      {canEdit && (
                        <div className="flex shrink-0 gap-1">
                          <Button size="icon" variant="ghost" disabled={i === 0} aria-label={t("worship.moveUp")} onClick={() => move(i, -1)}><ArrowUp className="h-4 w-4" /></Button>
                          <Button size="icon" variant="ghost" disabled={i === items.data!.length - 1} aria-label={t("worship.moveDown")} onClick={() => move(i, 1)}><ArrowDown className="h-4 w-4" /></Button>
                          <Button size="icon" variant="ghost" aria-label={t("common.delete")} onClick={() => removeItem(it.id)}><Trash2 className="h-4 w-4" /></Button>
                        </div>
                      )}
                    </li>
                  );
                })}
              </ol>
            )}
            {canEdit && (
              <div className="space-y-2 rounded-md bg-muted/40 p-3">
                <Label>{t("worship.addToSetlist")}</Label>
                <div className="grid gap-2 sm:grid-cols-[1fr_160px_auto]">
                  <Select value={pick} onValueChange={(v) => { setPick(v); setPickLang(""); }}>
                    <SelectTrigger className="h-12"><SelectValue placeholder={t("worship.chooseSong")} /></SelectTrigger>
                    <SelectContent>{(songs.data ?? []).filter((s) => langsOf(s).length).map((s) => <SelectItem key={s.id} value={s.id}>{s.title}</SelectItem>)}</SelectContent>
                  </Select>
                  <Select value={pickLang || langsOf(pickSong)[0] || ""} onValueChange={(v) => setPickLang(v as SongLang)} disabled={!pickSong}>
                    <SelectTrigger className="h-12"><SelectValue placeholder={t("worship.language")} /></SelectTrigger>
                    <SelectContent>{langsOf(pickSong).map((l) => <SelectItem key={l} value={l}>{t(`worship.langs.${l}`)}</SelectItem>)}</SelectContent>
                  </Select>
                  <Button className="h-12" disabled={!pickSong} onClick={add}><Plus className="mr-2 h-4 w-4" />{t("worship.add")}</Button>
                </div>
              </div>
            )}
            {canEdit && (svc.setlist_ready
              ? <Button variant="outline" size="lg" onClick={() => setReady(false)}>{t("worship.reopen")}</Button>
              : <Button size="lg" disabled={(items.data ?? []).length === 0} onClick={() => setReady(true)}><CheckCircle2 className="mr-2 h-5 w-5" />{t("worship.markReady")}</Button>)}
          </CardContent>
        </Card>
      )}
    </div>
  );
}
