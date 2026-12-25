import * as THREE from 'three';
import { clone as cloneSkinned } from 'three/examples/jsm/utils/SkeletonUtils.js';

/**
 * Player character avatar powered by `teacher.glb` (cloned with SkeletonUtils
 * so it has its own independent skeleton, animation mixer, and blazer tint).
 * - Visible when looking down in FPP and in real-time washroom Reflector mirrors.
 * - Full third-person character visible when switching to TPP view mode.
 */
export class PlayerAvatar {
  public readonly root: THREE.Group;
  private model: THREE.Object3D | null = null;
  private headMeshes: THREE.Mesh[] = [];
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

  public attachFromTemplate(gltfScene: THREE.Object3D, animations: THREE.AnimationClip[]): void {
    const cloned = cloneSkinned(gltfScene);
    this.model = cloned;
    this.headMeshes = [];

    cloned.scale.setScalar(1);
    cloned.position.set(0, 0, 0);
    cloned.updateMatrixWorld(true);

    // Measure actual mesh vertex bounds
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

    // Match player eye height (~1.88m) so head/eyes sit cleanly at camera height (~1.96m top)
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

      // Clone & subtly tint outfit material so player stands out distinctly from the teacher guide
      const mats = Array.isArray(mesh.material) ? mesh.material : [mesh.material];
      const nextMats = mats.map((mat) => {
        const sm = mat as THREE.MeshStandardMaterial;
        const mn = (sm.name || '').toLowerCase();
        if (
          outfitKeywords.some((k) => lname.includes(k) || mn.includes(k)) &&
          'color' in sm
        ) {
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
    viewMode: 'fpp' | 'tpp'
  ): void {
    if (!this.model) return;
    this.idleTime += dt;

    // In FPP, tuck avatar slightly behind eye line so looking straight forward never clips torso,
    // while looking down shows jacket/legs and washroom mirrors show the full avatar!
    const backOffset = viewMode === 'fpp' ? 0.24 : 0.0;
    const ax = x + Math.sin(yaw) * backOffset;
    const az = z + Math.cos(yaw) * backOffset;
    const ay = seated ? footY - 0.35 : footY;
    this.root.position.set(ax, ay, az);

    // glTF avatar forward axis is +Z; camera forward is (-sin(yaw), 0, -cos(yaw))
    const targetYaw = yaw + Math.PI;
    let diff = targetYaw - this.currentYaw;
    while (diff > Math.PI) diff -= Math.PI * 2;
    while (diff < -Math.PI) diff += Math.PI * 2;
    this.currentYaw += diff * Math.min(1, dt * 16);
    this.root.rotation.y = this.currentYaw;

    // Hide head in FPP during main render (mirror Reflector temporarily shows head!)
    this.setHeadVisible(viewMode === 'tpp');

    if (moving !== this.isWalking || sprinting !== this.isSprinting) {
      this.isWalking = moving;
      this.isSprinting = sprinting;
      if (this.walkAction) {
        if (moving) {
          this.walkAction.paused = false;
          this.walkAction.setEffectiveTimeScale(sprinting ? 1.55 : 1.18);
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

    if (!moving) {
      const breath = Math.sin(this.idleTime * 2.0) * 0.008;
      this.model.scale.set(this.baseScale, this.baseScale * (1 + breath * 0.4), this.baseScale);
      this.model.position.y = this.yOffset;
    } else {
      this.model.scale.setScalar(this.baseScale);
    }
  }
}
