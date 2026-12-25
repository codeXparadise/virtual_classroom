import * as THREE from 'three';

export type TeacherGestureState = {
  talking: boolean;
  doorReach: number;
  holdingBook: boolean;
  climbingStairs: boolean;
};

/**
 * Controls the rigged 3D teacher guide (`teacher.glb`).
 * Uses the clean, anatomically correct exported skeletal animation (`ArmatureAction.001`)
 * WITHOUT raw local Euler bone overrides (which previously twisted the arms above the head!).
 */
export class TeacherGuide {
  public readonly root: THREE.Group;
  private model: THREE.Object3D | null = null;
  private mixer: THREE.AnimationMixer | null = null;
  private walkAction: THREE.AnimationAction | null = null;
  private bookMesh: THREE.Group | null = null;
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

  private createHeldBook(): THREE.Group {
    const grp = new THREE.Group();
    const coverMat = new THREE.MeshStandardMaterial({ color: '#7c2d12', roughness: 0.78 });
    const pageMat = new THREE.MeshStandardMaterial({ color: '#faf3e0', roughness: 0.92 });
    const spine = new THREE.Mesh(new THREE.BoxGeometry(0.04, 0.025, 0.24), coverMat);
    const lCov = new THREE.Mesh(new THREE.BoxGeometry(0.16, 0.015, 0.24), coverMat);
    lCov.position.set(-0.09, 0.02, 0); lCov.rotation.z = 0.28;
    const rCov = new THREE.Mesh(new THREE.BoxGeometry(0.16, 0.015, 0.24), coverMat);
    rCov.position.set(0.09, 0.02, 0); rCov.rotation.z = -0.28;
    const lPg = new THREE.Mesh(new THREE.BoxGeometry(0.145, 0.025, 0.22), pageMat);
    lPg.position.set(-0.085, 0.035, 0); lPg.rotation.z = 0.28;
    const rPg = new THREE.Mesh(new THREE.BoxGeometry(0.145, 0.025, 0.22), pageMat);
    rPg.position.set(0.085, 0.035, 0); rPg.rotation.z = -0.28;
    grp.add(spine, lCov, rCov, lPg, rPg);
    grp.visible = false;
    return grp;
  }

  public attachModel(gltfScene: THREE.Object3D, animations: THREE.AnimationClip[]): void {
    this.model = gltfScene;

    gltfScene.scale.setScalar(1);
    gltfScene.position.set(0, 0, 0);
    gltfScene.updateMatrixWorld(true);

    const meshBox = new THREE.Box3();
    gltfScene.traverse((child) => {
      if ((child as THREE.Mesh).isMesh) {
        const m = child as THREE.Mesh;
        m.geometry.computeBoundingBox();
        if (m.geometry.boundingBox) {
          meshBox.union(m.geometry.boundingBox.clone().applyMatrix4(m.matrixWorld));
        }
      }
    });

    const size = new THREE.Vector3();
    meshBox.getSize(size);
    const measuredHeight = size.y > 0.2 ? size.y : 1.75;

    const desiredHeight = 2.18;
    this.baseScale = desiredHeight / measuredHeight;
    gltfScene.scale.setScalar(this.baseScale);
    gltfScene.updateMatrixWorld(true);

    const scaledBox = new THREE.Box3();
    gltfScene.traverse((child) => {
      if ((child as THREE.Mesh).isMesh) {
        const m = child as THREE.Mesh;
        if (m.geometry.boundingBox) {
          scaledBox.union(m.geometry.boundingBox.clone().applyMatrix4(m.matrixWorld));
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
    this.bookMesh = this.createHeldBook();
    this.bookMesh.position.set(0, 1.32, 0.36);
    this.bookMesh.rotation.x = 0.42;
    this.root.add(this.bookMesh);

    if (animations.length > 0) {
      this.mixer = new THREE.AnimationMixer(gltfScene);
      const clip = animations[0];
      this.walkAction = this.mixer.clipAction(clip);
      this.walkAction.setLoop(THREE.LoopRepeat, Infinity);
      this.walkAction.play();
      // Start at a relaxed, completely natural standing frame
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
        this.walkAction.setEffectiveTimeScale(1.12);
        this.walkAction.setEffectiveWeight(1.0);
      } else {
        this.walkAction.paused = true;
        this.walkAction.time = 0.22;
      }
    }
  }

  public update(delta: number, gesture?: TeacherGestureState): void {
    const dt = Math.min(delta, 0.05);
    this.idleTime += dt;

    let diff = this.targetYaw - this.currentYaw;
    while (diff > Math.PI) diff -= Math.PI * 2;
    while (diff < -Math.PI) diff += Math.PI * 2;
    this.currentYaw += diff * Math.min(1, dt * 6.5);
    this.root.rotation.y = this.currentYaw;

    if (this.mixer) {
      this.mixer.update(dt);
    }

    if (this.bookMesh) {
      this.bookMesh.visible = Boolean(gesture?.holdingBook);
    }

    // Subtle natural alive breathing & gentle attentive tilt when presenting/talking
    if (this.model && !this.isWalking) {
      const breath = Math.sin(this.idleTime * 2.0) * 0.01;
      const talkBob = gesture?.talking ? Math.sin(this.idleTime * 3.1) * 0.008 : 0;
      this.model.scale.set(
        this.baseScale,
        this.baseScale * (1 + breath * 0.45 + talkBob),
        this.baseScale
      );
      this.model.position.y = this.yOffset;
    } else if (this.model) {
      this.model.scale.setScalar(this.baseScale);
      this.model.position.y = this.yOffset;
    }
  }
}
