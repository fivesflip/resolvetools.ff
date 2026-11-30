-- Edit Tools Autostart: opens the Edit Tools plugin once per DaVinci Resolve launch.
-- Resolve can't start Workflow Integration plugins by itself, and a plugin started from outside
-- can't connect to Resolve, so this stay-open app clicks the menu item for it.
-- Needs the Accessibility permission. Kept minimal on purpose: the logic lives in
-- autostart-core.applescript next to the plugin, so updates don't change this app (and macOS keeps
-- its permission). Built and installed by tools/autostart.sh; runs without a Dock icon.

property corePath : "/Library/Application Support/Blackmagic Design/DaVinci Resolve/Workflow Integration Plugins/com.fivesflip.resolvetools/tools/autostart-core.applescript"
property doneForPid : ""

on run
	set doneForPid to ""
end run

on idle
	try
		set doneForPid to (run script (POSIX file corePath) with parameters {doneForPid})
	end try
	return 5
end idle
