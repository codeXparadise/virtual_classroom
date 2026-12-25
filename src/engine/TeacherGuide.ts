import * as THREE from 'three';

interface RigBones {
  spine?: THREE.Object3D;
  spine1?: THREE.Object3D;
  neck?: THREE.Object3D;
  head?: THREE.Object3D;
  leftArm?: THREE.Object3D;
  leftForeArm?: THREE.Object3D;
  leftHand?: THREE.Object3D;
  rightArm?: THREE.Object3D;
  rightForeArm?: THREE.Object3D;
  rightHand?: THREE.Object3D;
  leftUpLeg?: THREE.Object3D;
  leftLeg?: THREE.Object3D;
  rightUpLeg?: THREE.Object3D;
  rightLeg?: THREE.Object3D;
}

export type TeacherGestureState = {
  talking: boolean;
  doorReach: number;      // 0..1 smooth right-arm reach when near opening door
  holdingBook: boolean;   // holding an open book in front of hands
  climbingStairs: boolean;// elevated stride + forward lean when climbing/descending
};

/**
 * Controls the rigged 3D teacher guide (`teacher.glb`).
 * - Full skeletal animation mixer for realistic walk cycle.
 * - Procedural bone-layered natural behaviors:
 *   talking hand gestures, head nods, door-opening arm reach, holding a library book,
 *   and stair-climbing stride/lean.
 */
export class TeacherGuide {
  public readonly root: THREE.Group;
  private model: THREE.Object3D | null = null;
  private mixer: THREE.AnimationMixer | null = null;
  private walkAction: THREE.AnimationAction | null = null;
  private bones: RigBones = {};
  private bookMesh: THREE.Group | null = null;
  private isWalking = false;
  private idleTime = 0;
  private targetYaw = 0;
  private currentYaw = 0;
  private baseScale = 1.0;
  private yOffset = 0.0;
  private doorReachSmooth = 0;
  private bookHoldSmooth = 0;
  private talkSmooth = 0;
  private stairSmooth = 0;

  // Scratch Euler / Quat to apply subtle additive pose deltas cleanly after AnimationMixer
  private readonly _dq = new THREE.Quaternion();
  private readonly _de = new THREE.Euler();

  constructor() {
    this.root = new THREE.Group();
    this.root.name = 'TeacherGuideRoot';
  }

  private findRigBones(root: THREE.Object3D): RigBones {
    const b: RigBones = {};
    root.traverse((obj) => {
      switch (obj.name) {
        case 'Spine': b.spine = obj; break;
        case 'Spine1': b.spine1 = obj; break;
        case 'Neck': b.neck = obj; break;
        case 'Head': b.head = obj; break;
        case 'LeftArm': b.leftArm = obj; break;
        case 'LeftForeArm': b.leftForeArm = obj; break;
        case 'LeftHand': b.leftHand = obj; break;
        case 'RightArm': b.rightArm = obj; break;
        case 'RightForeArm': b.rightForeArm = obj; break;
        case 'RightHand': b.rightHand = obj; break;
        case 'LeftUpLeg': b.leftUpLeg = obj; break;
        case 'LeftLeg': b.leftLeg = obj; break;
        case 'RightUpLeg': b.rightUpLeg = obj; break;
        case 'RightLeg': b.rightLeg = obj; break;
      }
    });
    return b;
  }

  private createHeldBook(): THREE.Group {
    const grp = new THREE.Group();
    const coverMat = new THREE.MeshStandardMaterial({ color: '#7c2d12', roughness: 0.78 });
    const pageMat = new THREE.MeshStandardMaterial({ color: '#faf3e0', roughness: 0.92 });
    const spine = new THREE.Mesh(new THREE.BoxGeometry(0.04, 0.025, 0.24), coverMat);
    const leftCover = new THREE.Mesh(new THREE.BoxGeometry(0.16, 0.015, 0.24), coverMat);
    leftCover.position.set(-0.09, 0.02, 0);
    leftCover.rotation.z = 0.28;
    const rightCover = new THREE.Mesh(new THREE.BoxGeometry(0.16, 0.015, 0.24), coverMat);
    rightCover.position.set(0.09, 0.02, 0);
    rightCover.rotation.z = -0.28;
    const leftPages = new THREE.Mesh(new THREE.BoxGeometry(0.145, 0.025, 0.22), pageMat);
    leftPages.position.set(-0.085, 0.035, 0);
    leftPages.rotation.z = 0.28;
    const rightPages = new THREE.Mesh(new THREE.BoxGeometry(0.145, 0.025, 0.22), pageMat);
    rightPages.position.set(0.085, 0.035, 0);
    rightPages.rotation.z = -0.28;
    grp.add(spine, leftCover, rightCover, leftPages, rightPages);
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

    const desiredHeight = 2.38;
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
    this.bones = this.findRigBones(gltfScene);
    this.bookMesh = this.createHeldBook();
    this.bookMesh.position.set(0, 1.38, 0.44);
    this.bookMesh.rotation.x = 0.42;
    this.root.add(this.bookMesh);

    if (animations.length > 0) {
      this.mixer = new THREE.AnimationMixer(gltfScene);
      const clip = animations[0];
      this.walkAction = this.mixer.clipAction(clip);
      this.walkAction.setLoop(THREE.LoopRepeat, Infinity);
      this.walkAction.play();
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
        this.walkAction.setEffectiveTimeScale(1.15);
        this.walkAction.setEffectiveWeight(1.0);
      } else {
        this.walkAction.paused = true;
        this.walkAction.time = 0.22;
      }
    }
  }

  private addBoneDelta(bone: THREE.Object3D | undefined, rx: number, ry: number, rz: number): void {
    if (!bone) return;
    this._de.set(rx, ry, rz);
    this._dq.setFromEuler(this._de);
    bone.quaternion.multiply(this._dq);
  }

  public update(delta: number, gesture?: TeacherGestureState): void {
    const dt = Math.min(delta, 0.05);
    this.idleTime += dt;

    // Smooth shortest-angle yaw interpolation
    let diff = this.targetYaw - this.currentYaw;
    while (diff > Math.PI) diff -= Math.PI * 2;
    while (diff < -Math.PI) diff += Math.PI * 2;
    this.currentYaw += diff * Math.min(1, dt * 6.5);
    this.root.rotation.y = this.currentYaw;

    // Update base skeletal clip first
    if (this.mixer) {
      this.mixer.update(dt);
    }

    // Smooth gesture weights
    const talkTarget = gesture?.talking ? 1 : 0;
    const doorTarget = gesture?.doorReach ?? 0;
    const bookTarget = gesture?.holdingBook ? 1 : 0;
    const stairTarget = gesture?.climbingStairs ? 1 : 0;
    this.talkSmooth = THREE.MathUtils.lerp(this.talkSmooth, talkTarget, Math.min(1, dt * 5));
    this.doorReachSmooth = THREE.MathUtils.lerp(this.doorReachSmooth, doorTarget, Math.min(1, dt * 7));
    this.bookHoldSmooth = THREE.MathUtils.lerp(this.bookHoldSmooth, bookTarget, Math.min(1, dt * 6));
    this.stairSmooth = THREE.MathUtils.lerp(this.stairSmooth, stairTarget, Math.min(1, dt * 6));

    const t = this.idleTime;

    // 1. Subtle natural head nod & breathing sway (always alive!)
    this.addBoneDelta(this.bones.head, Math.sin(t * 1.9) * 0.035, Math.sin(t * 0.85) * 0.06, 0);
    this.addBoneDelta(this.bones.spine1, Math.sin(t * 1.6) * 0.015, 0, Math.sin(t * 0.9) * 0.01);

    // 2. Expressive talking / welcoming hand gestures!
    if (this.talkSmooth > 0.02) {
      const w = this.talkSmooth;
      const g1 = Math.sin(t * 3.4);
      const g2 = Math.cos(t * 2.6);
      this.addBoneDelta(this.bones.rightArm, (-0.52 + g1 * 0.16) * w, 0, (-0.18 + g2 * 0.08) * w);
      this.addBoneDelta(this.bones.rightForeArm, (-0.75 + g2 * 0.22) * w, 0, 0);
      this.addBoneDelta(this.bones.leftArm, (-0.36 + g2 * 0.14) * w, 0, (0.16 - g1 * 0.06) * w);
      this.addBoneDelta(this.bones.leftForeArm, (-0.58 + g1 * 0.18) * w, 0, 0);
      this.addBoneDelta(this.bones.head, Math.sin(t * 4.2) * 0.055 * w, Math.cos(t * 1.8) * 0.08 * w, 0);
    }

    // 3. Smooth right-arm door-opening reach gesture!
    if (this.doorReachSmooth > 0.02) {
      const w = this.doorReachSmooth;
      this.addBoneDelta(this.bones.rightArm, -1.05 * w, 0.14 * w, 0.12 * w);
      this.addBoneDelta(this.bones.rightForeArm, -0.35 * w, 0, 0);
      this.addBoneDelta(this.bones.spine, 0.08 * w, -0.1 * w, 0);
    }

    // 4. Holding & reading a book from the Library!
    if (this.bookHoldSmooth > 0.02) {
      const w = this.bookHoldSmooth;
      this.addBoneDelta(this.bones.leftArm, -0.68 * w, -0.25 * w, 0.18 * w);
      this.addBoneDelta(this.bones.leftForeArm, -0.82 * w, 0.22 * w, 0);
      this.addBoneDelta(this.bones.rightArm, -0.68 * w, 0.25 * w, -0.18 * w);
      this.addBoneDelta(this.bones.rightForeArm, -0.82 * w, -0.22 * w, 0);
      this.addBoneDelta(this.bones.head, 0.24 * w, 0, 0);
    }
    if (this.bookMesh) {
      this.bookMesh.visible = this.bookHoldSmooth > 0.15;
    }

    // 5. Stair-climbing posture: slight forward lean & extra knee lift!
    if (this.stairSmooth > 0.02 && this.isWalking) {
      const w = this.stairSmooth;
      const stride = Math.sin(t * 8.2);
      this.addBoneDelta(this.bones.spine, 0.18 * w, 0, 0);
      this.addBoneDelta(this.bones.leftUpLeg, -Math.max(0, stride) * 0.28 * w, 0, 0);
      this.addBoneDelta(this.bones.leftLeg, Math.max(0, stride) * 0.34 * w, 0, 0);
      this.addBoneDelta(this.bones.rightUpLeg, -Math.max(0, -stride) * 0.28 * w, 0, 0);
      this.addBoneDelta(this.bones.rightLeg, Math.max(0, -stride) * 0.34 * w, 0, 0);
    }

    if (this.model && !this.isWalking) {
      const breath = Math.sin(t * 2.0) * 0.01;
      this.model.scale.set(
        this.baseScale,
        this.baseScale * (1 + breath * 0.45),
        this.baseScale
      );
      this.model.position.y = this.yOffset;
    } else if (this.model) {
      this.model.scale.setScalar(this.baseScale);
    }
  }
}
