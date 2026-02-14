/**
 * Team Event Handlers
 *
 * Handles team-related tool events (TeamCreate, SendMessage, TaskCreate, etc.)
 * for agent team mode visualization.
 */

import { eventBus } from '../EventBus'
import { teamManager } from '../../entities/TeamManager'
import type { PreToolUseEvent, PostToolUseEvent, TeamMessageType } from '../../../shared/types'

/**
 * Register team-related event handlers
 */
export function registerTeamHandlers(): void {
  // Handle TeamCreate
  eventBus.on('pre_tool_use', (event: PreToolUseEvent, ctx) => {
    if (event.tool !== 'TeamCreate') return

    const input = event.toolInput as {
      team_name?: string
      description?: string
    }

    if (input.team_name) {
      // Create team with session as lead
      teamManager.createTeam(input.team_name, event.sessionId)
    }
  })

  // Handle TeamDelete
  eventBus.on('pre_tool_use', (event: PreToolUseEvent, ctx) => {
    if (event.tool !== 'TeamDelete') return

    // Find team associated with this session
    const team = teamManager.findTeamByAgentId(event.sessionId)
    if (team) {
      teamManager.deleteTeam(team.name)
    }
  })

  // Handle SendMessage
  eventBus.on('pre_tool_use', (event: PreToolUseEvent, ctx) => {
    if (event.tool !== 'SendMessage') return

    const input = event.toolInput as {
      type?: TeamMessageType
      recipient?: string
      content?: string
      summary?: string
    }

    // Find team associated with this session
    const team = teamManager.findTeamByAgentId(event.sessionId)
    if (!team) return

    // Get sender name
    const sender = team.members.find(m => m.agentId === event.sessionId)
    const senderName = sender?.name || 'unknown'

    // Determine recipient (null for broadcast)
    const recipient = input.type === 'broadcast' ? null : (input.recipient || null)

    teamManager.sendMessage(
      team.name,
      senderName,
      recipient,
      input.type || 'message',
      input.content || '',
      input.summary
    )
  })

  // Handle TaskCreate
  eventBus.on('pre_tool_use', (event: PreToolUseEvent, ctx) => {
    if (event.tool !== 'TaskCreate') return

    const input = event.toolInput as {
      subject?: string
      description?: string
      activeForm?: string
    }

    // Find team associated with this session
    const team = teamManager.findTeamByAgentId(event.sessionId)
    if (!team || !input.subject) return

    // Generate task ID (we'll update with real ID from post_tool_use)
    const tempId = `temp_${Date.now()}`
    teamManager.createTask(
      team.name,
      tempId,
      input.subject,
      input.description,
      input.activeForm
    )
  })

  // Handle TaskCreate post to get real task ID
  eventBus.on('post_tool_use', (event: PostToolUseEvent, ctx) => {
    if (event.tool !== 'TaskCreate') return

    // Get the task ID from response if available
    const response = event.toolResponse as { taskId?: string }
    if (!response.taskId) return

    // Find team associated with this session
    const team = teamManager.findTeamByAgentId(event.sessionId)
    if (!team) return

    // Find the most recently created temp task and update its ID
    const tempTask = team.tasks.find(t => t.id.startsWith('temp_'))
    if (tempTask) {
      tempTask.id = response.taskId
    }
  })

  // Handle TaskUpdate
  eventBus.on('pre_tool_use', (event: PreToolUseEvent, ctx) => {
    if (event.tool !== 'TaskUpdate') return

    const input = event.toolInput as {
      taskId?: string
      status?: 'pending' | 'in_progress' | 'completed' | 'deleted'
      owner?: string
      subject?: string
      description?: string
      activeForm?: string
      addBlockedBy?: string[]
    }

    if (!input.taskId) return

    // Find team associated with this session
    const team = teamManager.findTeamByAgentId(event.sessionId)
    if (!team) return

    // Handle deleted status
    if (input.status === 'deleted') {
      const taskIndex = team.tasks.findIndex(t => t.id === input.taskId)
      if (taskIndex >= 0) {
        team.tasks.splice(taskIndex, 1)
      }
      return
    }

    // Update task
    teamManager.updateTask(team.name, input.taskId, {
      status: input.status,
      owner: input.owner,
      subject: input.subject,
      description: input.description,
      activeForm: input.activeForm,
      blockedBy: input.addBlockedBy,
    })
  })

  // Handle Task tool with team_name (spawning teammates)
  eventBus.on('pre_tool_use', (event: PreToolUseEvent, ctx) => {
    if (event.tool !== 'Task') return

    const input = event.toolInput as {
      team_name?: string
      name?: string
      subagent_type?: string
    }

    if (!input.team_name || !input.name) return

    // Add this spawn as a team member
    teamManager.addMember(
      input.team_name,
      input.name,
      event.toolUseId, // Use toolUseId as agent ID temporarily
      input.subagent_type || 'general-purpose',
      false // Not the lead
    )
  })

  // Handle Task completion (teammate shutdown)
  eventBus.on('post_tool_use', (event: PostToolUseEvent, ctx) => {
    if (event.tool !== 'Task') return

    const input = event.toolInput as {
      team_name?: string
      name?: string
    }

    if (!input.team_name || !input.name) return

    // Update member status to offline when Task completes
    teamManager.updateMemberStatus(input.team_name, input.name, 'offline')
  })
}
