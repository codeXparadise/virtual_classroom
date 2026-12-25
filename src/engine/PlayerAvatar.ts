import * as THREE from 'three';
import { clone as cloneSkinned } from 'three/examples/jsm/utils/SkeletonUtils.js';

interface AvatarBones {
  spine?: THREE.Object3D;
  head?: THREE.Object3D;
  leftArm?: THREE.Object3D;
  leftForeArm?: THREE.Object3D;
  rightArm?: THREE.Object3D;
  rightForeArm?: THREE.Object3D;
  leftUpLeg?: THREE.Object3D;
  leftLeg?: THREE.Object3D;
  rightUpLeg?: THREE.Object3D;
  rightLeg?: THREE.Object3D;
}

export interface PlayerGestureState {
  doorReach: number;       // 0..1 smooth right-arm reach when passing through an opening door
  holdingBook: boolean;    // visible 3D open book held in both hands when reading a library book
  climbingStairs: boolean; // higher knee lift + forward torso lean on stairs
}

/**
 * Player character avatar powered by `teacher.glb` (cloned with SkeletonUtils
 * so it has its own independent skeleton, animation mixer, and blazer tint).
 * - Visible when looking down in FPP and in real-time washroom Reflector mirrors.
 * - Full third-person character visible when switching to TPP view mode.
 * - Procedural bone-layered animations: sitting, holding book, door-opening reach & stair climb.
 */
export class PlayerAvatar {
  public readonly root: THREE.Group;
  private model: THREE.Object3D | null = null;
  private headMeshes: THREE.Mesh[] = [];
  private bones: AvatarBones = {};
  private bookMesh: THREE.Group | null = null;
  private mixer: THREE.AnimationMixer | null = null;
  private walkAction: THREE.AnimationAction | null = null;
  private baseScale = 1.0;
  private yOffset = 0.0;
  private idleTime = 0;
  private isWalking = false;
  private isSprinting = false;
  private currentYaw = 0;
  private seatSmooth = 0;
  private doorSmooth = 0;
  private bookSmooth = 0;
  private stairSmooth = 0;
  private readonly _dq = new THREE.Quaternion();
  private readonly _de = new THREE.Euler();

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
      switch (child.name) {
        case 'Spine': this.bones.spine = child; break;
        case 'Head': this.bones.head = child; break;
        case 'LeftArm': this.bones.leftArm = child; break;
        case 'LeftForeArm': this.bones.leftForeArm = child; break;
        case 'RightArm': this.bones.rightArm = child; break;
        case 'RightForeArm': this.bones.rightForeArm = child; break;
        case 'LeftUpLeg': this.bones.leftUpLeg = child; break;
        case 'LeftLeg': this.bones.leftLeg = child; break;
        case 'RightUpLeg': this.bones.rightUpLeg = child; break;
        case 'RightLeg': this.bones.rightLeg = child; break;
      }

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
    this.bookMesh.position.set(0, 1.18, 0.36);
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

  private addBoneDelta(bone: THREE.Object3D | undefined, rx: number, ry: number, rz: number): void {
    if (!bone) return;
    this._de.set(rx, ry, rz);
    this._dq.setFromEuler(this._de);
    bone.quaternion.multiply(this._dq);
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
    const ay = seated ? footY - 0.38 : footY;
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

    // Smooth procedural gesture weights
    this.seatSmooth = THREE.MathUtils.lerp(this.seatSmooth, seated ? 1 : 0, Math.min(1, dt * 7));
    this.doorSmooth = THREE.MathUtils.lerp(this.doorSmooth, gesture?.doorReach ?? 0, Math.min(1, dt * 8));
    this.bookSmooth = THREE.MathUtils.lerp(this.bookSmooth, gesture?.holdingBook ? 1 : 0, Math.min(1, dt * 6));
    this.stairSmooth = THREE.MathUtils.lerp(this.stairSmooth, gesture?.climbingStairs ? 1 : 0, Math.min(1, dt * 6));

    // 1. Seated posture (thighs forward, knees bent 90°, arms resting comfortably on lap)
    if (this.seatSmooth > 0.02) {
      const w = this.seatSmooth;
      this.addBoneDelta(this.bones.leftUpLeg, -1.42 * w, 0, 0.06 * w);
      this.addBoneDelta(this.bones.leftLeg, 1.46 * w, 0, 0);
      this.addBoneDelta(this.bones.rightUpLeg, -1.42 * w, 0, -0.06 * w);
      this.addBoneDelta(this.bones.rightLeg, 1.46 * w, 0, 0);
      this.addBoneDelta(this.bones.leftArm, -0.45 * w, 0, 0.14 * w);
      this.addBoneDelta(this.bones.leftForeArm, -0.68 * w, 0, 0);
      this.addBoneDelta(this.bones.rightArm, -0.45 * w, 0, -0.14 * w);
      this.addBoneDelta(this.bones.rightForeArm, -0.68 * w, 0, 0);
    }

    // 2. Door-opening right-hand reach
    if (this.doorSmooth > 0.02 && !seated) {
      const w = this.doorSmooth;
      this.addBoneDelta(this.bones.rightArm, -1.0 * w, 0.12 * w, 0.1 * w);
      this.addBoneDelta(this.bones.rightForeArm, -0.32 * w, 0, 0);
      this.addBoneDelta(this.bones.spine, 0.07 * w, -0.08 * w, 0);
    }

    // 3. Holding open library book
    if (this.bookSmooth > 0.02) {
      const w = this.bookSmooth;
      this.addBoneDelta(this.bones.leftArm, -0.66 * w, -0.22 * w, 0.16 * w);
      this.addBoneDelta(this.bones.leftForeArm, -0.8 * w, 0.2 * w, 0);
      this.addBoneDelta(this.bones.rightArm, -0.66 * w, 0.22 * w, -0.16 * w);
      this.addBoneDelta(this.bones.rightForeArm, -0.8 * w, -0.2 * w, 0);
      this.addBoneDelta(this.bones.head, 0.22 * w, 0, 0);
    }
    if (this.bookMesh) {
      this.bookMesh.visible = this.bookSmooth > 0.15;
    }

    // 4. Stair-climbing stride & forward lean
    if (this.stairSmooth > 0.02 && moving && !seated) {
      const w = this.stairSmooth;
      const stride = Math.sin(this.idleTime * (sprinting ? 10.6 : 8.0));
      this.addBoneDelta(this.bones.spine, 0.16 * w, 0, 0);
      this.addBoneDelta(this.bones.leftUpLeg, -Math.max(0, stride) * 0.26 * w, 0, 0);
      this.addBoneDelta(this.bones.leftLeg, Math.max(0, stride) * 0.32 * w, 0, 0);
      this.addBoneDelta(this.bones.rightUpLeg, -Math.max(0, -stride) * 0.26 * w, 0, 0);
      this.addBoneDelta(this.bones.rightLeg, Math.max(0, -stride) * 0.32 * w, 0, 0);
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
