import type { BandWorkspace } from "@shared/bandWorkspace";
import { CustomPopoverDropdown } from "@/components/CustomPopoverDropdown";

interface BandWorkspaceSwitcherProps {
  workspaces: BandWorkspace[];
  activeBandId: number;
  onChange: (bandId: number) => void;
  disabled?: boolean;
}

export function BandWorkspaceSwitcher({
  workspaces,
  activeBandId,
  onChange,
  disabled = false,
}: BandWorkspaceSwitcherProps) {
  if (workspaces.length <= 1) return null;

  return (
    <div className="flex min-w-0 items-center gap-2 rounded-xl border border-amber-200 bg-white/80 px-3 py-2 text-sm text-gray-700 shadow-sm">
      <span className="shrink-0 font-medium">目前樂隊</span>
      <CustomPopoverDropdown
        ariaLabel="切換樂隊工作區"
        value={String(activeBandId)}
        onValueChange={value => onChange(Number(value))}
        options={workspaces.map(workspace => ({ value: String(workspace.id), label: workspace.name }))}
        disabled={disabled}
        searchable={workspaces.length >= 8}
        buttonClassName="min-h-8 border-0 bg-transparent px-1 py-1 font-semibold shadow-none focus:ring-1"
      />
    </div>
  );
}
