import * as THREE from 'three';
import { clone as cloneSkinned } from 'three/examples/jsm/utils/SkeletonUtils.js';

export interface PlayerGestureState {
  doorReach: number;
  holdingBook: boolean;
  climbingStairs: boolean;
}

/**
 * Player character avatar powered by `teacher.glb` (cloned with SkeletonUtils).
 * Uses the clean, anatomically correct exported skeletal animation (`ArmatureAction.001`)
 * WITHOUT raw Euler bone twists — natural posture in FPP, mirrors, and TPP!
 */
export class PlayerAvatar {
  public readonly root: THREE.Group;
  private model: THREE.Object3D | null = null;
  private headMeshes: THREE.Mesh[] = [];
  private bookMesh: THREE.Group | null = null;
  private mixer: THREE.AnimationMixer | null = null;
  private walkAction: THREE.AnimationAction | null = null;
  private baseScale = 1.0;
  private yOffset = 0.0;
  private idleTime = 0;
  private isWalking = false;
  private isSprinting = false;
  private currentYaw = 0;

  constructor() {
    this.root = new THREE.Group();
    this.root.name = 'PlayerAvatarRoot';
    this.root.visible = false;
  }

  private createHeldBook(): THREE.Group {
    const grp = new THREE.Group();
    const coverMat = new THREE.MeshStandardMaterial({ color: '#1e3a5f', roughness: 0.78 });
    const pageMat = new THREE.MeshStandardMaterial({ color: '#faf3e0', roughness: 0.92 });
    const spine = new THREE.Mesh(new THREE.BoxGeometry(0.035, 0.02, 0.21), coverMat);
    const lCov = new THREE.Mesh(new THREE.BoxGeometry(0.14, 0.012, 0.21), coverMat);
    lCov.position.set(-0.078, 0.018, 0); lCov.rotation.z = 0.28;
    const rCov = new THREE.Mesh(new THREE.BoxGeometry(0.14, 0.012, 0.21), coverMat);
    rCov.position.set(0.078, 0.018, 0); rCov.rotation.z = -0.28;
    const lPg = new THREE.Mesh(new THREE.BoxGeometry(0.128, 0.02, 0.19), pageMat);
    lPg.position.set(-0.074, 0.03, 0); lPg.rotation.z = 0.28;
    const rPg = new THREE.Mesh(new THREE.BoxGeometry(0.128, 0.02, 0.19), pageMat);
    rPg.position.set(0.074, 0.03, 0); rPg.rotation.z = -0.28;
    grp.add(spine, lCov, rCov, lPg, rPg);
    grp.visible = false;
    return grp;
  }

  public attachFromTemplate(gltfScene: THREE.Object3D, animations: THREE.AnimationClip[]): void {
    const cloned = cloneSkinned(gltfScene);
    this.model = cloned;
    this.headMeshes = [];

    cloned.scale.setScalar(1);
    cloned.position.set(0, 0, 0);
    cloned.updateMatrixWorld(true);

    const meshBox = new THREE.Box3();
    cloned.traverse((child) => {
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

    const desiredHeight = 1.98;
    this.baseScale = desiredHeight / measuredHeight;
    cloned.scale.setScalar(this.baseScale);
    cloned.updateMatrixWorld(true);

    const scaledBox = new THREE.Box3();
    cloned.traverse((child) => {
      if ((child as THREE.Mesh).isMesh) {
        const m = child as THREE.Mesh;
        if (m.geometry.boundingBox) {
          scaledBox.union(m.geometry.boundingBox.clone().applyMatrix4(m.matrixWorld));
        }
      }
    });
    this.yOffset = Number.isFinite(scaledBox.min.y) ? -scaledBox.min.y : 0;
    cloned.position.y = this.yOffset;

    const headKeywords = ['head', 'hair', 'eye', 'teeth', 'glass', 'beard', 'brow', 'lash', 'tongue', 'ear'];
    const outfitKeywords = ['top', 'shirt', 'jacket', 'coat', 'blazer', 'suit', 'outfit', 'torso'];

    cloned.traverse((child) => {
      if (!(child as THREE.Mesh).isMesh) return;
      const mesh = child as THREE.Mesh;
      mesh.castShadow = true;
      mesh.receiveShadow = true;
      mesh.frustumCulled = false;

      const lname = (mesh.name || '').toLowerCase();
      if (headKeywords.some((k) => lname.includes(k))) {
        this.headMeshes.push(mesh);
      }

      const mats = Array.isArray(mesh.material) ? mesh.material : [mesh.material];
      const nextMats = mats.map((mat) => {
        const sm = mat as THREE.MeshStandardMaterial;
        const mn = (sm.name || '').toLowerCase();
        if (outfitKeywords.some((k) => lname.includes(k) || mn.includes(k)) && 'color' in sm) {
          const dup = sm.clone();
          dup.color.multiply(new THREE.Color('#6b93c9'));
          dup.roughness = Math.max(dup.roughness, 0.72);
          return dup;
        }
        return mat;
      });
      mesh.material = Array.isArray(mesh.material) ? nextMats : nextMats[0];
    });

    this.root.add(cloned);
    this.bookMesh = this.createHeldBook();
    this.bookMesh.position.set(0, 1.18, 0.34);
    this.bookMesh.rotation.x = 0.44;
    this.root.add(this.bookMesh);
    this.root.visible = true;

    if (animations.length > 0) {
      this.mixer = new THREE.AnimationMixer(cloned);
      this.walkAction = this.mixer.clipAction(animations[0]);
      this.walkAction.setLoop(THREE.LoopRepeat, Infinity);
      this.walkAction.play();
      this.walkAction.paused = true;
      this.walkAction.time = 0.22;
      this.mixer.update(0.016);
    }
  }

  public setHeadVisible(visible: boolean): void {
    for (let i = 0; i < this.headMeshes.length; i++) {
      this.headMeshes[i].visible = visible;
    }
  }

  public update(
    dt: number,
    x: number,
    footY: number,
    z: number,
    yaw: number,
    moving: boolean,
    sprinting: boolean,
    seated: boolean,
    viewMode: 'fpp' | 'tpp',
    gesture?: PlayerGestureState
  ): void {
    if (!this.model) return;
    this.idleTime += dt;

    const backOffset = viewMode === 'fpp' ? 0.24 : 0.0;
    const ax = x + Math.sin(yaw) * backOffset;
    const az = z + Math.cos(yaw) * backOffset;
    const ay = seated ? footY - 0.36 : footY;
    this.root.position.set(ax, ay, az);

    const targetYaw = yaw + Math.PI;
    let diff = targetYaw - this.currentYaw;
    while (diff > Math.PI) diff -= Math.PI * 2;
    while (diff < -Math.PI) diff += Math.PI * 2;
    this.currentYaw += diff * Math.min(1, dt * 16);
    this.root.rotation.y = this.currentYaw;

    this.setHeadVisible(viewMode === 'tpp');

    if (moving !== this.isWalking || sprinting !== this.isSprinting) {
      this.isWalking = moving;
      this.isSprinting = sprinting;
      if (this.walkAction) {
        if (moving && !seated) {
          this.walkAction.paused = false;
          this.walkAction.setEffectiveTimeScale(sprinting ? 1.48 : 1.15);
          this.walkAction.setEffectiveWeight(1.0);
        } else {
          this.walkAction.paused = true;
          this.walkAction.time = 0.22;
        }
      }
    }

    if (this.mixer) {
      this.mixer.update(dt);
    }

    if (this.bookMesh) {
      this.bookMesh.visible = Boolean(gesture?.holdingBook);
    }

    if (!moving) {
      const breath = Math.sin(this.idleTime * 2.0) * 0.008;
      this.model.scale.set(this.baseScale, this.baseScale * (1 + breath * 0.4), this.baseScale);
      this.model.position.y = this.yOffset;
    } else {
      this.model.scale.setScalar(this.baseScale);
      this.model.position.y = this.yOffset;
    }
  }
}
