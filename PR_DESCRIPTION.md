# PR: Fix Session Linking, Event Isolation, and Zone Creation Race Condition

## Summary

This PR fixes critical session linking issues where events were being misrouted between Claude Code sessions, adds proper event isolation so only vibecraft-managed sessions appear in the interface, and fixes a race condition in zone creation that caused false "not responding" errors and incorrect zone placement.

## Problems Fixed

### 1. Session Cross-Contamination
**Issue:** When multiple Claude Code sessions shared the same working directory, vibecraft would misroute events (cancels, prompts, status updates) to the wrong sessions.

**Root Causes:**
- Cancel button used legacy `/cancel` endpoint (hardcoded to default tmux session)
- Auto-linking matched sessions by `cwd` alone, causing cross-contamination
- External sessions (not spawned by vibecraft) were being auto-linked
- Multiple Claude instances could hijack each other's session links

### 2. External Session Pollution
**Issue:** Claude Code sessions not spawned by vibecraft (e.g., raw terminal, regular tmux) would appear in the vibecraft interface and potentially interfere with managed sessions.

### 3. Zone Creation Race Condition
**Issue:** When creating a new session, users would see a "zone not responding" error even though the zone was created successfully. Additionally, zones would sometimes be placed at incorrect positions (spiral default instead of clicked location).

**Root Cause:** Race condition between `onSessions` handler and `getOrCreateSession`:
1. User clicks cell → pending zone created with hint position
2. Server creates session → broadcasts to client
3. Server auto-links Claude session → broadcasts update
4. `onSessions` handler receives update and creates zone BEFORE `getOrCreateSession` runs
5. `onSessions` wasn't cleaning up pending zones or using click position hints
6. 10-second timeout fires → false "not responding" error

## Changes Made

### Hook Script (`hooks/vibecraft-hook.sh`)

**Added `tmuxSession` field to all events:**
- Captures the tmux session name for definitive session matching
- Included in all event type payloads (pre_tool_use, post_tool_use, stop, etc.)

**Added event filtering (two-stage):**
```bash
# Stage 1: Exit if not inside tmux at all
if [[ -z "$TMUX" ]]; then
  exit 0
fi

# Stage 2: Exit if not a vibecraft-managed session
if [[ ! "$tmux_session" =~ ^vibecraft- ]]; then
  exit 0
fi
```

This ensures only vibecraft-spawned sessions generate events.

### Server (`server/index.ts`)

**Added `TMUX_CMD_PATH`:**
- Minimal PATH for tmux command strings
- Fixes issues with very long PATH on WSL

**Improved auto-linking logic:**
```typescript
const isVibecraftSession = event.tmuxSession?.startsWith('vibecraft-') ?? false

if (!managedSession && isVibecraftSession) {
  // First, try definitive match by tmuxSession (most reliable)
  // Fallback: match by cwd (heuristic)
  // Guard: Don't overwrite if already linked to different session
}
```

**Session hijacking prevention:**
- Won't overwrite existing `claudeSessionId` if already linked to a different session
- Logs when auto-link is ignored due to existing link

### Types (`shared/types.ts`)

**Added to `BaseEvent` interface:**
```typescript
tmuxSession?: string  // tmux session name for definitive matching
```

### Frontend (`src/api/SessionAPI.ts`, `src/main.ts`, `src/ui/KeyboardShortcuts.ts`)

**Session-specific cancel endpoint:**
- Added `cancelSession(sessionId)` method to SessionAPI
- Updated `interruptSession()` to accept `sessionId` parameter
- Cancel button now uses `/sessions/{id}/cancel` instead of legacy `/cancel`
- Keyboard shortcut (Ctrl+C) passes session ID correctly

**Fixed zone creation race condition in `onSessions` handler:**
- Now checks `pendingZoneHints` for click position when creating zones
- Properly cleans up pending zones after real zone is created
- Clears timeout to prevent false "not responding" errors

## Files Modified

| File | Changes |
|------|---------|
| `hooks/vibecraft-hook.sh` | +33 lines: tmuxSession capture, two-stage event filtering |
| `server/index.ts` | +66/-3 lines: TMUX_CMD_PATH, improved auto-link with guards |
| `shared/types.ts` | +2 lines: tmuxSession field in BaseEvent |
| `src/api/SessionAPI.ts` | +15 lines: cancelSession() method |
| `src/main.ts` | Zone creation race fix, session-specific cancel, removed CANCEL_URL |
| `src/ui/KeyboardShortcuts.ts` | +4/-2 lines: updated onInterruptSession signature |

## Testing

### Verified Scenarios
- [x] External Claude sessions (raw terminal) do not appear in vibecraft
- [x] External Claude sessions (regular tmux) do not appear in vibecraft
- [x] Vibecraft-spawned sessions appear and link correctly
- [x] Cancel sends to correct session when multiple sessions exist
- [x] Session linking uses tmuxSession as primary match method
- [x] Existing session links are not overwritten by new sessions
- [x] Zone creation no longer shows false "not responding" error
- [x] Zones are placed at clicked position, not spiral default

### How to Test
1. Start vibecraft server
2. Open vibecraft in browser
3. Start a Claude Code session outside of vibecraft (raw terminal)
4. Verify: No events appear in vibecraft from external session
5. Click on a specific hex cell and create a new session
6. Verify: Zone appears at clicked location without "not responding" error
7. Create second session at different location
8. Verify: Both zones at correct positions, cancel/prompts route correctly

## Backwards Compatibility

- Events from vibecraft-managed sessions work as before
- Legacy `/cancel` endpoint still exists for backwards compatibility
- `tmuxSession` field is optional in types (existing events without it still work)

## Notes

- The `vibecraft-` prefix on tmux session names is how we identify vibecraft-managed sessions
- The two-stage filter in the hook (check $TMUX, then check session name) handles edge cases where `tmux display-message` returns values even when not inside tmux
- The `onSessions` handler now mirrors the pending zone cleanup logic from `getOrCreateSession` to handle the race condition where server broadcasts arrive before events
