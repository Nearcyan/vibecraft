/**
 * MessageAnimator - Animates messages between team members
 *
 * Creates particle/line effects when agents send messages to each other.
 */

import * as THREE from 'three'
import type { TeamMessageType } from '../../shared/types'

// Message type colors
const MESSAGE_COLORS: Record<TeamMessageType, number> = {
  message: 0x60a5fa,              // Blue - regular DM
  broadcast: 0xfbbf24,            // Amber - broadcast to all
  shutdown_request: 0xf87171,     // Red - shutdown
  shutdown_response: 0xf87171,    // Red - shutdown
  plan_approval_request: 0xa78bfa, // Purple - plan
  plan_approval_response: 0xa78bfa, // Purple - plan
}

interface MessageParticle {
  mesh: THREE.Mesh
  startPos: THREE.Vector3
  endPos: THREE.Vector3
  progress: number
  speed: number
  color: number
}

interface BroadcastRing {
  mesh: THREE.Mesh
  startPos: THREE.Vector3
  progress: number
  maxRadius: number
}

export class MessageAnimator {
  private scene: THREE.Scene
  private particles: MessageParticle[] = []
  private rings: BroadcastRing[] = []
  private particleGeometry: THREE.SphereGeometry
  private ringGeometry: THREE.RingGeometry

  constructor(scene: THREE.Scene) {
    this.scene = scene
    this.particleGeometry = new THREE.SphereGeometry(0.08, 8, 8)
    this.ringGeometry = new THREE.RingGeometry(0.1, 0.2, 32)
  }

  /**
   * Animate a message from one position to another
   */
  animateMessage(
    fromPos: THREE.Vector3,
    toPos: THREE.Vector3,
    type: TeamMessageType = 'message'
  ): void {
    const color = MESSAGE_COLORS[type] || MESSAGE_COLORS.message

    // Create multiple particles for trail effect
    const particleCount = 5
    for (let i = 0; i < particleCount; i++) {
      const material = new THREE.MeshBasicMaterial({
        color,
        transparent: true,
        opacity: 1 - (i * 0.15),
      })

      const mesh = new THREE.Mesh(this.particleGeometry, material)
      mesh.position.copy(fromPos)
      mesh.position.y += 1.5 // Start at character head height
      this.scene.add(mesh)

      const particle: MessageParticle = {
        mesh,
        startPos: fromPos.clone().add(new THREE.Vector3(0, 1.5, 0)),
        endPos: toPos.clone().add(new THREE.Vector3(0, 1.5, 0)),
        progress: -i * 0.1, // Stagger start times
        speed: 2.0,
        color,
      }

      this.particles.push(particle)
    }
  }

  /**
   * Animate a broadcast message (expanding ring)
   */
  animateBroadcast(fromPos: THREE.Vector3, targetPositions: THREE.Vector3[]): void {
    const color = MESSAGE_COLORS.broadcast

    // Create expanding ring
    const material = new THREE.MeshBasicMaterial({
      color,
      transparent: true,
      opacity: 0.8,
      side: THREE.DoubleSide,
    })

    const mesh = new THREE.Mesh(this.ringGeometry, material)
    mesh.position.copy(fromPos)
    mesh.position.y += 1.5
    mesh.rotation.x = -Math.PI / 2 // Lay flat
    this.scene.add(mesh)

    // Calculate max radius to reach all targets
    let maxRadius = 2
    for (const targetPos of targetPositions) {
      const dist = fromPos.distanceTo(targetPos)
      if (dist > maxRadius) maxRadius = dist
    }

    const ring: BroadcastRing = {
      mesh,
      startPos: fromPos.clone(),
      progress: 0,
      maxRadius: maxRadius + 1,
    }

    this.rings.push(ring)

    // Also animate individual particles to each target
    for (const targetPos of targetPositions) {
      this.animateMessage(fromPos, targetPos, 'broadcast')
    }
  }

  /**
   * Update all animations (call in render loop)
   */
  update(deltaTime: number): void {
    // Update particles
    for (let i = this.particles.length - 1; i >= 0; i--) {
      const particle = this.particles[i]
      particle.progress += deltaTime * particle.speed

      if (particle.progress >= 1) {
        // Animation complete - remove particle
        this.scene.remove(particle.mesh)
        particle.mesh.geometry.dispose()
        ;(particle.mesh.material as THREE.Material).dispose()
        this.particles.splice(i, 1)
      } else if (particle.progress >= 0) {
        // Interpolate position with easing
        const t = this.easeInOut(particle.progress)
        particle.mesh.position.lerpVectors(particle.startPos, particle.endPos, t)

        // Add slight arc
        const arc = Math.sin(particle.progress * Math.PI) * 0.5
        particle.mesh.position.y += arc

        // Fade out near end
        const material = particle.mesh.material as THREE.MeshBasicMaterial
        if (particle.progress > 0.7) {
          material.opacity = 1 - ((particle.progress - 0.7) / 0.3)
        }

        // Scale down near end
        const scale = particle.progress > 0.8 ? 1 - ((particle.progress - 0.8) / 0.2) : 1
        particle.mesh.scale.setScalar(scale)
      }
    }

    // Update broadcast rings
    for (let i = this.rings.length - 1; i >= 0; i--) {
      const ring = this.rings[i]
      ring.progress += deltaTime * 1.5

      if (ring.progress >= 1) {
        // Animation complete - remove ring
        this.scene.remove(ring.mesh)
        ring.mesh.geometry.dispose()
        ;(ring.mesh.material as THREE.Material).dispose()
        this.rings.splice(i, 1)
      } else {
        // Expand ring
        const currentRadius = ring.progress * ring.maxRadius
        const scale = currentRadius / 0.15 // Base ring radius
        ring.mesh.scale.setScalar(scale)

        // Fade out
        const material = ring.mesh.material as THREE.MeshBasicMaterial
        material.opacity = 0.8 * (1 - ring.progress)
      }
    }
  }

  private easeInOut(t: number): number {
    return t < 0.5 ? 2 * t * t : 1 - Math.pow(-2 * t + 2, 2) / 2
  }

  /**
   * Check if any animations are active
   */
  get isAnimating(): boolean {
    return this.particles.length > 0 || this.rings.length > 0
  }

  /**
   * Clean up all animations
   */
  dispose(): void {
    for (const particle of this.particles) {
      this.scene.remove(particle.mesh)
      particle.mesh.geometry.dispose()
      ;(particle.mesh.material as THREE.Material).dispose()
    }
    this.particles.length = 0

    for (const ring of this.rings) {
      this.scene.remove(ring.mesh)
      ring.mesh.geometry.dispose()
      ;(ring.mesh.material as THREE.Material).dispose()
    }
    this.rings.length = 0

    this.particleGeometry.dispose()
    this.ringGeometry.dispose()
  }
}
