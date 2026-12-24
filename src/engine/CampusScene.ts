import * as THREE from 'three';
import { GLTFLoader } from 'three/examples/jsm/loaders/GLTFLoader.js';
import { DRACOLoader } from 'three/examples/jsm/loaders/DRACOLoader.js';
import { Sky } from 'three/examples/jsm/objects/Sky.js';
import {
  buildNavigationWaypoints,
  CAMPUS_LOCATIONS,
  CampusLocation,
  FloorId,
  Vec3Tuple,
} from '../data/campusLocations';
import { FirstPersonController, PlayerPose } from './FirstPersonController';
import { TeacherGuide } from './TeacherGuide';
import { AudioEngine } from './AudioEngine';
import type { InteractionPrompt } from '../components/InteractionModal';
import type { LiftHUDState } from '../components/LiftPanel';

interface AutoDoor {
  obj: THREE.Object3D;
  baseRotY: number;
  openAngle: number;
  currentAngle: number;
  worldPos: THREE.Vector3;
  triggerDist: number;
}

interface LiftDoorPair {
  left: THREE.Object3D | null;
  right: THREE.Object3D | null;
  baseLeftX: number;
  baseRightX: number;
  openAmount: number;
}

interface LiftUnit {
  id: 'west' | 'east';
  label: string;
  cab: THREE.Object3D | null;
  x: number;
  zCenter: number;
  zDoor: number;
  floorY: [number, number, number]; // cab center Y for G, 1, 2
  currentFloor: 0 | 1 | 2;
  targetFloor: 0 | 1 | 2;
  phase: 'idle' | 'doors_opening' | 'doors_open' | 'doors_closing' | 'moving';
  openTimer: number;
  doors: [LiftDoorPair, LiftDoorPair, LiftDoorPair];
}

export interface SceneCallbacks {
  onProgress: (pct: number, status: string) => void;
  onReady: () => void;
  onError: (msg: string) => void;
  onPoseUpdate: (pose: PlayerPose) => void;
  onArrive: (location: CampusLocation) => void;
  onTeacherState: (state: 'idle' | 'guiding' | 'waiting') => void;
  onInteractionPrompt: (prompt: InteractionPrompt | null) => void;
  onAutoFollowChange?: (enabled: boolean) => void;
  onLiftState?: (state: LiftHUDState | null) => void;
}

export class CampusScene {
  private container: HTMLElement;
  private renderer: THREE.WebGLRenderer;
  private scene: THREE.Scene;
  private camera: THREE.PerspectiveCamera;
  private teacher: TeacherGuide;
  private controller: FirstPersonController;
  public readonly audio: AudioEngine;
  private callbacks: SceneCallbacks;

  private sunLight!: THREE.DirectionalLight;
  private clock = new THREE.Clock();
  private rafId = 0;
  private campusMixer: THREE.AnimationMixer | null = null;
  private dustParticles: THREE.Points | null = null;
  private guideTrailGroup: THREE.Group;

  // Proximity auto-opening doors & gates
  private autoDoors: AutoDoor[] = [];
  // Functioning West & East Elevators (sliding doors + moving cab + player carry)
  private lifts: LiftUnit[] = [];
  private lastLiftEmit = 0;
  private carryingLiftId: 'west' | 'east' | null = null;
  // Interactive world props (chairs, books, computers, reception)
  private interactables: { obj: THREE.Object3D; prompt: InteractionPrompt }[] = [];
  private interactRaycaster = new THREE.Raycaster();
  private lastPromptId: string | null = null;
  private currentPrompt: InteractionPrompt | null = null;
  private lastInteractCheck = 0;

  // Teacher real-time walking escort state
  private activePath: Vec3Tuple[] = [];
  private activeCurve: THREE.CatmullRomCurve3 | null = null;
  private activeCurveLen = 1;
  private teacherProgress = 0;
  private activeTarget: CampusLocation | null = null;
  private arrivedAtTarget = false;
  private lastTeacherState: 'idle' | 'guiding' | 'waiting' = 'idle';
  private autoFollow = false;
  private followCameraPos = new THREE.Vector3();
  private followLookPos = new THREE.Vector3();

  private lastPoseEmit = 0;
  private currentFloor: FloorId = 'G';
  private collidables: THREE.Object3D[] = [];
  private boundResize: () => void;
  private disposed = false;

  constructor(container: HTMLElement, callbacks: SceneCallbacks) {
    this.container = container;
    this.callbacks = callbacks;
    this.audio = new AudioEngine();

    this.scene = new THREE.Scene();
    this.scene.background = new THREE.Color('#6b95bc');
    // Subtle realistic depth fog (deeper cool tone — NOT whitish!)
    this.scene.fog = new THREE.FogExp2('#96afc4', 0.0026);

    const w = Math.max(1, container.clientWidth);
    const h = Math.max(1, container.clientHeight);
    this.camera = new THREE.PerspectiveCamera(54, w / h, 0.14, 420);

    const startLoc = CAMPUS_LOCATIONS.main_gate;
    this.camera.position.set(startLoc.camPos.x, startLoc.camPos.y, startLoc.camPos.z);
    this.camera.lookAt(startLoc.lookAt.x, startLoc.lookAt.y, startLoc.lookAt.z);

    this.renderer = new THREE.WebGLRenderer({
      antialias: true,
      powerPreference: 'high-performance',
    });
    this.renderer.setSize(w, h);
    this.renderer.setPixelRatio(Math.min(window.devicePixelRatio || 1, 2));
    this.renderer.shadowMap.enabled = true;
    this.renderer.shadowMap.type = THREE.PCFSoftShadowMap;
    // Lower filmic exposure eliminates whitish/cartoonish washout!
    this.renderer.toneMapping = THREE.ACESFilmicToneMapping;
    this.renderer.toneMappingExposure = 0.78;
    this.renderer.outputColorSpace = THREE.SRGBColorSpace;
    container.appendChild(this.renderer.domElement);

    this.setupRealisticSkyAndLighting();
    this.setupAtmosphericMotes();

    this.guideTrailGroup = new THREE.Group();
    this.guideTrailGroup.name = 'GuideTrail3D';
    this.scene.add(this.guideTrailGroup);

    this.teacher = new TeacherGuide();
    this.scene.add(this.teacher.root);

    this.controller = new FirstPersonController(this.camera, this.renderer.domElement);
    this.controller.onStep = (sprinting) => this.audio.playFootstep(sprinting);
    this.controller.onManualMove = () => {
      if (this.autoFollow) {
        this.autoFollow = false;
        this.callbacks.onAutoFollowChange?.(false);
      }
    };
    this.controller.syncFromCamera(0);
    this.controller.setEnabled(true);

    this.boundResize = this.handleResize.bind(this);
    window.addEventListener('resize', this.boundResize);

    this.loadAssets();
    this.animate();
  }

  private setupRealisticSkyAndLighting(): void {
    // Rich golden late-afternoon atmospheric Sky dome
    const sky = new Sky();
    sky.scale.setScalar(380);
    const skyUniforms = sky.material.uniforms;
    skyUniforms['turbidity'].value = 5.4;
    skyUniforms['rayleigh'].value = 2.05;
    skyUniforms['mieCoefficient'].value = 0.0055;
    skyUniforms['mieDirectionalG'].value = 0.84;

    const sunVec = new THREE.Vector3();
    const phi = THREE.MathUtils.degToRad(90 - 22); // Crisp warm 22deg golden angle
    const theta = THREE.MathUtils.degToRad(-136);
    sunVec.setFromSphericalCoords(1, phi, theta);
    skyUniforms['sunPosition'].value.copy(sunVec);
    this.scene.add(sky);

    // Subtle realistic sky reflections (0.38 avoids chalky washed-out surfaces)
    const pmrem = new THREE.PMREMGenerator(this.renderer);
    const envScene = new THREE.Scene();
    const envSky = new Sky();
    envSky.scale.setScalar(100);
    envSky.material.uniforms['turbidity'].value = 5.2;
    envSky.material.uniforms['rayleigh'].value = 2.0;
    envSky.material.uniforms['mieCoefficient'].value = 0.005;
    envSky.material.uniforms['mieDirectionalG'].value = 0.82;
    envSky.material.uniforms['sunPosition'].value.copy(sunVec);
    envScene.add(envSky);
    const envRT = pmrem.fromScene(envScene, 0.04);
    this.scene.environment = envRT.texture;
    this.scene.environmentIntensity = 0.38;
    pmrem.dispose();

    // Grounded contrast hemisphere fill (cooler sky vs rich earth shadow)
    const hemi = new THREE.HemisphereLight('#a8c9ed', '#3c4a34', 0.56);
    this.scene.add(hemi);

    // Crisp warm key sunlight
    this.sunLight = new THREE.DirectionalLight('#ffdfb8', 2.85);
    this.sunLight.position.copy(sunVec).multiplyScalar(95);
    this.sunLight.castShadow = true;
    this.sunLight.shadow.mapSize.set(2048, 2048);
    this.sunLight.shadow.camera.near = 10;
    this.sunLight.shadow.camera.far = 230;
    const d = 56;
    this.sunLight.shadow.camera.left = -d;
    this.sunLight.shadow.camera.right = d;
    this.sunLight.shadow.camera.top = d;
    this.sunLight.shadow.camera.bottom = -d;
    this.sunLight.shadow.bias = -0.0004;
    this.sunLight.shadow.normalBias = 0.032;
    this.scene.add(this.sunLight);
    this.scene.add(this.sunLight.target);

    // Subtle cool sky shadow fill
    const fill = new THREE.DirectionalLight('#86a9d4', 0.36);
    fill.position.set(55, 28, -45);
    this.scene.add(fill);

    // Warm intimate interior lighting
    const atriumGF = new THREE.PointLight('#ffddaa', 20, 42, 1.5);
    atriumGF.position.set(0, 6.2, 0);
    this.scene.add(atriumGF);

    const atriumF1 = new THREE.PointLight('#ffe5bc', 14, 38, 1.5);
    atriumF1.position.set(0, 12.0, 0);
    this.scene.add(atriumF1);
  }

  private setupAtmosphericMotes(): void {
    const count = 140;
    const positions = new Float32Array(count * 3);
    for (let i = 0; i < count; i++) {
      positions[i * 3] = (Math.random() - 0.5) * 90;
      positions[i * 3 + 1] = 1.0 + Math.random() * 14;
      positions[i * 3 + 2] = -20 + Math.random() * 90;
    }
    const geo = new THREE.BufferGeometry();
    geo.setAttribute('position', new THREE.BufferAttribute(positions, 3));
    const mat = new THREE.PointsMaterial({
      color: '#ffe6b3',
      size: 0.13,
      transparent: true,
      opacity: 0.36,
      depthWrite: false,
    });
    this.dustParticles = new THREE.Points(geo, mat);
    this.scene.add(this.dustParticles);
  }

  private applyAnisotropy(mat: THREE.Material, maxAniso: number): void {
    const m = mat as THREE.MeshStandardMaterial;
    const maps = [m.map, m.normalMap, m.roughnessMap, m.metalnessMap, m.bumpMap];
    for (const tex of maps) {
      if (tex) {
        tex.anisotropy = maxAniso;
        tex.needsUpdate = true;
      }
    }
  }

  private registerAutoDoor(obj: THREE.Object3D): void {
    const n = obj.name;
    const isMainGate = n === 'Main_Gate_L' || n === 'Main_Gate_R';
    const isFrontDoor = n === 'MainDoor_Front_L' || n === 'MainDoor_Front_R';
    const isRoomDoor = n.startsWith('Door_');
    if (!isMainGate && !isFrontDoor && !isRoomDoor) return;

    const worldPos = new THREE.Vector3();
    obj.getWorldPosition(worldPos);
    const isLeft = n.endsWith('_L');
    const swingRad = THREE.MathUtils.degToRad(isMainGate ? 76 : 82);
    const openAngle = isLeft ? swingRad : -swingRad;

    this.autoDoors.push({
      obj,
      baseRotY: obj.rotation.y,
      openAngle,
      currentAngle: 0,
      worldPos,
      triggerDist: isMainGate ? 9.5 : isFrontDoor ? 6.2 : 4.6,
    });
  }

  private registerInteractable(mesh: THREE.Mesh): void {
    const ln = mesh.name.toLowerCase();
    const wp = new THREE.Vector3();
    mesh.getWorldPosition(wp);

    if (ln.includes('bookcase') || ln.includes('bookshelf') || ln.includes('book')) {
      this.interactables.push({
        obj: mesh,
        prompt: {
          id: `book_${mesh.uuid}`,
          kind: 'book',
          label: 'Pick & Read Book',
          title: 'Campus Library Archive',
          pos: { x: wp.x, y: wp.y, z: wp.z },
        },
      });
    } else if (
      (ln.includes('chair') || ln.includes('bench') || ln.includes('seat') || ln.includes('sofa') || ln.includes('stool')) &&
      !ln.includes('wheel')
    ) {
      this.interactables.push({
        obj: mesh,
        prompt: {
          id: `chair_${mesh.uuid}`,
          kind: 'chair',
          label: 'Sit Down',
          title: 'Campus Seating',
          pos: { x: wp.x, y: wp.y, z: wp.z },
        },
      });
    } else if (
      ln.includes('monitor') ||
      ln.includes('computer') ||
      ln.includes('screen') ||
      ln.includes('laptop') ||
      ln.includes('reception') ||
      ln.includes('podium')
    ) {
      this.interactables.push({
        obj: mesh,
        prompt: {
          id: `pc_${mesh.uuid}`,
          kind: 'computer',
          label: 'Inspect Workstation',
          title: ln.includes('reception') ? 'Reception Desk' : ln.includes('podium') ? 'Lecture Podium' : 'Computer Lab Terminal',
          pos: { x: wp.x, y: wp.y, z: wp.z },
        },
      });
    }
  }

  private async loadAssets(): Promise<void> {
    const dracoLoader = new DRACOLoader();
    dracoLoader.setDecoderPath('/draco/');
    const gltfLoader = new GLTFLoader();
    gltfLoader.setDRACOLoader(dracoLoader);
    const maxAniso = Math.min(8, this.renderer.capabilities.getMaxAnisotropy());

    try {
      this.callbacks.onProgress(8, 'Loading 3D campus architecture…');

      const campusGltf = await new Promise<{ scene: THREE.Group; animations: THREE.AnimationClip[] }>(
        (resolve, reject) => {
          gltfLoader.load(
            '/models/campus_optimized.glb',
            (gltf) => resolve(gltf),
            (evt) => {
              if (evt.total > 0) {
                const p = 8 + Math.round((evt.loaded / evt.total) * 62);
                this.callbacks.onProgress(Math.min(70, p), 'Streaming campus geometry & textures…');
              }
            },
            (err) => reject(err)
          );
        }
      );

      if (this.disposed) return;

      const root = campusGltf.scene;
      root.updateMatrixWorld(true);

      root.traverse((obj) => {
        this.registerAutoDoor(obj);
        if ((obj as THREE.Mesh).isMesh) {
          const mesh = obj as THREE.Mesh;
          mesh.receiveShadow = true;
          const lname = mesh.name.toLowerCase();
          const isGlass = lname.includes('glass') || lname.includes('window');
          mesh.castShadow = !isGlass;

          if (mesh.material) {
            const mats = Array.isArray(mesh.material) ? mesh.material : [mesh.material];
            for (const m of mats) {
              this.applyAnisotropy(m, maxAniso);
              if (isGlass && 'transparent' in m) {
                (m as THREE.MeshStandardMaterial).side = THREE.DoubleSide;
              }
              // Slightly deepen matte roughness for non-glass so surfaces don't look plastic
              if (!isGlass && 'roughness' in m) {
                const sm = m as THREE.MeshStandardMaterial;
                if (sm.roughness < 0.28 && sm.metalness < 0.4) {
                  sm.roughness = 0.42;
                }
              }
            }
          }

          if (
            !lname.includes('tree') &&
            !lname.includes('foliage') &&
            !lname.includes('leaf') &&
            !lname.includes('fan') &&
            !lname.includes('door') &&
            !lname.includes('gate') &&
            !lname.includes('lift_cab')
          ) {
            this.collidables.push(mesh);
          }

          this.registerInteractable(mesh);
        }
      });

      this.initLifts(root);
      this.scene.add(root);
      this.controller.setCollidables(this.collidables);

      // Only play ceiling fans automatically — doors/gates are now PROXIMITY AUTO-OPEN!
      if (campusGltf.animations && campusGltf.animations.length > 0) {
        this.campusMixer = new THREE.AnimationMixer(root);
        campusGltf.animations.forEach((clip) => {
          const cname = clip.name.toLowerCase();
          if (cname.includes('fan')) {
            const act = this.campusMixer!.clipAction(clip);
            act.setLoop(THREE.LoopRepeat, Infinity);
            act.play();
          }
        });
      }

      this.callbacks.onProgress(76, 'Preparing 3D Campus Guide…');

      const teacherGltf = await new Promise<{ scene: THREE.Group; animations: THREE.AnimationClip[] }>(
        (resolve, reject) => {
          gltfLoader.load(
            '/models/teacher.glb',
            (gltf) => resolve(gltf),
            (evt) => {
              if (evt.total > 0) {
                const p = 76 + Math.round((evt.loaded / evt.total) * 20);
                this.callbacks.onProgress(Math.min(96, p), 'Animating teacher guide…');
              }
            },
            (err) => reject(err)
          );
        }
      );

      if (this.disposed) return;

      this.teacher.attachModel(teacherGltf.scene, teacherGltf.animations);
      const startLoc = CAMPUS_LOCATIONS.main_gate;
      const groundY = this.controller.sampleGroundAt(startLoc.teacherPos.x, 0, startLoc.teacherPos.z) ?? 0;
      this.teacher.setPosition(startLoc.teacherPos.x, groundY, startLoc.teacherPos.z);
      this.teacher.facePoint(startLoc.camPos.x, startLoc.camPos.z, true);

      const playerGround = this.controller.sampleGroundAt(startLoc.camPos.x, 0, startLoc.camPos.z) ?? 0;
      this.camera.position.set(startLoc.camPos.x, playerGround + 1.88, startLoc.camPos.z);
      this.camera.lookAt(startLoc.teacherPos.x * 0.45, groundY + 1.75, startLoc.teacherPos.z - 2.2);
      this.controller.syncFromCamera(playerGround);
      this.controller.setEnabled(true);

      this.callbacks.onProgress(100, 'Ready to explore!');
      dracoLoader.dispose();
      this.callbacks.onReady();
    } catch (err) {
      console.error('Asset load error:', err);
      this.callbacks.onError('Could not load 3D campus assets. Please refresh the page.');
    }
  }

  private initLifts(root: THREE.Object3D): void {
    const find = (name: string) => root.getObjectByName(name) ?? null;
    const makePair = (side: 'West' | 'East', fl: 0 | 1 | 2): LiftDoorPair => {
      const left = find(`LiftDoorL_${side}_${fl}`);
      const right = find(`LiftDoorR_${side}_${fl}`);
      return {
        left,
        right,
        baseLeftX: left ? left.position.x : 0,
        baseRightX: right ? right.position.x : 0,
        openAmount: 0,
      };
    };

    this.lifts = [
      {
        id: 'west',
        label: 'WEST LIFT',
        cab: find('Lift_Cab_West'),
        x: -13.0,
        zCenter: -11.5,
        zDoor: -10.02,
        floorY: [1.4, 6.3, 11.1],
        currentFloor: 0,
        targetFloor: 0,
        phase: 'idle',
        openTimer: 0,
        doors: [makePair('West', 0), makePair('West', 1), makePair('West', 2)],
      },
      {
        id: 'east',
        label: 'EAST LIFT',
        cab: find('Lift_Cab_East'),
        x: 13.0,
        zCenter: -11.5,
        zDoor: -10.02,
        floorY: [1.4, 6.3, 11.1],
        currentFloor: 2,
        targetFloor: 2,
        phase: 'idle',
        openTimer: 0,
        doors: [makePair('East', 0), makePair('East', 1), makePair('East', 2)],
      },
    ];
  }

  public requestLiftFloor(liftId: 'west' | 'east', floor: 0 | 1 | 2): void {
    const lift = this.lifts.find((l) => l.id === liftId);
    if (!lift) return;
    if (this.autoFollow) {
      this.autoFollow = false;
      this.callbacks.onAutoFollowChange?.(false);
    }

    if (lift.phase === 'moving') {
      lift.targetFloor = floor;
      return;
    }

    if (lift.currentFloor === floor) {
      lift.targetFloor = floor;
      lift.phase = 'doors_opening';
      lift.openTimer = 5.0;
      this.audio.playChime();
      return;
    }

    lift.targetFloor = floor;
    // Close doors cleanly before moving
    const anyOpen = lift.doors[lift.currentFloor].openAmount > 0.02;
    lift.phase = anyOpen ? 'doors_closing' : 'moving';
    this.audio.playChime();
  }

  public toggleLiftDoor(liftId: 'west' | 'east'): void {
    const lift = this.lifts.find((l) => l.id === liftId);
    if (!lift || lift.phase === 'moving') return;
    if (lift.phase === 'doors_open' || lift.phase === 'doors_opening') {
      lift.phase = 'doors_closing';
    } else {
      lift.phase = 'doors_opening';
      lift.openTimer = 5.0;
      this.audio.playChime();
    }
  }

  private getFloorIndex(y: number): 0 | 1 | 2 {
    if (y >= 8.2) return 2;
    if (y >= 3.6) return 1;
    return 0;
  }

  private updateLifts(dt: number, playerFootY: number): void {
    if (this.lifts.length === 0) return;
    const pPos = this.camera.position;
    const playerFloor = this.getFloorIndex(playerFootY);
    const doorSlideDist = 0.96;
    const cabSpeed = 3.2;

    let nearestHUD: LiftHUDState | null = null;
    let nearestDist = Infinity;

    for (const lift of this.lifts) {
      const distDoor = Math.hypot(pPos.x - lift.x, pPos.z - lift.zDoor);
      const insideCabXZ = Math.abs(pPos.x - lift.x) < 1.32 && Math.abs(pPos.z - lift.zCenter) < 1.38;
      const cabBottomY = lift.cab ? lift.cab.position.y - 1.3 : lift.floorY[lift.currentFloor] - 1.3;
      const insideCab = insideCabXZ && Math.abs(playerFootY - cabBottomY) < 1.5;

      // Auto-open slightly when player stands right in front of cab on the same floor and idle
      const rightAtDoor = distDoor < 2.25 && playerFloor === lift.currentFloor;
      if (lift.phase === 'idle' && rightAtDoor) {
        lift.phase = 'doors_opening';
        lift.openTimer = 4.2;
      }

      if (lift.phase === 'doors_opening') {
        const pair = lift.doors[lift.currentFloor];
        pair.openAmount = Math.min(1, pair.openAmount + dt * 1.45);
        if (pair.openAmount >= 1) {
          lift.phase = 'doors_open';
          lift.openTimer = Math.max(lift.openTimer, 4.2);
        }
      } else if (lift.phase === 'doors_open') {
        const inThreshold = Math.abs(pPos.x - lift.x) < 1.15 && Math.abs(pPos.z - lift.zDoor) < 0.75;
        if (inThreshold || rightAtDoor) {
          lift.openTimer = 2.6;
        } else {
          lift.openTimer -= dt;
        }
        if (lift.openTimer <= 0) {
          lift.phase = 'doors_closing';
        }
      } else if (lift.phase === 'doors_closing') {
        const pair = lift.doors[lift.currentFloor];
        pair.openAmount = Math.max(0, pair.openAmount - dt * 1.5);
        if (pair.openAmount <= 0) {
          if (lift.targetFloor !== lift.currentFloor) {
            lift.phase = 'moving';
          } else {
            lift.phase = 'idle';
          }
        }
      } else if (lift.phase === 'moving' && lift.cab) {
        const destY = lift.floorY[lift.targetFloor];
        const diff = destY - lift.cab.position.y;
        const step = Math.sign(diff) * Math.min(Math.abs(diff), cabSpeed * dt);
        lift.cab.position.y += step;

        // Track intermediate floor display while traveling
        const midY = lift.cab.position.y;
        if (midY >= 8.7) lift.currentFloor = 2;
        else if (midY >= 3.85) lift.currentFloor = 1;
        else lift.currentFloor = 0;

        // Smoothly carry player vertically if standing inside this cab!
        if (insideCab || this.carryingLiftId === lift.id) {
          this.carryingLiftId = lift.id;
          const nextFloorY = lift.cab.position.y - 1.3;
          this.controller.setLiftCarryY(nextFloorY);
        }

        if (Math.abs(diff) <= cabSpeed * dt + 0.01) {
          lift.cab.position.y = destY;
          lift.currentFloor = lift.targetFloor;
          lift.phase = 'doors_opening';
          lift.openTimer = 5.5;
          if (this.carryingLiftId === lift.id) {
            this.controller.setLiftCarryY(destY - 1.3);
            this.carryingLiftId = null;
          }
          this.audio.playChime();
        }
      }

      // Apply sliding door positions (left slides -X, right slides +X)
      for (let fl = 0; fl < 3; fl++) {
        const pair = lift.doors[fl];
        if (pair.left) pair.left.position.x = pair.baseLeftX - pair.openAmount * doorSlideDist;
        if (pair.right) pair.right.position.x = pair.baseRightX + pair.openAmount * doorSlideDist;
      }

      // Show Lift HUD panel when player is near either lift door OR inside a cab
      const activeDist = insideCab || this.carryingLiftId === lift.id ? 0 : distDoor;
      if ((activeDist < 4.8 || insideCab || this.carryingLiftId === lift.id) && activeDist < nearestDist) {
        nearestDist = activeDist;
        nearestHUD = {
          nearLift: true,
          liftId: lift.id,
          liftLabel: lift.label,
          insideCab: insideCab || this.carryingLiftId === lift.id,
          cabFloor: lift.currentFloor,
          targetFloor: lift.targetFloor,
          playerFloor,
          phase: lift.phase,
        };
      }
    }

    const now = performance.now();
    if (now - this.lastLiftEmit > 80) {
      this.lastLiftEmit = now;
      this.callbacks.onLiftState?.(nearestHUD);
    }
  }

  private updateAutoDoors(dt: number): void {
    const pPos = this.camera.position;
    const tPos = this.teacher.getPosition();

    for (const d of this.autoDoors) {
      const distPlayer = Math.hypot(pPos.x - d.worldPos.x, pPos.z - d.worldPos.z);
      const distTeacher = Math.hypot(tPos.x - d.worldPos.x, tPos.z - d.worldPos.z);
      const shouldOpen =
        (distPlayer < d.triggerDist && Math.abs(pPos.y - d.worldPos.y) < 3.6) ||
        (distTeacher < d.triggerDist && Math.abs(tPos.y - d.worldPos.y) < 3.6);

      const target = shouldOpen ? d.openAngle : 0;
      d.currentAngle = THREE.MathUtils.lerp(d.currentAngle, target, Math.min(1, dt * 4.5));
      d.obj.rotation.y = d.baseRotY + d.currentAngle;
    }
  }

  private updateInteractablesCheck(): void {
    if (this.interactables.length === 0) return;
    if (this.controller.isSeated()) {
      if (this.lastPromptId !== null) {
        this.lastPromptId = null;
        this.currentPrompt = null;
        this.callbacks.onInteractionPrompt(null);
      }
      return;
    }

    const dir = new THREE.Vector3();
    this.camera.getWorldDirection(dir);
    this.interactRaycaster.set(this.camera.position, dir);
    this.interactRaycaster.near = 0.25;
    this.interactRaycaster.far = 4.9;

    const hitObjs = this.interactables.map((i) => i.obj);
    const hits = this.interactRaycaster.intersectObjects(hitObjs, false);
    if (hits.length > 0) {
      const matched = this.interactables.find((i) => i.obj === hits[0].object);
      if (matched) {
        if (this.lastPromptId !== matched.prompt.id) {
          this.lastPromptId = matched.prompt.id;
          this.currentPrompt = matched.prompt;
          this.callbacks.onInteractionPrompt(matched.prompt);
        }
        return;
      }
    }

    if (this.lastPromptId !== null) {
      this.lastPromptId = null;
      this.currentPrompt = null;
      this.callbacks.onInteractionPrompt(null);
    }
  }

  public triggerInteraction(): InteractionPrompt | null {
    if (this.controller.isSeated()) {
      this.controller.standUp();
      return null;
    }
    if (!this.currentPrompt) return null;

    if (this.currentPrompt.kind === 'chair') {
      const wp = new THREE.Vector3(
        this.currentPrompt.pos.x,
        this.currentPrompt.pos.y,
        this.currentPrompt.pos.z
      );
      const gy = this.controller.sampleGroundAt(wp.x, this.camera.position.y - 1.88, wp.z) ?? this.camera.position.y - 1.88;
      this.controller.sitOn(wp, gy);
      this.audio.playChime();
      return null;
    }

    this.audio.playChime();
    return this.currentPrompt;
  }

  public setVirtualMove(forward: number, right: number): void {
    this.controller.setVirtualMove(forward, right);
  }

  public async toggleGyro(): Promise<boolean> {
    if (this.controller.isGyroEnabled()) {
      this.controller.disableGyro();
      return false;
    }
    return this.controller.enableGyro();
  }

  private build3DGuideTrail(curve: THREE.CatmullRomCurve3): void {
    this.clear3DGuideTrail();
    const totalLen = Math.max(4, curve.getLength());
    const dotCount = Math.min(48, Math.max(8, Math.floor(totalLen / 2.2)));
    const dotGeo = new THREE.CylinderGeometry(0.18, 0.24, 0.05, 16);
    const dotMat = new THREE.MeshBasicMaterial({
      color: '#fde047',
      transparent: true,
      opacity: 0.72,
    });

    const p = new THREE.Vector3();
    for (let i = 1; i <= dotCount; i++) {
      const t = i / (dotCount + 1);
      curve.getPointAt(t, p);
      const marker = new THREE.Mesh(dotGeo, dotMat.clone());
      marker.position.set(p.x, p.y + 0.08, p.z);
      this.guideTrailGroup.add(marker);
    }

    const endPt = curve.getPointAt(1);
    const ringGeo = new THREE.RingGeometry(0.65, 0.92, 32);
    ringGeo.rotateX(-Math.PI / 2);
    const ringMat = new THREE.MeshBasicMaterial({
      color: '#facc15',
      side: THREE.DoubleSide,
      transparent: true,
      opacity: 0.85,
    });
    const ring = new THREE.Mesh(ringGeo, ringMat);
    ring.position.set(endPt.x, endPt.y + 0.1, endPt.z);
    this.guideTrailGroup.add(ring);
  }

  private clear3DGuideTrail(): void {
    while (this.guideTrailGroup.children.length > 0) {
      const child = this.guideTrailGroup.children[0] as THREE.Mesh;
      this.guideTrailGroup.remove(child);
      child.geometry?.dispose();
      if (child.material && !Array.isArray(child.material)) child.material.dispose();
    }
  }

  public getActivePath(): Vec3Tuple[] {
    return this.activePath;
  }

  public requestPointerLock(): void {
    this.controller.requestPointerLock();
  }

  public setAutoFollow(enabled: boolean): void {
    this.autoFollow = enabled;
    if (enabled && this.controller.isSeated()) {
      this.controller.standUp();
    }
  }

  public getAutoFollow(): boolean {
    return this.autoFollow;
  }

  public hasActiveRoute(): boolean {
    return this.activeCurve !== null && this.activeTarget !== null && !this.arrivedAtTarget;
  }

  public navigateTo(locationId: string): void {
    const target = CAMPUS_LOCATIONS[locationId];
    if (!target) return;

    if (this.controller.isSeated()) {
      this.controller.standUp();
    }

    this.activeTarget = target;
    this.arrivedAtTarget = false;
    this.audio.playChime();

    const tPos = this.teacher.getPosition();
    const waypoints = buildNavigationWaypoints(
      { x: tPos.x, y: tPos.y, z: tPos.z },
      tPos.y >= 8.2 ? '2' : tPos.y >= 3.6 ? '1' : 'G',
      target
    );

    this.activePath = waypoints;
    const curvePts = waypoints.map((p) => new THREE.Vector3(p.x, p.y, p.z));
    this.activeCurve = new THREE.CatmullRomCurve3(curvePts, false, 'centripetal', 0.35);
    this.activeCurveLen = Math.max(2, this.activeCurve.getLength());
    this.teacherProgress = 0;

    this.build3DGuideTrail(this.activeCurve);
    this.emitTeacherState('guiding');
  }

  private emitTeacherState(next: 'idle' | 'guiding' | 'waiting'): void {
    if (this.lastTeacherState !== next) {
      this.lastTeacherState = next;
      this.callbacks.onTeacherState(next);
    }
  }

  private updateTeacherEscort(dt: number): void {
    if (!this.activeCurve || !this.activeTarget) return;

    const tPos = this.teacher.getPosition();
    const distToPlayer = Math.hypot(
      this.camera.position.x - tPos.x,
      this.camera.position.z - tPos.z
    );

    if (this.teacherProgress < 1) {
      if (!this.autoFollow && distToPlayer > 11.5) {
        this.teacher.setWalking(false);
        this.teacher.facePoint(this.camera.position.x, this.camera.position.z);
        this.emitTeacherState('waiting');
        return;
      }

      const walkSpeed = this.autoFollow ? 5.6 : 4.6;
      this.teacherProgress = Math.min(1, this.teacherProgress + (walkSpeed * dt) / this.activeCurveLen);

      const pos = this.activeCurve.getPointAt(this.teacherProgress);
      const ahead = this.activeCurve.getPointAt(Math.min(1, this.teacherProgress + 0.04));

      const gY = this.controller.sampleGroundAt(pos.x, pos.y, pos.z);
      const footY = gY !== null && Math.abs(gY - pos.y) < 1.6 ? gY : pos.y;
      this.teacher.setPosition(pos.x, footY, pos.z);
      this.teacher.facePoint(ahead.x, ahead.z);
      this.teacher.setWalking(true);
      this.emitTeacherState('guiding');

      if (this.autoFollow) {
        const followT = Math.max(0, this.teacherProgress - Math.min(0.28, 3.6 / this.activeCurveLen));
        const camPt = this.activeCurve.getPointAt(followT);
        const camGY = this.controller.sampleGroundAt(camPt.x, camPt.y, camPt.z);
        const floorY = camGY !== null && Math.abs(camGY - camPt.y) < 1.6 ? camGY : camPt.y;
        this.followCameraPos.set(camPt.x, floorY + 1.92, camPt.z);
        this.camera.position.lerp(this.followCameraPos, Math.min(1, dt * 4.8));

        this.followLookPos.set(pos.x, footY + 1.65, pos.z);
        const dir = this.followLookPos.clone().sub(this.camera.position);
        if (dir.lengthSq() > 0.04) {
          const targetYaw = Math.atan2(-dir.x, -dir.z);
          const horiz = Math.max(0.01, Math.hypot(dir.x, dir.z));
          const targetPitch = THREE.MathUtils.clamp(Math.atan2(dir.y, horiz), -0.55, 0.55);
          this.controller.setLookAnglesSmooth(targetYaw, targetPitch, floorY, Math.min(1, dt * 5.2));
        }
      }
    } else {
      this.teacher.setWalking(false);
      this.teacher.facePoint(this.camera.position.x, this.camera.position.z);

      if (this.autoFollow && !this.arrivedAtTarget) {
        const targetCam = this.activeTarget.camPos;
        const targetLook = this.activeTarget.lookAt;
        this.followCameraPos.set(targetCam.x, targetCam.y, targetCam.z);
        this.camera.position.lerp(this.followCameraPos, Math.min(1, dt * 4.5));
        const dir = new THREE.Vector3(targetLook.x, targetLook.y, targetLook.z).sub(this.camera.position);
        if (dir.lengthSq() > 0.04) {
          const targetYaw = Math.atan2(-dir.x, -dir.z);
          const horiz = Math.max(0.01, Math.hypot(dir.x, dir.z));
          const targetPitch = THREE.MathUtils.clamp(Math.atan2(dir.y, horiz), -0.55, 0.55);
          this.controller.setLookAnglesSmooth(targetYaw, targetPitch, this.activeTarget.pos.y, Math.min(1, dt * 4.8));
        }
        const camDist = this.camera.position.distanceTo(this.followCameraPos);
        if (camDist < 0.75 || distToPlayer < 4.5) {
          this.arrivedAtTarget = true;
          this.clear3DGuideTrail();
          this.emitTeacherState('idle');
          this.callbacks.onArrive(this.activeTarget);
        }
      } else if (!this.arrivedAtTarget && distToPlayer < 8.5) {
        this.arrivedAtTarget = true;
        this.clear3DGuideTrail();
        this.emitTeacherState('idle');
        this.callbacks.onArrive(this.activeTarget);
      } else if (!this.arrivedAtTarget) {
        this.emitTeacherState('waiting');
      }
    }
  }

  private handleResize(): void {
    const w = Math.max(1, this.container.clientWidth);
    const h = Math.max(1, this.container.clientHeight);
    this.camera.aspect = w / h;
    this.camera.updateProjectionMatrix();
    this.renderer.setSize(w, h);
  }

  private animate = (): void => {
    if (this.disposed) return;
    this.rafId = requestAnimationFrame(this.animate);

    const delta = Math.min(this.clock.getDelta(), 0.05);

    if (this.campusMixer) {
      this.campusMixer.update(delta * 0.65);
    }

    const pose = this.controller.update(delta);
    this.currentFloor = pose.floor;

    this.updateAutoDoors(delta);
    this.updateLifts(delta, pose.y);

    if (this.sunLight) {
      this.sunLight.target.position.set(pose.x, pose.y, pose.z);
      this.sunLight.position.set(pose.x - 42, pose.y + 52, pose.z + 48);
    }

    this.updateTeacherEscort(delta);
    this.teacher.update(delta);

    const now = performance.now();
    if (now - this.lastInteractCheck > 110) {
      this.lastInteractCheck = now;
      this.updateInteractablesCheck();
    }

    const t = now * 0.002;
    if (this.dustParticles) {
      this.dustParticles.position.y = Math.sin(t * 0.4) * 0.35;
    }
    this.guideTrailGroup.children.forEach((child, idx) => {
      if (idx === this.guideTrailGroup.children.length - 1) {
        const s = 1 + Math.sin(t * 2.5) * 0.14;
        child.scale.set(s, s, 1);
      } else {
        const pulse = 0.55 + 0.4 * Math.sin(t * 3 - idx * 0.45);
        const m = (child as THREE.Mesh).material as THREE.MeshBasicMaterial;
        m.opacity = pulse;
      }
    });

    if (now - this.lastPoseEmit > 33) {
      this.lastPoseEmit = now;
      this.callbacks.onPoseUpdate(pose);
    }

    this.renderer.render(this.scene, this.camera);
  };

  public dispose(): void {
    this.disposed = true;
    cancelAnimationFrame(this.rafId);
    window.removeEventListener('resize', this.boundResize);
    this.controller.dispose();
    this.audio.dispose();
    this.renderer.dispose();
    if (this.renderer.domElement.parentNode === this.container) {
      this.container.removeChild(this.renderer.domElement);
    }
  }
}
