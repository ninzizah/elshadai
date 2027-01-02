import { createFileRoute, Link } from "@tanstack/react-router";
import { useState } from "react";
import { useTranslation } from "react-i18next";
import { useQuery, useQueryClient } from "@tanstack/react-query";
import { CalendarCheck, UserCheck, Vote, Plus, RotateCcw } from "lucide-react";
import { supabase } from "@/integrations/supabase/client";
import { useMe } from "@/hooks/useDepartments";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Badge } from "@/components/ui/badge";
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from "@/components/ui/select";
import {
  Dialog,
  DialogContent,
  DialogHeader,
  DialogTitle,
  DialogFooter,
} from "@/components/ui/dialog";
import { toast } from "sonner";

export const Route = createFileRoute("/_authenticated/cooperative_/governance")({
  head: () => ({
    meta: [
      { title: "Governance & meetings — Elshadai" },
      {
        name: "description",
        content: "Meetings, attendance, quorum, resolutions, votes and officer terms.",
      },
    ],
  }),
  component: CoopGovernancePage,
});

const rpc = (name: string, args: Record<string, unknown>) =>
  (
    supabase.rpc as unknown as (
      n: string,
      a: Record<string, unknown>,
    ) => Promise<{ data: unknown; error: { message: string } | null }>
  )(name, args);

type Member = { id: string; member_number: string; full_name: string; status: string };
type Meeting = {
  id: string;
  title: string;
  meeting_type: string;
  meeting_date: string;
  location: string | null;
  notice_date: string | null;
  quorum_required: number;
  status: string;
  minutes: string | null;
  voided_at: string | null;
  voided_reason: string | null;
};
type Attendance = {
  id: string;
  meeting_id: string;
  member_id: string;
  proxy_for_member_id: string | null;
  created_at: string;
  voided_at: string | null;
};
type Resolution = {
  id: string;
  meeting_id: string;
  title: string;
  kind: string;
  motion: string;
  outcome: string;
  yes_votes: number;
  no_votes: number;
  abstentions: number;
  attendance_count: number;
  minutes_excerpt: string | null;
  voided_at: string | null;
  voided_reason: string | null;
};
type Vote = {
  id: string;
  meeting_id: string;
  resolution_id: string;
  member_id: string;
  choice: string;
};
type OfficerTerm = {
  id: string;
  member_id: string;
  position: string;
  appointed_by_resolution_id: string;
  start_date: string;
  end_date: string | null;
  voided_at: string | null;
  voided_reason: string | null;
};

const emptyMeeting = {
  title: "",
  meeting_type: "general_assembly",
  meeting_date: "",
  location: "",
  notice_date: "",
  quorum_required: "",
};
const emptyMinutes = { minutes: "" };
const emptyResolution = {
  title: "",
  kind: "ordinary",
  motion: "",
  outcome: "passed",
  minutes_excerpt: "",
};
const emptyOfficer = {
  member_id: "",
  position: "chairperson",
  resolution_id: "",
  start_date: "",
  end_date: "",
};

function CoopGovernancePage() {
  const { t } = useTranslation();
  const qc = useQueryClient();
  const { data: me } = useMe();
  const canManage = !!me?.isManager;

  const [meetingForm, setMeetingForm] = useState(emptyMeeting);
  const [selectedMeeting, setSelectedMeeting] = useState("");
  const [minutesForm, setMinutesForm] = useState(emptyMinutes);
  const [resolutionForm, setResolutionForm] = useState(emptyResolution);
  const [voteChoices, setVoteChoices] = useState<Record<string, string>>({});
  const [officerForm, setOfficerForm] = useState(emptyOfficer);
  const [saving, setSaving] = useState(false);
  const [dialog, setDialog] = useState<{
    kind: "cancel_meeting" | "reverse_attendance" | "reverse_resolution" | "end_officer";
    id: string;
  } | null>(null);
  const [reason, setReason] = useState("");

  const members = useQuery({
    queryKey: ["coop-members"],
    queryFn: async () => {
      const { data, error } = await supabase
        .from("coop_members")
        .select("id, member_number, full_name, status")
        .order("member_number");
      if (error) throw error;
      return (data ?? []) as Member[];
    },
  });
  const memberName = (id: string) =>
    (members.data ?? []).find((m) => m.id === id)?.full_name ?? id.slice(0, 8);

  const meetings = useQuery({
    queryKey: ["coop-meetings"],
    queryFn: async () => {
      const { data, error } = await supabase
        .from("coop_meetings")
        .select(
          "id,title,meeting_type,meeting_date,location,notice_date,quorum_required,status,minutes,voided_at,voided_reason",
        )
        .order("meeting_date", { ascending: false })
        .limit(100);
      if (error) throw error;
      return (data ?? []) as Meeting[];
    },
  });

  const attendance = useQuery({
    queryKey: ["coop-meeting-attendance", selectedMeeting],
    enabled: !!selectedMeeting,
    queryFn: async () => {
      const { data, error } = await supabase
        .from("coop_meeting_attendance")
        .select("id,meeting_id,member_id,proxy_for_member_id,created_at,voided_at")
        .eq("meeting_id", selectedMeeting);
      if (error) throw error;
      return (data ?? []) as Attendance[];
    },
  });

  const resolutions = useQuery({
    queryKey: ["coop-resolutions", selectedMeeting],
    enabled: !!selectedMeeting,
    queryFn: async () => {
      const { data, error } = await supabase
        .from("coop_resolutions")
        .select(
          "id,meeting_id,title,kind,motion,outcome,yes_votes,no_votes,abstentions,attendance_count,minutes_excerpt,voided_at,voided_reason",
        )
        .eq("meeting_id", selectedMeeting)
        .order("created_at", { ascending: false });
      if (error) throw error;
      return (data ?? []) as Resolution[];
    },
  });

  const votes = useQuery({
    queryKey: ["coop-resolution-votes", selectedMeeting],
    enabled: !!selectedMeeting,
    queryFn: async () => {
      const { data, error } = await supabase
        .from("coop_resolution_votes")
        .select("id,meeting_id,resolution_id,member_id,choice")
        .eq("meeting_id", selectedMeeting);
      if (error) throw error;
      return (data ?? []) as Vote[];
    },
  });

  const officers = useQuery({
    queryKey: ["coop-officer-terms"],
    queryFn: async () => {
      const { data, error } = await supabase
        .from("coop_officer_terms")
        .select(
          "id,member_id,position,appointed_by_resolution_id,start_date,end_date,voided_at,voided_reason",
        )
        .order("created_at", { ascending: false })
        .limit(100);
      if (error) throw error;
      return (data ?? []) as OfficerTerm[];
    },
  });

  const passedResolutions = useQuery({
    queryKey: ["coop-passed-resolutions"],
    queryFn: async () => {
      const { data, error } = await supabase
        .from("coop_resolutions")
        .select("id,title,meeting_id")
        .is("voided_at", null)
        .eq("outcome", "passed")
        .order("created_at", { ascending: false })
        .limit(100);
      if (error) throw error;
      return (data ?? []) as { id: string; title: string; meeting_id: string }[];
    },
  });

  const invalidate = () => {
    qc.invalidateQueries({ queryKey: ["coop-meetings"] });
    qc.invalidateQueries({ queryKey: ["coop-meeting-attendance"] });
    qc.invalidateQueries({ queryKey: ["coop-resolutions"] });
    qc.invalidateQueries({ queryKey: ["coop-resolution-votes"] });
    qc.invalidateQueries({ queryKey: ["coop-officer-terms"] });
    qc.invalidateQueries({ queryKey: ["coop-passed-resolutions"] });
  };

  const currentMeeting = (meetings.data ?? []).find((m) => m.id === selectedMeeting);
  const activeAttendance = (attendance.data ?? []).filter((a) => !a.voided_at);
  const attendanceMemberIds = new Set(activeAttendance.map((a) => a.member_id));
  const availableMembers = (members.data ?? []).filter(
    (m) => m.status === "active" && !attendanceMemberIds.has(m.id),
  );
  const activeOfficers = (officers.data ?? []).filter((o) => !o.voided_at);

  async function scheduleMeeting() {
    setSaving(true);
    const { error } = await rpc("coop_schedule_meeting", {
      p_title: meetingForm.title.trim(),
      p_meeting_type: meetingForm.meeting_type,
      p_meeting_date: meetingForm.meeting_date || null,
      p_location: meetingForm.location.trim() || null,
      p_notice_date: meetingForm.notice_date || null,
      p_quorum_required: meetingForm.quorum_required ? Number(meetingForm.quorum_required) : null,
    });
    setSaving(false);
    if (error) return toast.error(error.message);
    toast.success(t("cooperative.governancePage.meetingScheduled"));
    setMeetingForm(emptyMeeting);
    invalidate();
  }

  async function checkIn(memberId: string) {
    setSaving(true);
    const { error } = await rpc("coop_record_attendance", {
      p_meeting_id: selectedMeeting,
      p_member_id: memberId,
    });
    setSaving(false);
    if (error) return toast.error(error.message);
    toast.success(t("cooperative.governancePage.attendanceRecorded"));
    invalidate();
  }

  async function finalizeMeeting() {
    setSaving(true);
    const { error } = await rpc("coop_finalize_meeting", {
      p_meeting_id: selectedMeeting,
      p_minutes: minutesForm.minutes.trim(),
    });
    setSaving(false);
    if (error) return toast.error(error.message);
    toast.success(t("cooperative.governancePage.minutesSaved"));
    setMinutesForm(emptyMinutes);
    invalidate();
  }

  async function recordResolution() {
    setSaving(true);
    const votesPayload = activeAttendance
      .map((a) => ({ member_id: a.member_id, choice: voteChoices[a.member_id] }))
      .filter((v) => !!v.choice);
    const { error } = await rpc("coop_record_resolution", {
      p_meeting_id: selectedMeeting,
      p_title: resolutionForm.title.trim(),
      p_kind: resolutionForm.kind,
      p_motion: resolutionForm.motion.trim(),
      p_outcome: resolutionForm.outcome,
      p_votes: votesPayload,
      p_minutes_excerpt: resolutionForm.minutes_excerpt.trim() || null,
    });
    setSaving(false);
    if (error) return toast.error(error.message);
    toast.success(t("cooperative.governancePage.resolutionRecorded"));
    setResolutionForm(emptyResolution);
    setVoteChoices({});
    invalidate();
  }

  async function appointOfficer() {
    setSaving(true);
    const { error } = await rpc("coop_appoint_officer", {
      p_member_id: officerForm.member_id,
      p_position: officerForm.position,
      p_resolution_id: officerForm.resolution_id,
      p_start_date: officerForm.start_date || null,
      p_end_date: officerForm.end_date || null,
    });
    setSaving(false);
    if (error) return toast.error(error.message);
    toast.success(t("cooperative.governancePage.officerAppointed"));
    setOfficerForm(emptyOfficer);
    invalidate();
  }

  async function submitDialog() {
    if (!dialog) return;
    setSaving(true);
    let fn: string;
    let args: Record<string, unknown>;
    if (dialog.kind === "cancel_meeting") {
      fn = "coop_cancel_meeting";
      args = { p_meeting_id: dialog.id, p_reason: reason.trim() };
    } else if (dialog.kind === "reverse_attendance") {
      fn = "coop_reverse_attendance";
      args = { p_attendance_id: dialog.id, p_reason: reason.trim() };
    } else if (dialog.kind === "reverse_resolution") {
      fn = "coop_reverse_resolution";
      args = { p_resolution_id: dialog.id, p_reason: reason.trim() };
    } else {
      fn = "coop_end_officer_term";
      args = {
        p_officer_id: dialog.id,
        p_resolution_id: officerForm.resolution_id,
        p_reason: reason.trim(),
      };
    }
    const { error } = await rpc(fn, args);
    setSaving(false);
    if (error) return toast.error(error.message);
    toast.success(t("cooperative.governancePage.reversed"));
    setDialog(null);
    setReason("");
    invalidate();
  }

  const resolutionTitle = (id: string) =>
    (passedResolutions.data ?? []).find((r) => r.id === id)?.title ?? id.slice(0, 8);

  return (
    <div className="mx-auto w-full max-w-6xl space-y-4 p-4 pb-24">
      <header className="flex flex-wrap items-center justify-between gap-3">
        <div>
          <h1 className="text-2xl font-bold">{t("cooperative.governance")}</h1>
          <p className="text-sm text-muted-foreground">{t("cooperative.governanceDesc")}</p>
        </div>
        <Button asChild variant="outline" size="sm">
          <Link to="/finance">{t("nav.finance")}</Link>
        </Button>
      </header>

      <Card>
        <CardHeader>
          <CardTitle className="flex items-center gap-2 text-base">
            <CalendarCheck className="h-4 w-4" /> {t("cooperative.governancePage.meetings")}
          </CardTitle>
        </CardHeader>
        <CardContent className="space-y-3">
          <div className="grid gap-2 sm:grid-cols-2 lg:grid-cols-3">
            {(meetings.data ?? []).map((m) => (
              <button
                key={m.id}
                type="button"
                onClick={() => setSelectedMeeting(m.id)}
                className={`rounded-lg border p-3 text-left text-sm transition-colors ${
                  selectedMeeting === m.id ? "border-primary bg-accent/50" : "hover:bg-accent/30"
                }`}
              >
                <div className="flex items-center justify-between gap-2">
                  <span className="font-medium">{m.title}</span>
                  <Badge variant={m.voided_at ? "secondary" : "default"} className="text-[10px]">
                    {m.voided_at
                      ? t("cooperative.governancePage.cancelled")
                      : t(`cooperative.governancePage.status.${m.status}`)}
                  </Badge>
                </div>
                <p className="text-xs text-muted-foreground">
                  {m.meeting_date} · {t(`cooperative.governancePage.type.${m.meeting_type}`)} ·{" "}
                  {t("cooperative.governancePage.quorum")}: {m.quorum_required}
                </p>
              </button>
            ))}
          </div>
          {canManage && (
            <div className="grid gap-2 sm:grid-cols-3 lg:grid-cols-6">
              <div className="space-y-1">
                <Label>{t("cooperative.governancePage.title")}</Label>
                <Input
                  value={meetingForm.title}
                  onChange={(e) => setMeetingForm({ ...meetingForm, title: e.target.value })}
                />
              </div>
              <div className="space-y-1">
                <Label>{t("cooperative.governancePage.meetingType")}</Label>
                <Select
                  value={meetingForm.meeting_type}
                  onValueChange={(v) => setMeetingForm({ ...meetingForm, meeting_type: v })}
                >
                  <SelectTrigger>
                    <SelectValue />
                  </SelectTrigger>
                  <SelectContent>
                    <SelectItem value="general_assembly">
                      {t("cooperative.governancePage.type.general_assembly")}
                    </SelectItem>
                    <SelectItem value="board">
                      {t("cooperative.governancePage.type.board")}
                    </SelectItem>
                    <SelectItem value="committee">
                      {t("cooperative.governancePage.type.committee")}
                    </SelectItem>
                  </SelectContent>
                </Select>
              </div>
              <div className="space-y-1">
                <Label>{t("cooperative.agriPage.date")}</Label>
                <Input
                  type="date"
                  value={meetingForm.meeting_date}
                  onChange={(e) => setMeetingForm({ ...meetingForm, meeting_date: e.target.value })}
                />
              </div>
              <div className="space-y-1">
                <Label>{t("cooperative.governancePage.quorum")}</Label>
                <Input
                  type="number"
                  min="1"
                  step="1"
                  value={meetingForm.quorum_required}
                  onChange={(e) =>
                    setMeetingForm({ ...meetingForm, quorum_required: e.target.value })
                  }
                />
              </div>
              <div className="space-y-1">
                <Label>{t("cooperative.governancePage.location")}</Label>
                <Input
                  value={meetingForm.location}
                  onChange={(e) => setMeetingForm({ ...meetingForm, location: e.target.value })}
                />
              </div>
              <div className="flex items-end">
                <Button onClick={scheduleMeeting} disabled={saving} className="gap-1 w-full">
                  <Plus className="h-4 w-4" /> {t("cooperative.governancePage.schedule")}
                </Button>
              </div>
            </div>
          )}
        </CardContent>
      </Card>

      {currentMeeting && (
        <>
          <Card>
            <CardHeader>
              <CardTitle className="text-base">
                {currentMeeting.title} — {t("cooperative.governancePage.details")}
              </CardTitle>
            </CardHeader>
            <CardContent className="space-y-3 text-sm">
              <p className="text-muted-foreground">
                {t("cooperative.governancePage.quorum")}: {currentMeeting.quorum_required} ·{" "}
                {t("cooperative.governancePage.attended")}: {activeAttendance.length} ·{" "}
                {t(`cooperative.governancePage.status.${currentMeeting.status}`)}
              </p>
              {currentMeeting.minutes && (
                <p className="whitespace-pre-wrap">{currentMeeting.minutes}</p>
              )}
              {canManage && !currentMeeting.voided_at && currentMeeting.status === "planned" && (
                <div className="flex flex-wrap items-end gap-2">
                  <div className="flex-1 space-y-1">
                    <Label>{t("cooperative.governancePage.minutes")}</Label>
                    <Input
                      value={minutesForm.minutes}
                      onChange={(e) => setMinutesForm({ ...minutesForm, minutes: e.target.value })}
                    />
                  </div>
                  <Button onClick={finalizeMeeting} disabled={saving}>
                    {t("cooperative.governancePage.finalize")}
                  </Button>
                  <Button
                    variant="outline"
                    onClick={() => {
                      setDialog({ kind: "cancel_meeting", id: currentMeeting.id });
                      setReason("");
                    }}
                  >
                    {t("cooperative.governancePage.cancelMeeting")}
                  </Button>
                </div>
              )}
            </CardContent>
          </Card>

          <div className="grid gap-4 lg:grid-cols-2">
            <Card>
              <CardHeader>
                <CardTitle className="flex items-center gap-2 text-base">
                  <UserCheck className="h-4 w-4" /> {t("cooperative.governancePage.attendance")}
                </CardTitle>
              </CardHeader>
              <CardContent className="space-y-3">
                {(attendance.data ?? []).map((a) => (
                  <div
                    key={a.id}
                    className="flex items-center justify-between gap-2 border-t pt-2 text-sm"
                  >
                    <span>
                      {memberName(a.member_id)}
                      {a.proxy_for_member_id && (
                        <span className="text-xs text-muted-foreground">
                          {" "}
                          ({t("cooperative.governancePage.proxyFor")}:{" "}
                          {memberName(a.proxy_for_member_id)})
                        </span>
                      )}
                    </span>
                    <div className="flex items-center gap-2">
                      {a.voided_at ? (
                        <Badge variant="secondary" title={a.voided_at ?? ""}>
                          {t("cooperative.sharesPage.reversed")}
                        </Badge>
                      ) : (
                        <>
                          <Badge>{t("cooperative.governancePage.present")}</Badge>
                          {canManage && (
                            <Button
                              variant="ghost"
                              size="sm"
                              className="gap-1"
                              onClick={() => {
                                setDialog({ kind: "reverse_attendance", id: a.id });
                                setReason("");
                              }}
                            >
                              <RotateCcw className="h-3 w-3" />
                              {t("cooperative.sharesPage.reverse")}
                            </Button>
                          )}
                        </>
                      )}
                    </div>
                  </div>
                ))}
                {canManage && !currentMeeting.voided_at && availableMembers.length > 0 && (
                  <div className="space-y-1">
                    <Label>{t("cooperative.governancePage.checkIn")}</Label>
                    <Select onValueChange={(v) => checkIn(v)}>
                      <SelectTrigger>
                        <SelectValue placeholder={t("cooperative.governancePage.selectMember")} />
                      </SelectTrigger>
                      <SelectContent>
                        {availableMembers.map((m) => (
                          <SelectItem key={m.id} value={m.id}>
                            {m.member_number} — {m.full_name}
                          </SelectItem>
                        ))}
                      </SelectContent>
                    </Select>
                  </div>
                )}
              </CardContent>
            </Card>

            <Card>
              <CardHeader>
                <CardTitle className="flex items-center gap-2 text-base">
                  <Vote className="h-4 w-4" /> {t("cooperative.governancePage.recordResolution")}
                </CardTitle>
              </CardHeader>
              <CardContent className="space-y-3">
                {currentMeeting.status !== "held" ? (
                  <p className="text-sm text-muted-foreground">
                    {t("cooperative.governancePage.needHeldMeeting")}
                  </p>
                ) : (
                  <>
                    <div className="grid gap-3 sm:grid-cols-2">
                      <div className="space-y-1">
                        <Label>{t("cooperative.governancePage.title")}</Label>
                        <Input
                          value={resolutionForm.title}
                          onChange={(e) =>
                            setResolutionForm({ ...resolutionForm, title: e.target.value })
                          }
                        />
                      </div>
                      <div className="space-y-1">
                        <Label>{t("cooperative.governancePage.resolutionKind")}</Label>
                        <Select
                          value={resolutionForm.kind}
                          onValueChange={(v) => setResolutionForm({ ...resolutionForm, kind: v })}
                        >
                          <SelectTrigger>
                            <SelectValue />
                          </SelectTrigger>
                          <SelectContent>
                            <SelectItem value="ordinary">
                              {t("cooperative.governancePage.kind.ordinary")}
                            </SelectItem>
                            <SelectItem value="special">
                              {t("cooperative.governancePage.kind.special")}
                            </SelectItem>
                            <SelectItem value="election">
                              {t("cooperative.governancePage.kind.election")}
                            </SelectItem>
                            <SelectItem value="financial">
                              {t("cooperative.governancePage.kind.financial")}
                            </SelectItem>
                          </SelectContent>
                        </Select>
                      </div>
                      <div className="space-y-1">
                        <Label>{t("cooperative.governancePage.outcomeLabel")}</Label>
                        <Select
                          value={resolutionForm.outcome}
                          onValueChange={(v) =>
                            setResolutionForm({ ...resolutionForm, outcome: v })
                          }
                        >
                          <SelectTrigger>
                            <SelectValue />
                          </SelectTrigger>
                          <SelectContent>
                            <SelectItem value="passed">
                              {t("cooperative.governancePage.outcome.passed")}
                            </SelectItem>
                            <SelectItem value="rejected">
                              {t("cooperative.governancePage.outcome.rejected")}
                            </SelectItem>
                            <SelectItem value="deferred">
                              {t("cooperative.governancePage.outcome.deferred")}
                            </SelectItem>
                          </SelectContent>
                        </Select>
                      </div>
                      <div className="space-y-1">
                        <Label>{t("cooperative.governancePage.minutesExcerpt")}</Label>
                        <Input
                          value={resolutionForm.minutes_excerpt}
                          onChange={(e) =>
                            setResolutionForm({
                              ...resolutionForm,
                              minutes_excerpt: e.target.value,
                            })
                          }
                        />
                      </div>
                    </div>
                    <div className="space-y-1">
                      <Label>{t("cooperative.governancePage.motion")}</Label>
                      <Input
                        value={resolutionForm.motion}
                        onChange={(e) =>
                          setResolutionForm({ ...resolutionForm, motion: e.target.value })
                        }
                      />
                    </div>
                    <div className="space-y-2">
                      <Label>{t("cooperative.governancePage.votes")}</Label>
                      {activeAttendance.map((a) => (
                        <div key={a.id} className="flex items-center justify-between gap-2">
                          <span className="text-sm">{memberName(a.member_id)}</span>
                          <Select
                            value={voteChoices[a.member_id] ?? ""}
                            onValueChange={(v) =>
                              setVoteChoices({ ...voteChoices, [a.member_id]: v })
                            }
                          >
                            <SelectTrigger className="w-40">
                              <SelectValue placeholder={t("cooperative.governancePage.noVote")} />
                            </SelectTrigger>
                            <SelectContent>
                              <SelectItem value="yes">
                                {t("cooperative.governancePage.vote.yes")}
                              </SelectItem>
                              <SelectItem value="no">
                                {t("cooperative.governancePage.vote.no")}
                              </SelectItem>
                              <SelectItem value="abstain">
                                {t("cooperative.governancePage.vote.abstain")}
                              </SelectItem>
                            </SelectContent>
                          </Select>
                        </div>
                      ))}
                    </div>
                    {canManage && (
                      <Button onClick={recordResolution} disabled={saving} className="gap-1">
                        <Plus className="h-4 w-4" />
                        {t("cooperative.governancePage.recordResolution")}
                      </Button>
                    )}
                  </>
                )}
              </CardContent>
            </Card>
          </div>

          <Card>
            <CardHeader>
              <CardTitle className="text-base">
                {t("cooperative.governancePage.resolutions")}
              </CardTitle>
            </CardHeader>
            <CardContent className="overflow-x-auto">
              {(resolutions.data ?? []).length === 0 ? (
                <p className="text-sm text-muted-foreground">{t("common.empty")}</p>
              ) : (
                <table className="w-full text-sm">
                  <thead className="text-left text-xs text-muted-foreground">
                    <tr>
                      <th className="p-2">{t("cooperative.governancePage.title")}</th>
                      <th className="p-2">{t("cooperative.governancePage.outcomeLabel")}</th>
                      <th className="p-2 text-right">{t("cooperative.governancePage.votes")}</th>
                      <th className="p-2">{t("cooperative.sharesPage.status")}</th>
                      {canManage && <th className="p-2" />}
                    </tr>
                  </thead>
                  <tbody>
                    {(resolutions.data ?? []).map((r) => (
                      <tr key={r.id} className="border-t">
                        <td className="p-2">
                          <div className="font-medium">{r.title}</div>
                          <div className="text-xs text-muted-foreground">
                            {t(`cooperative.governancePage.kind.${r.kind}`)} — {r.motion}
                          </div>
                        </td>
                        <td className="p-2 whitespace-nowrap">
                          {t(`cooperative.governancePage.outcome.${r.outcome}`)}
                        </td>
                        <td className="p-2 text-right whitespace-nowrap">
                          {r.yes_votes} / {r.no_votes} / {r.abstentions}
                        </td>
                        <td className="p-2">
                          {r.voided_at ? (
                            <Badge variant="secondary" title={r.voided_reason ?? ""}>
                              {t("cooperative.sharesPage.reversed")}
                            </Badge>
                          ) : (
                            <Badge>{t("cooperative.sharesPage.active")}</Badge>
                          )}
                        </td>
                        {canManage && (
                          <td className="p-2">
                            {!r.voided_at && (
                              <Button
                                variant="ghost"
                                size="sm"
                                className="gap-1"
                                onClick={() => {
                                  setDialog({ kind: "reverse_resolution", id: r.id });
                                  setReason("");
                                }}
                              >
                                <RotateCcw className="h-3 w-3" />
                                {t("cooperative.sharesPage.reverse")}
                              </Button>
                            )}
                          </td>
                        )}
                      </tr>
                    ))}
                  </tbody>
                </table>
              )}
            </CardContent>
          </Card>
        </>
      )}

      <div className="grid gap-4 lg:grid-cols-2">
        <Card>
          <CardHeader>
            <CardTitle className="text-base">
              {t("cooperative.governancePage.appointOfficer")}
            </CardTitle>
          </CardHeader>
          <CardContent className="space-y-3">
            <div className="grid gap-3 sm:grid-cols-2">
              <div className="space-y-1">
                <Label>{t("cooperative.sharesPage.member")}</Label>
                <Select
                  value={officerForm.member_id}
                  onValueChange={(v) => setOfficerForm({ ...officerForm, member_id: v })}
                >
                  <SelectTrigger>
                    <SelectValue placeholder={t("cooperative.governancePage.selectMember")} />
                  </SelectTrigger>
                  <SelectContent>
                    {(members.data ?? [])
                      .filter((m) => m.status === "active")
                      .map((m) => (
                        <SelectItem key={m.id} value={m.id}>
                          {m.member_number} — {m.full_name}
                        </SelectItem>
                      ))}
                  </SelectContent>
                </Select>
              </div>
              <div className="space-y-1">
                <Label>{t("cooperative.governancePage.positionLabel")}</Label>
                <Select
                  value={officerForm.position}
                  onValueChange={(v) => setOfficerForm({ ...officerForm, position: v })}
                >
                  <SelectTrigger>
                    <SelectValue />
                  </SelectTrigger>
                  <SelectContent>
                    <SelectItem value="chairperson">
                      {t("cooperative.governancePage.position.chairperson")}
                    </SelectItem>
                    <SelectItem value="treasurer">
                      {t("cooperative.governancePage.position.treasurer")}
                    </SelectItem>
                    <SelectItem value="secretary">
                      {t("cooperative.governancePage.position.secretary")}
                    </SelectItem>
                    <SelectItem value="committee_member">
                      {t("cooperative.governancePage.position.committee_member")}
                    </SelectItem>
                  </SelectContent>
                </Select>
              </div>
              <div className="space-y-1 sm:col-span-2">
                <Label>{t("cooperative.governancePage.passedResolution")}</Label>
                <Select
                  value={officerForm.resolution_id}
                  onValueChange={(v) => setOfficerForm({ ...officerForm, resolution_id: v })}
                >
                  <SelectTrigger>
                    <SelectValue placeholder={t("cooperative.governancePage.selectResolution")} />
                  </SelectTrigger>
                  <SelectContent>
                    {(passedResolutions.data ?? []).map((r) => (
                      <SelectItem key={r.id} value={r.id}>
                        {r.title}
                      </SelectItem>
                    ))}
                  </SelectContent>
                </Select>
              </div>
              <div className="space-y-1">
                <Label>{t("cooperative.governancePage.startDate")}</Label>
                <Input
                  type="date"
                  value={officerForm.start_date}
                  onChange={(e) => setOfficerForm({ ...officerForm, start_date: e.target.value })}
                />
              </div>
              <div className="space-y-1">
                <Label>{t("cooperative.governancePage.endDate")}</Label>
                <Input
                  type="date"
                  value={officerForm.end_date}
                  onChange={(e) => setOfficerForm({ ...officerForm, end_date: e.target.value })}
                />
              </div>
            </div>
            {canManage && (
              <Button onClick={appointOfficer} disabled={saving} className="gap-1">
                <Plus className="h-4 w-4" /> {t("cooperative.governancePage.appointOfficer")}
              </Button>
            )}
          </CardContent>
        </Card>

        <Card>
          <CardHeader>
            <CardTitle className="text-base">
              {t("cooperative.governancePage.officerTerms")}
            </CardTitle>
          </CardHeader>
          <CardContent className="overflow-x-auto">
            {activeOfficers.length === 0 ? (
              <p className="text-sm text-muted-foreground">{t("common.empty")}</p>
            ) : (
              <table className="w-full text-sm">
                <thead className="text-left text-xs text-muted-foreground">
                  <tr>
                    <th className="p-2">{t("cooperative.governancePage.positionLabel")}</th>
                    <th className="p-2">{t("cooperative.sharesPage.member")}</th>
                    <th className="p-2">{t("cooperative.governancePage.startDate")}</th>
                    <th className="p-2">{t("cooperative.governancePage.passedResolution")}</th>
                    {canManage && <th className="p-2" />}
                  </tr>
                </thead>
                <tbody>
                  {activeOfficers.map((o) => (
                    <tr key={o.id} className="border-t">
                      <td className="p-2 whitespace-nowrap">
                        {t(`cooperative.governancePage.position.${o.position}`)}
                      </td>
                      <td className="p-2 whitespace-nowrap">{memberName(o.member_id)}</td>
                      <td className="p-2 whitespace-nowrap">{o.start_date}</td>
                      <td className="p-2">{resolutionTitle(o.appointed_by_resolution_id)}</td>
                      {canManage && (
                        <td className="p-2">
                          <Button
                            variant="ghost"
                            size="sm"
                            className="gap-1"
                            onClick={() => {
                              setDialog({ kind: "end_officer", id: o.id });
                              setReason("");
                            }}
                          >
                            <RotateCcw className="h-3 w-3" />
                            {t("cooperative.governancePage.endTerm")}
                          </Button>
                        </td>
                      )}
                    </tr>
                  ))}
                </tbody>
              </table>
            )}
          </CardContent>
        </Card>
      </div>

      <Dialog open={!!dialog} onOpenChange={(o) => !o && setDialog(null)}>
        <DialogContent>
          <DialogHeader>
            <DialogTitle>
              {dialog?.kind === "end_officer"
                ? t("cooperative.governancePage.endTerm")
                : t("cooperative.sharesPage.reverseTitle")}
            </DialogTitle>
          </DialogHeader>
          <div className="space-y-3">
            <div className="space-y-1">
              <Label>{t("cooperative.sharesPage.reason")}</Label>
              <Input value={reason} onChange={(e) => setReason(e.target.value)} />
            </div>
            {dialog?.kind === "end_officer" && (
              <div className="space-y-1">
                <Label>{t("cooperative.governancePage.passedResolution")}</Label>
                <Select
                  value={officerForm.resolution_id}
                  onValueChange={(v) => setOfficerForm({ ...officerForm, resolution_id: v })}
                >
                  <SelectTrigger>
                    <SelectValue placeholder={t("cooperative.governancePage.selectResolution")} />
                  </SelectTrigger>
                  <SelectContent>
                    {(passedResolutions.data ?? []).map((r) => (
                      <SelectItem key={r.id} value={r.id}>
                        {r.title}
                      </SelectItem>
                    ))}
                  </SelectContent>
                </Select>
              </div>
            )}
          </div>
          <DialogFooter>
            <Button variant="outline" onClick={() => setDialog(null)}>
              {t("common.cancel")}
            </Button>
            <Button onClick={submitDialog} disabled={saving || !reason.trim()}>
              {dialog?.kind === "end_officer"
                ? t("cooperative.governancePage.endTerm")
                : t("cooperative.sharesPage.reverse")}
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>
    </div>
  );
}
