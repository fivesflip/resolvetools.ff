-- Edit Tools Autostart, logic part. Loaded by the Autostart app every few seconds (run script), so
-- changes here need no rebuild of the app and keep its Accessibility permission.
-- Parameter: PID of the Resolve process already handled. Returns the (new) handled PID.
-- Opens Workspace > Workflow Integrations > Edit Tools once per Resolve launch, as soon as Resolve
-- has a project open; if the user closes the plugin, it stays closed until Resolve restarts.

on run argv
	set doneForPid to item 1 of argv
	set resolvePid to do shell script "pgrep -x Resolve || true"
	if resolvePid is "" then return ""
	if resolvePid is doneForPid then return doneForPid
	-- [.] keeps the pattern from matching this shell command itself
	set pattern to "plugin-id=com[.]fivesflip[.]resolvetools"
	if (do shell script "pgrep -f '" & pattern & "' || true") is not "" then return resolvePid
	-- Resolve only exposes its menu bar while it is the frontmost app (which it is right after launch)
	set front to do shell script "lsappinfo info -only name \"$(lsappinfo front)\" || true"
	if front does not contain "DaVinci Resolve" then return doneForPid
	try
		set clicked to openPlugin()
	on error msg
		logLine("Fehler: " & msg)
		return doneForPid
	end try
	if clicked then
		delay 3
		if (do shell script "pgrep -f '" & pattern & "' || true") is not "" then
			logLine("Edit Tools geöffnet (Resolve " & resolvePid & ")")
			return resolvePid
		end if
		logLine("Menü geklickt, Plugin aber nicht gestartet")
	end if
	return doneForPid
end run

on logLine(msg)
	do shell script "mkdir -p ~/Library/Logs/EditTools && echo \"$(date '+%F %T') " & quoted form of msg & "\" >> ~/Library/Logs/EditTools/autostart.log"
end logLine

-- Finds the menu item "Workflow Integrations" (any UI language: it contains "Workflow") and
-- clicks its entry "Edit Tools". False while Resolve isn't ready (no project, item disabled).
on openPlugin()
	tell application "System Events"
		set procs to (every process whose bundle identifier is "com.blackmagic-design.DaVinciResolve")
		if procs is {} then return false
		set p to item 1 of procs
		repeat with mb in (menu bar items of menu bar 1 of p)
			try
				repeat with mi in (menu items of menu 1 of mb)
					set n to name of mi
					if n is not missing value and n contains "Workflow" then
						try
							set target to menu item "Edit Tools" of menu 1 of mi
							if enabled of target then
								click target
								return true
							end if
						end try
						my logLine("Menüpunkt Edit Tools fehlt oder ist ausgegraut")
						return false
					end if
				end repeat
			end try
		end repeat
	end tell
	return false
end openPlugin
