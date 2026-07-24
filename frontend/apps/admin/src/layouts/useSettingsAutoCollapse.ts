import { useEffect, useRef } from "react";
import { useLocation } from "react-router";
import { useSidebar } from "@sethu/ui-web";

import { isSettingsSurface } from "../routes/routes.constants";

/**
 * Collapses the primary rail to icons on entry to a Settings screen and RESTORES the pre-entry
 * state on the way out — so a settings visit never silently discards a rail the operator had
 * deliberately collapsed (or expanded) elsewhere. Only the enter/leave transition drives it, so a
 * manual Cmd/Ctrl+B inside settings is respected. `SidebarProvider.defaultOpen` seeds the first
 * paint; a first paint that lands in settings is treated as a collapse this hook owns, so leaving
 * it expands the rail rather than stranding it collapsed.
 */
export function useSettingsAutoCollapse() {
  const { pathname } = useLocation();
  const { open, setOpen } = useSidebar();
  const inSettings = isSettingsSurface(pathname);

  const wasInSettings = useRef(inSettings);
  // True while THIS hook holds the rail collapsed for a settings visit — so leaving restores only a
  // collapse it caused, never one the operator set themselves on another screen.
  const collapsedForSettings = useRef(inSettings);
  const restoreOpen = useRef(true);

  useEffect(() => {
    if (inSettings === wasInSettings.current) return;
    wasInSettings.current = inSettings;

    if (inSettings) {
      restoreOpen.current = open;
      collapsedForSettings.current = true;
      setOpen(false);
    } else if (collapsedForSettings.current) {
      collapsedForSettings.current = false;
      setOpen(restoreOpen.current);
    }
  }, [inSettings, open, setOpen]);
}
