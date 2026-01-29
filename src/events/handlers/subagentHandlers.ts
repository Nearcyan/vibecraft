/**
 * Subagent Event Handlers
 *
 * Handles spawning and removing subagent visualizations
 * when Task tools start and complete.
 *
 * Two visualization systems:
 * 1. SubagentManager - Mini-Claude at portal (Task pre_tool_use)
 * 2. SubagentOrbs - Glowing orbs above stations (SubagentStart hook)
 */

import { eventBus } from '../EventBus'
import type { PreToolUseEvent, PostToolUseEvent, SubagentStartEvent, SubagentStopEvent } from '../../../shared/types'

/**
 * Register subagent-related event handlers
 */
export function registerSubagentHandlers(): void {
  // Spawn mini-Claude at portal when Task tool starts
  eventBus.on('pre_tool_use', (event: PreToolUseEvent, ctx) => {
    if (!ctx.session) return
    if (event.tool !== 'Task') return

    const description = (event.toolInput as { description?: string }).description
    ctx.session.subagents.spawn(event.toolUseId, description)
    ctx.session.stats.activeSubagents = ctx.session.subagents.count
  })

  // Remove mini-Claude when Task tool completes
  eventBus.on('post_tool_use', (event: PostToolUseEvent, ctx) => {
    if (!ctx.session) return
    if (event.tool !== 'Task') return

    ctx.session.subagents.remove(event.toolUseId)
    ctx.session.stats.activeSubagents = ctx.session.subagents.count

    // Also remove the orb if one exists for this toolUseId
    if (ctx.scene) {
      ctx.scene.subagentOrbs.remove(event.toolUseId)
    }
  })

  // Spawn glowing orb when SubagentStart hook fires
  eventBus.on('subagent_start', (event: SubagentStartEvent, ctx) => {
    if (!ctx.scene || !ctx.session) return

    const zone = ctx.scene.getZone(ctx.session.zone.id)
    if (!zone) return

    // Spawn orb above the appropriate station based on subagent type
    ctx.scene.subagentOrbs.spawn(
      ctx.session.zone.id,
      zone.position,
      event.subagentType,
      event.toolUseId
    )
  })

  // Remove orb when SubagentStop hook fires
  eventBus.on('subagent_stop', (event: SubagentStopEvent, ctx) => {
    if (!ctx.scene) return

    // SubagentStop doesn't have toolUseId, so we can't directly remove
    // The orbs will be cleaned up when post_tool_use fires with matching toolUseId
    // This is a backup - clear any stale orbs for this session
  })
}
