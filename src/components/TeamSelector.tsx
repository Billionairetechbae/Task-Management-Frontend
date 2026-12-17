import { useEffect, useRef } from "react";
import { Label } from "@/components/ui/label";
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select";
import { useAuth } from "@/contexts/AuthContext";
import { useToast } from "@/hooks/use-toast";
import { useTeamsQuery } from "@/hooks/useCoreQueries";

interface TeamSelectorProps {
  value?: string | null;
  onChange: (teamId: string | null) => void;
  label?: string;
  disabled?: boolean;
}

export default function TeamSelector({ value, onChange, label = "Team", disabled }: TeamSelectorProps) {
  const { activeCompanyId } = useAuth();
  const { toast } = useToast();
  const teamsQuery = useTeamsQuery();
  const teams = teamsQuery.data || [];
  const onChangeRef = useRef(onChange);
  const notifiedError = useRef<string | null>(null);
  onChangeRef.current = onChange;
  const loading = Boolean(activeCompanyId && teamsQuery.isFetching);

  useEffect(() => {
    if (!activeCompanyId || !teamsQuery.isSuccess || !value || !teamsQuery.data) return;
    if (!teamsQuery.data.some((team) => team.id === value)) onChangeRef.current(null);
  }, [activeCompanyId, teamsQuery.data, teamsQuery.isSuccess, value]);

  useEffect(() => {
    if (!activeCompanyId || !teamsQuery.isError) {
      notifiedError.current = null;
      return;
    }
    const errorKey = `${activeCompanyId}:${(teamsQuery.error as Error)?.message || "error"}`;
    if (notifiedError.current === errorKey) return;
    notifiedError.current = errorKey;
    onChangeRef.current(null);
    toast({ title: "Teams unavailable", description: (teamsQuery.error as Error).message, variant: "destructive" });
  }, [activeCompanyId, teamsQuery.error, teamsQuery.isError, toast]);

  return (
    <div className="space-y-1.5">
      <Label>{label}</Label>
      <Select value={value || "none"} onValueChange={(next) => onChange(next === "none" ? null : next)} disabled={disabled || loading || !activeCompanyId}>
        <SelectTrigger><SelectValue placeholder={loading ? "Loading teams..." : "No team"} /></SelectTrigger>
        <SelectContent>
          <SelectItem value="none">No team</SelectItem>
          {teams.map((team) => <SelectItem key={team.id} value={team.id}>{team.name}</SelectItem>)}
        </SelectContent>
      </Select>
      {!loading && activeCompanyId && teams.length === 0 && <p className="text-xs text-muted-foreground">No teams are available in this workspace.</p>}
    </div>
  );
}
