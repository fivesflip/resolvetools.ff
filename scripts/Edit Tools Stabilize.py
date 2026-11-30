# Edit Tools: stabilises the selected video clips of the current timeline (or the clip under the
# playhead). Lives in Workspace > Scripts > Edit, so it can get a keyboard shortcut.
# Resolve stabilises retimed clips directly; if that fails on a clip with speed, the clip becomes a
# compound clip first and that gets stabilised (like nesting in Premiere).
# Installed by install.sh into ~/Library/Application Support/Blackmagic Design/DaVinci Resolve/Fusion/Scripts/Edit/


def has_speed(item):
    try:
        pct = (item.GetSpeed() or {}).get('Percentage', 100)
        return abs(float(pct) - 100) > 0.01
    except Exception:
        return False


def is_video(item):
    try:
        return item.GetTrackTypeAndIndex()[0] == 'video'
    except Exception:
        return True


def main():
    project = resolve.GetProjectManager().GetCurrentProject()  # noqa: F821 (provided by Resolve)
    timeline = project and project.GetCurrentTimeline()
    if not timeline:
        print('Edit Tools: keine Timeline offen')
        return
    items = [i for i in (timeline.GetSelectedClips() or []) if is_video(i)]
    if not items:
        cur = timeline.GetCurrentVideoItem()
        items = [cur] if cur else []
    if not items:
        print('Edit Tools: keinen Videoclip markiert')
        return
    ok, compound, failed = 0, 0, []
    for item in items:
        name = item.GetName()
        if item.Stabilize():
            ok += 1
            continue
        if has_speed(item):
            c = timeline.CreateCompoundClip([item], {'name': name + ' (stab)'})
            if c and c.Stabilize():
                ok += 1
                compound += 1
                continue
        failed.append(name)
    msg = 'Edit Tools: %d Clip(s) stabilisiert' % ok
    if compound:
        msg += ' (%d als Compound Clip)' % compound
    if failed:
        msg += ', fehlgeschlagen: ' + ', '.join(failed)
    print(msg)


main()
