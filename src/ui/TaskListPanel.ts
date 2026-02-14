/**
 * TaskListPanel - Kanban-style task panel for agent teams
 *
 * Shows tasks organized by status: Pending | In Progress | Completed
 * Toggle with 'T' key
 */

import { teamManager, type TeamEvent } from '../entities/TeamManager'
import type { TeamTask, TeamTaskStatus } from '../../shared/types'

const STATUS_LABELS: Record<TeamTaskStatus, string> = {
  pending: 'Pending',
  in_progress: 'In Progress',
  completed: 'Completed',
}

const STATUS_ICONS: Record<TeamTaskStatus, string> = {
  pending: '⏳',
  in_progress: '🔄',
  completed: '✅',
}

export class TaskListPanel {
  private container: HTMLElement
  private visible = false
  private currentTeam: string | null = null
  private unsubscribe: (() => void) | null = null

  constructor() {
    this.container = this.createContainer()
    document.body.appendChild(this.container)

    // Subscribe to team events
    this.unsubscribe = teamManager.on((event) => this.handleTeamEvent(event))
  }

  private createContainer(): HTMLElement {
    const container = document.createElement('div')
    container.className = 'task-list-panel'
    container.innerHTML = `
      <div class="task-list-header">
        <h2>Team Tasks</h2>
        <div class="task-list-team-selector"></div>
        <button class="task-list-close" title="Close (T)">&times;</button>
      </div>
      <div class="task-list-columns">
        <div class="task-list-column" data-status="pending">
          <div class="task-column-header">
            <span class="task-column-icon">${STATUS_ICONS.pending}</span>
            <span class="task-column-title">${STATUS_LABELS.pending}</span>
            <span class="task-column-count">0</span>
          </div>
          <div class="task-column-items"></div>
        </div>
        <div class="task-list-column" data-status="in_progress">
          <div class="task-column-header">
            <span class="task-column-icon">${STATUS_ICONS.in_progress}</span>
            <span class="task-column-title">${STATUS_LABELS.in_progress}</span>
            <span class="task-column-count">0</span>
          </div>
          <div class="task-column-items"></div>
        </div>
        <div class="task-list-column" data-status="completed">
          <div class="task-column-header">
            <span class="task-column-icon">${STATUS_ICONS.completed}</span>
            <span class="task-column-title">${STATUS_LABELS.completed}</span>
            <span class="task-column-count">0</span>
          </div>
          <div class="task-column-items"></div>
        </div>
      </div>
    `

    // Close button handler
    const closeBtn = container.querySelector('.task-list-close')
    closeBtn?.addEventListener('click', () => this.hide())

    return container
  }

  private handleTeamEvent(event: TeamEvent): void {
    if (!this.visible) return

    // Update if it's the current team or we're showing all
    if (this.currentTeam === null || this.currentTeam === event.team.name) {
      this.render()
    }

    // Auto-select first team if none selected
    if (this.currentTeam === null) {
      const teams = teamManager.getAllTeams()
      if (teams.length > 0) {
        this.currentTeam = teams[0].name
        this.render()
      }
    }
  }

  /**
   * Show the task panel
   */
  show(teamName?: string): void {
    this.visible = true
    this.container.classList.add('visible')

    if (teamName) {
      this.currentTeam = teamName
    } else {
      // Select first team if available
      const teams = teamManager.getAllTeams()
      this.currentTeam = teams.length > 0 ? teams[0].name : null
    }

    this.render()
  }

  /**
   * Hide the task panel
   */
  hide(): void {
    this.visible = false
    this.container.classList.remove('visible')
  }

  /**
   * Toggle visibility
   */
  toggle(teamName?: string): void {
    if (this.visible) {
      this.hide()
    } else {
      this.show(teamName)
    }
  }

  /**
   * Check if panel is visible
   */
  get isVisible(): boolean {
    return this.visible
  }

  /**
   * Set the current team to display
   */
  setTeam(teamName: string | null): void {
    this.currentTeam = teamName
    if (this.visible) {
      this.render()
    }
  }

  /**
   * Render the task panel
   */
  private render(): void {
    this.renderTeamSelector()
    this.renderTasks()
  }

  private renderTeamSelector(): void {
    const selector = this.container.querySelector('.task-list-team-selector')
    if (!selector) return

    const teams = teamManager.getAllTeams()

    if (teams.length === 0) {
      selector.innerHTML = '<span class="task-list-no-teams">No active teams</span>'
      return
    }

    selector.innerHTML = teams.map(team => `
      <button
        class="task-list-team-btn ${team.name === this.currentTeam ? 'active' : ''}"
        data-team="${team.name}"
      >
        ${team.name}
        <span class="task-list-team-count">${team.members.length}</span>
      </button>
    `).join('')

    // Add click handlers
    selector.querySelectorAll('.task-list-team-btn').forEach(btn => {
      btn.addEventListener('click', () => {
        const teamName = btn.getAttribute('data-team')
        if (teamName) {
          this.currentTeam = teamName
          this.render()
        }
      })
    })
  }

  private renderTasks(): void {
    const columns = this.container.querySelectorAll('.task-list-column')
    const statuses: TeamTaskStatus[] = ['pending', 'in_progress', 'completed']

    // Get tasks for current team
    let tasks: TeamTask[] = []
    if (this.currentTeam) {
      const team = teamManager.getTeam(this.currentTeam)
      tasks = team?.tasks ?? []
    }

    // Group tasks by status
    const tasksByStatus: Record<TeamTaskStatus, TeamTask[]> = {
      pending: [],
      in_progress: [],
      completed: [],
    }

    for (const task of tasks) {
      tasksByStatus[task.status].push(task)
    }

    // Render each column
    columns.forEach(column => {
      const status = column.getAttribute('data-status') as TeamTaskStatus
      if (!status || !statuses.includes(status)) return

      const columnTasks = tasksByStatus[status]
      const countEl = column.querySelector('.task-column-count')
      const itemsEl = column.querySelector('.task-column-items')

      if (countEl) {
        countEl.textContent = String(columnTasks.length)
      }

      if (itemsEl) {
        itemsEl.innerHTML = columnTasks.map(task => this.renderTaskCard(task)).join('')
      }
    })
  }

  private renderTaskCard(task: TeamTask): string {
    const ownerHtml = task.owner
      ? `<div class="task-card-owner">👤 ${this.escapeHtml(task.owner)}</div>`
      : ''

    const activeFormHtml = task.activeForm && task.status === 'in_progress'
      ? `<div class="task-card-active">${this.escapeHtml(task.activeForm)}</div>`
      : ''

    const blockedHtml = task.blockedBy && task.blockedBy.length > 0
      ? `<div class="task-card-blocked">🚫 Blocked by ${task.blockedBy.length} task(s)</div>`
      : ''

    return `
      <div class="task-card" data-task-id="${task.id}">
        <div class="task-card-subject">${this.escapeHtml(task.subject)}</div>
        ${activeFormHtml}
        ${ownerHtml}
        ${blockedHtml}
      </div>
    `
  }

  private escapeHtml(text: string): string {
    const div = document.createElement('div')
    div.textContent = text
    return div.innerHTML
  }

  /**
   * Clean up
   */
  dispose(): void {
    if (this.unsubscribe) {
      this.unsubscribe()
      this.unsubscribe = null
    }
    this.container.remove()
  }
}

// Export singleton instance
export const taskListPanel = new TaskListPanel()
