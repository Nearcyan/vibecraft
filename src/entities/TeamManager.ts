/**
 * TeamManager - Manages agent team state and visualization
 *
 * Tracks team structure, members, tasks, and messages for
 * Claude Code's agent team mode.
 */

import type {
  TeamState,
  TeamMember,
  TeamTask,
  TeamMessage,
  TeamMemberStatus,
  TeamTaskStatus,
  TeamMessageType,
} from '../../shared/types'

// Colors for team members (different from subagent colors)
const TEAM_MEMBER_COLORS = [
  0x60a5fa, // Blue (lead)
  0x34d399, // Emerald
  0xf472b6, // Pink
  0xa78bfa, // Purple
  0xfbbf24, // Amber
  0x22d3ee, // Cyan
  0xf87171, // Red
  0x4ade80, // Green
]

export type TeamEventType =
  | 'team_created'
  | 'team_deleted'
  | 'member_added'
  | 'member_removed'
  | 'member_status_changed'
  | 'task_created'
  | 'task_updated'
  | 'message_sent'

export interface TeamEvent {
  type: TeamEventType
  team: TeamState
  member?: TeamMember
  task?: TeamTask
  message?: TeamMessage
}

export type TeamEventHandler = (event: TeamEvent) => void

export class TeamManager {
  private teams: Map<string, TeamState> = new Map()
  private colorIndex = 0
  private handlers: TeamEventHandler[] = []

  /**
   * Subscribe to team events
   */
  on(handler: TeamEventHandler): () => void {
    this.handlers.push(handler)
    return () => {
      const index = this.handlers.indexOf(handler)
      if (index >= 0) this.handlers.splice(index, 1)
    }
  }

  private emit(event: TeamEvent): void {
    for (const handler of this.handlers) {
      try {
        handler(event)
      } catch (err) {
        console.error('[TeamManager] Handler error:', err)
      }
    }
  }

  /**
   * Create a new team
   */
  createTeam(name: string, leaderId: string): TeamState {
    if (this.teams.has(name)) {
      return this.teams.get(name)!
    }

    const team: TeamState = {
      name,
      leaderId,
      members: [],
      tasks: [],
      messages: [],
      createdAt: Date.now(),
    }

    this.teams.set(name, team)
    console.log(`[TeamManager] Team created: ${name}`)

    this.emit({ type: 'team_created', team })
    return team
  }

  /**
   * Delete a team
   */
  deleteTeam(name: string): void {
    const team = this.teams.get(name)
    if (!team) return

    this.teams.delete(name)
    console.log(`[TeamManager] Team deleted: ${name}`)

    this.emit({ type: 'team_deleted', team })
  }

  /**
   * Get a team by name
   */
  getTeam(name: string): TeamState | undefined {
    return this.teams.get(name)
  }

  /**
   * Get all teams
   */
  getAllTeams(): TeamState[] {
    return Array.from(this.teams.values())
  }

  /**
   * Add a member to a team
   */
  addMember(
    teamName: string,
    name: string,
    agentId: string,
    agentType: string,
    isLead = false
  ): TeamMember | undefined {
    const team = this.teams.get(teamName)
    if (!team) return undefined

    // Check if member already exists
    const existing = team.members.find(m => m.name === name || m.agentId === agentId)
    if (existing) return existing

    const color = TEAM_MEMBER_COLORS[this.colorIndex % TEAM_MEMBER_COLORS.length]
    this.colorIndex++

    const member: TeamMember = {
      name,
      agentId,
      agentType,
      color,
      status: 'active',
      isLead,
    }

    team.members.push(member)
    console.log(`[TeamManager] Member added to ${teamName}: ${name} (${agentType})`)

    this.emit({ type: 'member_added', team, member })
    return member
  }

  /**
   * Remove a member from a team
   */
  removeMember(teamName: string, name: string): void {
    const team = this.teams.get(teamName)
    if (!team) return

    const index = team.members.findIndex(m => m.name === name)
    if (index >= 0) {
      const member = team.members[index]
      team.members.splice(index, 1)
      console.log(`[TeamManager] Member removed from ${teamName}: ${name}`)

      this.emit({ type: 'member_removed', team, member })
    }
  }

  /**
   * Update a member's status
   */
  updateMemberStatus(teamName: string, name: string, status: TeamMemberStatus): void {
    const team = this.teams.get(teamName)
    if (!team) return

    const member = team.members.find(m => m.name === name)
    if (member && member.status !== status) {
      member.status = status
      this.emit({ type: 'member_status_changed', team, member })
    }
  }

  /**
   * Get a member by name
   */
  getMember(teamName: string, name: string): TeamMember | undefined {
    const team = this.teams.get(teamName)
    return team?.members.find(m => m.name === name)
  }

  /**
   * Create a task in a team
   */
  createTask(
    teamName: string,
    id: string,
    subject: string,
    description?: string,
    activeForm?: string
  ): TeamTask | undefined {
    const team = this.teams.get(teamName)
    if (!team) return undefined

    // Check if task already exists
    const existing = team.tasks.find(t => t.id === id)
    if (existing) return existing

    const task: TeamTask = {
      id,
      subject,
      description,
      status: 'pending',
      activeForm,
    }

    team.tasks.push(task)
    console.log(`[TeamManager] Task created in ${teamName}: ${subject}`)

    this.emit({ type: 'task_created', team, task })
    return task
  }

  /**
   * Update a task
   */
  updateTask(
    teamName: string,
    taskId: string,
    updates: Partial<Pick<TeamTask, 'status' | 'owner' | 'blockedBy' | 'subject' | 'description' | 'activeForm'>>
  ): TeamTask | undefined {
    const team = this.teams.get(teamName)
    if (!team) return undefined

    const task = team.tasks.find(t => t.id === taskId)
    if (!task) return undefined

    Object.assign(task, updates)
    console.log(`[TeamManager] Task updated in ${teamName}: ${taskId}`, updates)

    this.emit({ type: 'task_updated', team, task })
    return task
  }

  /**
   * Get a task by ID
   */
  getTask(teamName: string, taskId: string): TeamTask | undefined {
    const team = this.teams.get(teamName)
    return team?.tasks.find(t => t.id === taskId)
  }

  /**
   * Get tasks by status
   */
  getTasksByStatus(teamName: string, status: TeamTaskStatus): TeamTask[] {
    const team = this.teams.get(teamName)
    return team?.tasks.filter(t => t.status === status) ?? []
  }

  /**
   * Record a message between team members
   */
  sendMessage(
    teamName: string,
    from: string,
    to: string | null,
    type: TeamMessageType,
    content: string,
    summary?: string
  ): TeamMessage | undefined {
    const team = this.teams.get(teamName)
    if (!team) return undefined

    const message: TeamMessage = {
      from,
      to,
      type,
      content,
      summary,
      timestamp: Date.now(),
    }

    // Keep last 50 messages
    team.messages.push(message)
    if (team.messages.length > 50) {
      team.messages.shift()
    }

    console.log(`[TeamManager] Message in ${teamName}: ${from} -> ${to ?? 'all'} (${type})`)

    this.emit({ type: 'message_sent', team, message })
    return message
  }

  /**
   * Find team containing a member by agent ID
   */
  findTeamByAgentId(agentId: string): TeamState | undefined {
    for (const team of this.teams.values()) {
      if (team.members.some(m => m.agentId === agentId)) {
        return team
      }
    }
    return undefined
  }

  /**
   * Find team containing a member by name
   */
  findTeamByMemberName(name: string): TeamState | undefined {
    for (const team of this.teams.values()) {
      if (team.members.some(m => m.name === name)) {
        return team
      }
    }
    return undefined
  }

  /**
   * Get team member count
   */
  getMemberCount(teamName: string): number {
    return this.teams.get(teamName)?.members.length ?? 0
  }

  /**
   * Get team task count
   */
  getTaskCount(teamName: string): number {
    return this.teams.get(teamName)?.tasks.length ?? 0
  }

  /**
   * Clean up all teams
   */
  dispose(): void {
    this.teams.clear()
    this.handlers.length = 0
    this.colorIndex = 0
  }
}

// Export singleton instance
export const teamManager = new TeamManager()
