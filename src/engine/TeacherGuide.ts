import * as THREE from 'three';

/**
 * Controls the rigged 3D teacher guide (`teacher.glb`).
 * - Scaled accurately to grand neoclassical campus proportions (~2.35m visual height).
 * - Uses its exported skeletal walk cycle while walking ahead of the visitor.
 * - Turns smoothly to wait/face the visitor and gently breathes when presenting.
 */
export class TeacherGuide {
  public readonly root: THREE.Group;
  private model: THREE.Object3D | null = null;
  private mixer: THREE.AnimationMixer | null = null;
  private walkAction: THREE.AnimationAction | null = null;
  private isWalking = false;
  private idleTime = 0;
  private targetYaw = 0;
  private currentYaw = 0;
  private baseScale = 1.0;
  private yOffset = 0.0;

  constructor() {
    this.root = new THREE.Group();
    this.root.name = 'TeacherGuideRoot';
  }

  public attachModel(gltfScene: THREE.Object3D, animations: THREE.AnimationClip[]): void {
    this.model = gltfScene;

    // Reset before measuring so scale is accurate
    gltfScene.scale.setScalar(1);
    gltfScene.position.set(0, 0, 0);
    gltfScene.updateMatrixWorld(true);

    // Measure actual mesh vertex bounds (more reliable than armature Box3)
    const meshBox = new THREE.Box3();
    gltfScene.traverse((child) => {
      if ((child as THREE.Mesh).isMesh) {
        const m = child as THREE.Mesh;
        m.geometry.computeBoundingBox();
        if (m.geometry.boundingBox) {
          const b = m.geometry.boundingBox.clone().applyMatrix4(m.matrixWorld);
          meshBox.union(b);
        }
      }
    });

    const size = new THREE.Vector3();
    meshBox.getSize(size);
    const measuredHeight = size.y > 0.2 ? size.y : 1.75;

    // Campus doorways are ~3.15m tall, so 2.38m gives realistic strong presence in FP view
    const desiredHeight = 2.38;
    this.baseScale = desiredHeight / measuredHeight;
    gltfScene.scale.setScalar(this.baseScale);
    gltfScene.updateMatrixWorld(true);

    // Ground shoes strictly onto y = 0
    const scaledBox = new THREE.Box3();
    gltfScene.traverse((child) => {
      if ((child as THREE.Mesh).isMesh) {
        const m = child as THREE.Mesh;
        if (m.geometry.boundingBox) {
          const b = m.geometry.boundingBox.clone().applyMatrix4(m.matrixWorld);
          scaledBox.union(b);
        }
      }
    });
    this.yOffset = Number.isFinite(scaledBox.min.y) ? -scaledBox.min.y : 0;
    gltfScene.position.y = this.yOffset;

    gltfScene.traverse((child) => {
      if ((child as THREE.Mesh).isMesh) {
        const mesh = child as THREE.Mesh;
        mesh.castShadow = true;
        mesh.receiveShadow = true;
        mesh.frustumCulled = false;
      }
    });

    this.root.add(gltfScene);

    if (animations.length > 0) {
      this.mixer = new THREE.AnimationMixer(gltfScene);
      const clip = animations[0];
      this.walkAction = this.mixer.clipAction(clip);
      this.walkAction.setLoop(THREE.LoopRepeat, Infinity);
      this.walkAction.play();
      // Start paused at a relaxed neutral stance frame
      this.walkAction.paused = true;
      this.walkAction.time = 0.22;
      this.mixer.update(0.016);
    }
  }

  public setPosition(x: number, y: number, z: number): void {
    this.root.position.set(x, y, z);
  }

  public getPosition(): THREE.Vector3 {
    return this.root.position;
  }

  public facePoint(tx: number, tz: number, instant = false): void {
    const dx = tx - this.root.position.x;
    const dz = tz - this.root.position.z;
    if (Math.hypot(dx, dz) < 0.01) return;
    // Exported Wolf3D/ReadyPlayerMe glTF forward axis is +Z
    this.targetYaw = Math.atan2(dx, dz);
    if (instant) {
      this.currentYaw = this.targetYaw;
      this.root.rotation.y = this.currentYaw;
    }
  }

  public setWalking(walking: boolean): void {
    if (this.isWalking === walking) return;
    this.isWalking = walking;
    if (this.walkAction) {
      if (walking) {
        this.walkAction.paused = false;
        this.walkAction.setEffectiveTimeScale(1.15);
        this.walkAction.setEffectiveWeight(1.0);
      } else {
        this.walkAction.paused = true;
        this.walkAction.time = 0.22;
      }
    }
  }

  public update(delta: number): void {
    const dt = Math.min(delta, 0.05);
    this.idleTime += dt;

    // Smooth shortest-angle yaw interpolation
    let diff = this.targetYaw - this.currentYaw;
    while (diff > Math.PI) diff -= Math.PI * 2;
    while (diff < -Math.PI) diff += Math.PI * 2;
    this.currentYaw += diff * Math.min(1, dt * 6.5);
    this.root.rotation.y = this.currentYaw;

    if (this.mixer) {
      this.mixer.update(dt);
    }

    // Subtle alive breathing & welcoming posture while standing
    if (this.model && !this.isWalking) {
      const breath = Math.sin(this.idleTime * 2.0) * 0.01;
      this.model.scale.set(
        this.baseScale,
        this.baseScale * (1 + breath * 0.45),
        this.baseScale
      );
      this.model.position.y = this.yOffset;
      this.model.rotation.z = Math.sin(this.idleTime * 1.1) * 0.01;
    } else if (this.model) {
      this.model.scale.setScalar(this.baseScale);
      this.model.rotation.z = 0;
    }
  }
}
