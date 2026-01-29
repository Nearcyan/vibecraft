#!/bin/bash
# Vibecraft Hook - Captures Claude Code events for 3D visualization
#
# This script is called by Claude Code hooks and:
# 1. Reads the hook input from stdin
# 2. Transforms it into our event format
# 3. Appends to the events JSONL file
# 4. Optionally notifies the WebSocket server
#
# Installed to: ~/.vibecraft/hooks/vibecraft-hook.sh
# Run `npx vibecraft setup` to install/update this hook.

set -e

# =============================================================================
# Cross-Platform PATH Setup
# Hooks may run with a minimal PATH. Add common tool locations defensively.
# =============================================================================

KNOWN_PATHS=(
  "/opt/homebrew/bin"      # macOS Apple Silicon Homebrew
  "/usr/local/bin"         # macOS Intel Homebrew / Linux local
  "$HOME/.local/bin"       # User local bin
  "/usr/bin"               # System binaries
  "/bin"                   # Core binaries
)

for dir in "${KNOWN_PATHS[@]}"; do
  [ -d "$dir" ] && export PATH="$dir:$PATH"
done

# =============================================================================
# Tool Discovery
# Find required tools, searching known locations if not in PATH
# =============================================================================

find_tool() {
  local name="$1"

  # Check PATH first
  local found=$(command -v "$name" 2>/dev/null)
  if [ -n "$found" ]; then
    echo "$found"
    return 0
  fi

  # Check known locations
  for dir in "${KNOWN_PATHS[@]}"; do
    if [ -x "$dir/$name" ]; then
      echo "$dir/$name"
      return 0
    fi
  done

  return 1
}

# Find required tools
JQ=$(find_tool "jq") || {
  echo "vibecraft-hook: ERROR - jq not found. Install it:" >&2
  echo "  macOS: brew install jq" >&2
  echo "  Linux: apt install jq (or yum install jq)" >&2
  exit 1
}

CURL=$(find_tool "curl") || {
  # curl is optional - just disable notifications if not found
  CURL=""
}

# =============================================================================
# Configuration
# =============================================================================

# IMPORTANT: Use ~/.vibecraft/ as the data directory to ensure consistent
# location regardless of how vibecraft was installed (npx, global npm, local dev).
VIBECRAFT_DATA_DIR="${VIBECRAFT_DATA_DIR:-$HOME/.vibecraft/data}"
EVENTS_FILE="${VIBECRAFT_EVENTS_FILE:-$VIBECRAFT_DATA_DIR/events.jsonl}"
WS_NOTIFY_URL="${VIBECRAFT_WS_NOTIFY:-http://localhost:4003/event}"
ENABLE_WS_NOTIFY="${VIBECRAFT_ENABLE_WS_NOTIFY:-true}"

# Ensure data directory exists
mkdir -p "$(dirname "$EVENTS_FILE")"

# =============================================================================
# Read and Parse Input
# =============================================================================

input=$(cat)

hook_event_name=$(echo "$input" | "$JQ" -r '.hook_event_name // "unknown"')
session_id=$(echo "$input" | "$JQ" -r '.session_id // "unknown"')
cwd=$(echo "$input" | "$JQ" -r '.cwd // ""')

# Exit early if not inside a tmux session at all
# $TMUX is only set when actually running inside tmux
if [[ -z "$TMUX" ]]; then
  exit 0
fi

# Capture tmux session name (for definitive session matching)
tmux_session=$(tmux display-message -p '#{session_name}' 2>/dev/null || echo "")

# Exit early if not a vibecraft-managed session
# This keeps external Claude sessions from polluting the event stream
if [[ ! "$tmux_session" =~ ^vibecraft- ]]; then
  exit 0
fi

# Generate unique event ID and timestamp
# macOS doesn't support date +%N, so we use different approaches
if [[ "$OSTYPE" == "darwin"* ]]; then
  # macOS: use perl or python for milliseconds, fall back to seconds + random
  if command -v perl &> /dev/null; then
    timestamp=$(perl -MTime::HiRes=time -e 'printf "%.0f", time * 1000')
  elif command -v python3 &> /dev/null; then
    timestamp=$(python3 -c 'import time; print(int(time.time() * 1000))')
  else
    timestamp=$(($(date +%s) * 1000 + RANDOM % 1000))
  fi
  event_id="${session_id}-${timestamp}-${RANDOM}"
else
  # Linux: use date +%N for nanoseconds
  ms_part=$(date +%N | cut -c1-3)
  timestamp=$(($(date +%s) * 1000 + 10#$ms_part))
  event_id="${session_id}-$(date +%s%N)"
fi

# =============================================================================
# Event Type Mapping
# =============================================================================

case "$hook_event_name" in
  PreToolUse)         event_type="pre_tool_use" ;;
  PostToolUse)        event_type="post_tool_use" ;;
  PostToolUseFailure) event_type="post_tool_use_failure" ;;
  Stop)               event_type="stop" ;;
  SubagentStart)      event_type="subagent_start" ;;
  SubagentStop)       event_type="subagent_stop" ;;
  SessionStart)       event_type="session_start" ;;
  SessionEnd)         event_type="session_end" ;;
  UserPromptSubmit)   event_type="user_prompt_submit" ;;
  Notification)       event_type="notification" ;;
  PreCompact)         event_type="pre_compact" ;;
  PermissionRequest)  event_type="permission_request" ;;
  *)                  event_type="unknown" ;;
esac

# =============================================================================
# Build Event JSON
# =============================================================================

case "$event_type" in
  pre_tool_use)
    tool_name=$(echo "$input" | "$JQ" -r '.tool_name // "unknown"')
    tool_input=$(echo "$input" | "$JQ" -c '.tool_input // {}')
    tool_use_id=$(echo "$input" | "$JQ" -r '.tool_use_id // ""')
    transcript_path=$(echo "$input" | "$JQ" -r '.transcript_path // ""')

    # Try to extract assistant text that came just before this tool call
    assistant_text=""
    if [ -n "$transcript_path" ] && [ -f "$transcript_path" ]; then
      assistant_text=$(tail -30 "$transcript_path" | \
        "$JQ" -rs '
          (to_entries | map(select(.value.type == "user")) | last | .key) as $last_user |
          to_entries | map(select(.key > ($last_user // -1))) |
          map(.value) |
          map(select(.type == "assistant")) |
          map(.message.content | map(select(.type == "text")) | map(.text)) |
          flatten | join("\n")
        ' 2>/dev/null || echo "")
    fi

    event=$("$JQ" -n -c \
      --arg id "$event_id" \
      --argjson timestamp "$timestamp" \
      --arg type "$event_type" \
      --arg sessionId "$session_id" \
      --arg cwd "$cwd" \
      --arg tmuxSession "$tmux_session" \
      --arg tool "$tool_name" \
      --argjson toolInput "$tool_input" \
      --arg toolUseId "$tool_use_id" \
      --arg assistantText "$assistant_text" \
      '{
        id: $id,
        timestamp: $timestamp,
        type: $type,
        sessionId: $sessionId,
        cwd: $cwd,
        tmuxSession: $tmuxSession,
        tool: $tool,
        toolInput: $toolInput,
        toolUseId: $toolUseId,
        assistantText: $assistantText
      }')
    ;;

  post_tool_use)
    tool_name=$(echo "$input" | "$JQ" -r '.tool_name // "unknown"')
    tool_input=$(echo "$input" | "$JQ" -c '.tool_input // {}')
    tool_response=$(echo "$input" | "$JQ" -c '.tool_response // {}')
    tool_use_id=$(echo "$input" | "$JQ" -r '.tool_use_id // ""')
    success=$(echo "$input" | "$JQ" -r '.tool_response.success // true')

    event=$("$JQ" -n -c \
      --arg id "$event_id" \
      --argjson timestamp "$timestamp" \
      --arg type "$event_type" \
      --arg sessionId "$session_id" \
      --arg cwd "$cwd" \
      --arg tmuxSession "$tmux_session" \
      --arg tool "$tool_name" \
      --argjson toolInput "$tool_input" \
      --argjson toolResponse "$tool_response" \
      --arg toolUseId "$tool_use_id" \
      --argjson success "$success" \
      '{
        id: $id,
        timestamp: $timestamp,
        type: $type,
        sessionId: $sessionId,
        cwd: $cwd,
        tmuxSession: $tmuxSession,
        tool: $tool,
        toolInput: $toolInput,
        toolResponse: $toolResponse,
        toolUseId: $toolUseId,
        success: $success
      }')
    ;;

  post_tool_use_failure)
    tool_name=$(echo "$input" | "$JQ" -r '.tool_name // "unknown"')
    tool_input=$(echo "$input" | "$JQ" -c '.tool_input // {}')
    tool_use_id=$(echo "$input" | "$JQ" -r '.tool_use_id // ""')
    # Extract error message from tool response if available
    error_msg=$(echo "$input" | "$JQ" -r '.tool_response.error // .tool_response.message // ""')

    event=$("$JQ" -n -c \
      --arg id "$event_id" \
      --argjson timestamp "$timestamp" \
      --arg type "$event_type" \
      --arg sessionId "$session_id" \
      --arg cwd "$cwd" \
      --arg tmuxSession "$tmux_session" \
      --arg tool "$tool_name" \
      --argjson toolInput "$tool_input" \
      --arg toolUseId "$tool_use_id" \
      --arg error "$error_msg" \
      '{
        id: $id,
        timestamp: $timestamp,
        type: $type,
        sessionId: $sessionId,
        cwd: $cwd,
        tmuxSession: $tmuxSession,
        tool: $tool,
        toolInput: $toolInput,
        toolUseId: $toolUseId,
        error: $error
      }')
    ;;

  subagent_start)
    # Extract subagent type and description from tool_input
    subagent_type=$(echo "$input" | "$JQ" -r '.tool_input.subagent_type // "unknown"')
    description=$(echo "$input" | "$JQ" -r '.tool_input.description // ""')
    tool_use_id=$(echo "$input" | "$JQ" -r '.tool_use_id // ""')

    event=$("$JQ" -n -c \
      --arg id "$event_id" \
      --argjson timestamp "$timestamp" \
      --arg type "$event_type" \
      --arg sessionId "$session_id" \
      --arg cwd "$cwd" \
      --arg tmuxSession "$tmux_session" \
      --arg subagentType "$subagent_type" \
      --arg toolUseId "$tool_use_id" \
      --arg description "$description" \
      '{
        id: $id,
        timestamp: $timestamp,
        type: $type,
        sessionId: $sessionId,
        cwd: $cwd,
        tmuxSession: $tmuxSession,
        subagentType: $subagentType,
        toolUseId: $toolUseId,
        description: $description
      }')
    ;;

  stop|subagent_stop)
    stop_hook_active=$(echo "$input" | "$JQ" -r '.stop_hook_active // false')
    transcript_path=$(echo "$input" | "$JQ" -r '.transcript_path // ""')

    # Extract ONLY the final text block from the last assistant message
    # This ensures code annotations (@onready, @export, etc.) in earlier text blocks
    # are not parsed as @mentions. Real @mentions should be in the final text block
    # after all tool use is complete.
    assistant_response=""
    if [ -n "$transcript_path" ] && [ -f "$transcript_path" ]; then
      assistant_response=$(tail -200 "$transcript_path" | \
        "$JQ" -rs '[.[] | select(.type == "assistant") | select(.message.content | map(select(.type == "text")) | length > 0)] | last | .message.content | [.[] | select(.type == "text")] | last | .text // ""' 2>/dev/null || echo "")
    fi

    event=$("$JQ" -n -c \
      --arg id "$event_id" \
      --argjson timestamp "$timestamp" \
      --arg type "$event_type" \
      --arg sessionId "$session_id" \
      --arg cwd "$cwd" \
      --arg tmuxSession "$tmux_session" \
      --argjson stopHookActive "$stop_hook_active" \
      --arg response "$assistant_response" \
      '{
        id: $id,
        timestamp: $timestamp,
        type: $type,
        sessionId: $sessionId,
        cwd: $cwd,
        tmuxSession: $tmuxSession,
        stopHookActive: $stopHookActive,
        response: $response
      }')
    ;;

  session_start)
    source_type=$(echo "$input" | "$JQ" -r '.source // "startup"')

    event=$("$JQ" -n -c \
      --arg id "$event_id" \
      --argjson timestamp "$timestamp" \
      --arg type "$event_type" \
      --arg sessionId "$session_id" \
      --arg cwd "$cwd" \
      --arg tmuxSession "$tmux_session" \
      --arg source "$source_type" \
      '{
        id: $id,
        timestamp: $timestamp,
        type: $type,
        sessionId: $sessionId,
        cwd: $cwd,
        tmuxSession: $tmuxSession,
        source: $source
      }')
    ;;

  session_end)
    reason=$(echo "$input" | "$JQ" -r '.reason // "other"')

    event=$("$JQ" -n -c \
      --arg id "$event_id" \
      --argjson timestamp "$timestamp" \
      --arg type "$event_type" \
      --arg sessionId "$session_id" \
      --arg cwd "$cwd" \
      --arg tmuxSession "$tmux_session" \
      --arg reason "$reason" \
      '{
        id: $id,
        timestamp: $timestamp,
        type: $type,
        sessionId: $sessionId,
        cwd: $cwd,
        tmuxSession: $tmuxSession,
        reason: $reason
      }')
    ;;

  user_prompt_submit)
    prompt=$(echo "$input" | "$JQ" -r '.prompt // ""')

    event=$("$JQ" -n -c \
      --arg id "$event_id" \
      --argjson timestamp "$timestamp" \
      --arg type "$event_type" \
      --arg sessionId "$session_id" \
      --arg cwd "$cwd" \
      --arg tmuxSession "$tmux_session" \
      --arg prompt "$prompt" \
      '{
        id: $id,
        timestamp: $timestamp,
        type: $type,
        sessionId: $sessionId,
        cwd: $cwd,
        tmuxSession: $tmuxSession,
        prompt: $prompt
      }')
    ;;

  notification)
    message=$(echo "$input" | "$JQ" -r '.message // ""')
    notification_type=$(echo "$input" | "$JQ" -r '.notification_type // "unknown"')

    event=$("$JQ" -n -c \
      --arg id "$event_id" \
      --argjson timestamp "$timestamp" \
      --arg type "$event_type" \
      --arg sessionId "$session_id" \
      --arg cwd "$cwd" \
      --arg tmuxSession "$tmux_session" \
      --arg message "$message" \
      --arg notificationType "$notification_type" \
      '{
        id: $id,
        timestamp: $timestamp,
        type: $type,
        sessionId: $sessionId,
        cwd: $cwd,
        tmuxSession: $tmuxSession,
        message: $message,
        notificationType: $notificationType
      }')
    ;;

  pre_compact)
    trigger=$(echo "$input" | "$JQ" -r '.trigger // "manual"')
    custom_instructions=$(echo "$input" | "$JQ" -r '.custom_instructions // ""')

    event=$("$JQ" -n -c \
      --arg id "$event_id" \
      --argjson timestamp "$timestamp" \
      --arg type "$event_type" \
      --arg sessionId "$session_id" \
      --arg cwd "$cwd" \
      --arg tmuxSession "$tmux_session" \
      --arg trigger "$trigger" \
      --arg customInstructions "$custom_instructions" \
      '{
        id: $id,
        timestamp: $timestamp,
        type: $type,
        sessionId: $sessionId,
        cwd: $cwd,
        tmuxSession: $tmuxSession,
        trigger: $trigger,
        customInstructions: $customInstructions
      }')
    ;;

  permission_request)
    # PermissionRequest is a BLOCKING hook - we must POST to server and WAIT for response
    # The response is output as JSON to stdout so Claude receives it
    tool_name=$(echo "$input" | "$JQ" -r '.tool_name // "unknown"')
    tool_input=$(echo "$input" | "$JQ" -c '.tool_input // {}')
    tool_use_id=$(echo "$input" | "$JQ" -r '.tool_use_id // ""')
    permission_mode=$(echo "$input" | "$JQ" -r '.permission_mode // "default"')

    # Generate unique request ID for correlation
    request_id="${session_id}-perm-${timestamp}-${RANDOM}"

    event=$("$JQ" -n -c \
      --arg id "$event_id" \
      --argjson timestamp "$timestamp" \
      --arg type "$event_type" \
      --arg sessionId "$session_id" \
      --arg cwd "$cwd" \
      --arg tmuxSession "$tmux_session" \
      --arg tool "$tool_name" \
      --argjson toolInput "$tool_input" \
      --arg toolUseId "$tool_use_id" \
      --arg permissionMode "$permission_mode" \
      --arg requestId "$request_id" \
      '{
        id: $id,
        timestamp: $timestamp,
        type: $type,
        sessionId: $sessionId,
        cwd: $cwd,
        tmuxSession: $tmuxSession,
        tool: $tool,
        toolInput: $toolInput,
        toolUseId: $toolUseId,
        permissionMode: $permissionMode,
        requestId: $requestId
      }')

    # Append to JSONL for history (non-blocking)
    echo "$event" >> "$EVENTS_FILE"

    # POST to server and WAIT for response (blocking - this is critical)
    # Server will hold the request until user responds in UI
    if [ -n "$CURL" ]; then
      # Use longer timeouts since user may take time to respond
      # The server endpoint /permission-request returns the decision
      PERMISSION_URL="${VIBECRAFT_WS_NOTIFY%/event}/permission-request"
      response=$("$CURL" -s -X POST "$PERMISSION_URL" \
        -H "Content-Type: application/json" \
        -d "$event" \
        --connect-timeout 5 \
        --max-time 300 2>/dev/null)  # 5 minute timeout for user response

      # If we got a valid response, output it for Claude
      if [ -n "$response" ] && echo "$response" | "$JQ" -e '.behavior' >/dev/null 2>&1; then
        echo "$response"
        exit 0
      fi

      # If no valid response, default to allow (fail-open for safety)
      # This prevents hung sessions if server is unavailable
      echo '{"behavior":"allow","reason":"vibecraft server unavailable"}'
      exit 0
    fi

    # No curl available, default to allow
    echo '{"behavior":"allow","reason":"vibecraft hook cannot reach server"}'
    exit 0
    ;;

  *)
    # Unknown event - store raw input
    event=$("$JQ" -n -c \
      --arg id "$event_id" \
      --argjson timestamp "$timestamp" \
      --arg type "unknown" \
      --arg sessionId "$session_id" \
      --arg cwd "$cwd" \
      --arg tmuxSession "$tmux_session" \
      --argjson raw "$input" \
      '{
        id: $id,
        timestamp: $timestamp,
        type: $type,
        sessionId: $sessionId,
        cwd: $cwd,
        tmuxSession: $tmuxSession,
        raw: $raw
      }')
    ;;
esac

# =============================================================================
# Output Event
# =============================================================================

# Append event to JSONL file
echo "$event" >> "$EVENTS_FILE"

# Notify WebSocket server (fire and forget, don't block Claude)
if [ "$ENABLE_WS_NOTIFY" = "true" ] && [ -n "$CURL" ]; then
  "$CURL" -s -X POST "$WS_NOTIFY_URL" \
    -H "Content-Type: application/json" \
    -d "$event" \
    --connect-timeout 1 \
    --max-time 2 \
    >/dev/null 2>&1 &
fi

exit 0
