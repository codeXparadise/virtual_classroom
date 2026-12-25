import * as THREE from 'three';
import { GLTFLoader } from 'three/examples/jsm/loaders/GLTFLoader.js';
import { DRACOLoader } from 'three/examples/jsm/loaders/DRACOLoader.js';
import { Sky } from 'three/examples/jsm/objects/Sky.js';
import { Reflector } from 'three/examples/jsm/objects/Reflector.js';
import {
  buildNavigationWaypoints,
  CAMPUS_LOCATIONS,
  CampusLocation,
  Vec3Tuple,
} from '../data/campusLocations';
import { FirstPersonController, PlayerPose } from './FirstPersonController';
import { TeacherGuide } from './TeacherGuide';
import { PlayerAvatar } from './PlayerAvatar';
import { AudioEngine } from './AudioEngine';
import type { InteractionPrompt } from '../components/InteractionModal';
import type { LiftHUDState } from '../components/LiftPanel';
import type { TimePreset } from '../components/TimeOfDayBar';

type ResolvedTime = Exclude<TimePreset, 'auto'>;

interface AutoDoor {
  obj: THREE.Object3D;
  baseRotY: number;
  openAngle: number;
  currentAngle: number;
  angularVelocity: number;
  worldPos: THREE.Vector3;
  triggerDist: number;
  isMainGate: boolean;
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
  private playerAvatar: PlayerAvatar;
  private viewMode: 'fpp' | 'tpp' = 'fpp';
  private savedLogicalCamPos = new THREE.Vector3();
  private hasAppliedTppOffset = false;
  private tppRaycaster = new THREE.Raycaster();
  private wallMeshesCache: THREE.Object3D[] = [];
  private controller: FirstPersonController;
  public readonly audio: AudioEngine;
  private callbacks: SceneCallbacks;

  private sunLight!: THREE.DirectionalLight;
  private hemiLight!: THREE.HemisphereLight;
  private fillLight!: THREE.DirectionalLight;
  private atriumGF!: THREE.PointLight;
  private atriumF1!: THREE.PointLight;
  private sky!: Sky;
  private nightStars: THREE.Points | null = null;
  private windowMats: THREE.MeshStandardMaterial[] = [];
  private lampMats: THREE.MeshStandardMaterial[] = [];
  private exteriorLampLights: THREE.PointLight[] = [];
  private wcReflectors: { mesh: Reflector; center: THREE.Vector3 }[] = [];
  private pmremGen: THREE.PMREMGenerator;
  private envRT: THREE.WebGLRenderTarget | null = null;
  private currentResolvedTime: ResolvedTime = 'morning';
  private sunDir = new THREE.Vector3(-0.52, 0.65, 0.55).normalize();
  private clock = new THREE.Clock();
  private rafId = 0;
  private campusMixer: THREE.AnimationMixer | null = null;
  private dustParticles: THREE.Points | null = null;
  private guideTrailGroup: THREE.Group;

  // Proximity auto-opening doors & gates
  private autoDoors: AutoDoor[] = [];
  // Functioning West & East Elevators (sliding doors + moving cab + player carry + 3D buttons)
  private lifts: LiftUnit[] = [];
  private liftButtonMeshes: {
    mesh: THREE.Mesh;
    liftId: 'west' | 'east';
    action: '0' | '1' | '2' | 'Open' | 'Close';
    mat: THREE.MeshStandardMaterial;
  }[] = [];
  private btnPointerDownPos = { x: 0, y: 0 };
  private btnRaycaster = new THREE.Raycaster();
  private btnNdc = new THREE.Vector2();
  private boundBtnDown: (e: PointerEvent) => void;
  private boundBtnUp: (e: PointerEvent) => void;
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
  private lastSunAnchor = new THREE.Vector3(999, 999, 999);
  private trailSharedMat: THREE.MeshBasicMaterial | null = null;
  private isMobile = false;
  private readingBook = false;
  private lastPlayerY = 0;
  private lastTeacherY = 0;
  private playerDoorReach = 0;
  private teacherDoorReach = 0;
  private teacherRaycaster = new THREE.Raycaster();
  private disposed = false;
  private boundResize: () => void;

  constructor(container: HTMLElement, callbacks: SceneCallbacks) {
    this.container = container;
    this.callbacks = callbacks;
    this.audio = new AudioEngine();

    this.scene = new THREE.Scene();
    this.scene.background = new THREE.Color('#6b95bc');
    // Subtle realistic depth fog (deeper cool tone — NOT whitish!)
    this.scene.fog = new THREE.FogExp2('#96afc4', 0.0026);

    this.isMobile =
      typeof window !== 'undefined' &&
      (window.innerWidth <= 820 || window.matchMedia?.('(pointer: coarse)').matches);

    const w = Math.max(1, container.clientWidth);
    const h = Math.max(1, container.clientHeight);
    const aspect = w / h;
    const initFov = aspect < 0.72 ? 76 : aspect < 1.0 ? 68 : 54;
    this.camera = new THREE.PerspectiveCamera(initFov, aspect, 0.14, 380);

    const startLoc = CAMPUS_LOCATIONS.main_gate;
    this.camera.position.set(startLoc.camPos.x, startLoc.camPos.y, startLoc.camPos.z);
    this.camera.lookAt(startLoc.lookAt.x, startLoc.lookAt.y, startLoc.lookAt.z);

    this.renderer = new THREE.WebGLRenderer({
      antialias: !this.isMobile,
      powerPreference: 'high-performance',
      stencil: false,
    });
    this.renderer.setSize(w, h);
    const maxDpr = this.isMobile ? 1.25 : 1.5;
    this.renderer.setPixelRatio(Math.min(window.devicePixelRatio || 1, maxDpr));
    this.renderer.shadowMap.enabled = true;
    this.renderer.shadowMap.type = THREE.PCFSoftShadowMap;
    this.renderer.toneMapping = THREE.ACESFilmicToneMapping;
    this.renderer.toneMappingExposure = 0.82;
    this.renderer.outputColorSpace = THREE.SRGBColorSpace;
    container.appendChild(this.renderer.domElement);

    this.pmremGen = new THREE.PMREMGenerator(this.renderer);
    this.setupRealisticSkyAndLighting();
    this.setupNightStars();
    this.setupAtmosphericMotes();

    this.guideTrailGroup = new THREE.Group();
    this.guideTrailGroup.name = 'GuideTrail3D';
    this.scene.add(this.guideTrailGroup);

    this.teacher = new TeacherGuide();
    this.scene.add(this.teacher.root);

    this.playerAvatar = new PlayerAvatar();
    this.scene.add(this.playerAvatar.root);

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
    this.boundBtnDown = this.handleLiftBtnPointerDown.bind(this);
    this.boundBtnUp = this.handleLiftBtnPointerUp.bind(this);
    window.addEventListener('resize', this.boundResize);
    this.renderer.domElement.addEventListener('pointerdown', this.boundBtnDown);
    this.renderer.domElement.addEventListener('pointerup', this.boundBtnUp);

    this.loadAssets();
    this.animate();
  }

  private resolveTimePreset(preset: TimePreset): ResolvedTime {
    if (preset !== 'auto') return preset;
    const hr = new Date().getHours();
    if (hr >= 5 && hr < 11) return 'morning';
    if (hr >= 11 && hr < 16) return 'noon';
    if (hr >= 16 && hr < 20) return 'evening';
    return 'night';
  }

  private setupRealisticSkyAndLighting(): void {
    this.sky = new Sky();
    this.sky.scale.setScalar(380);
    this.scene.add(this.sky);

    this.hemiLight = new THREE.HemisphereLight('#a8c9ed', '#3c4a34', 0.56);
    this.scene.add(this.hemiLight);

    this.sunLight = new THREE.DirectionalLight('#ffdfb8', 2.65);
    this.sunLight.castShadow = true;
    const smSize = this.isMobile ? 1024 : 2048;
    this.sunLight.shadow.mapSize.set(smSize, smSize);
    this.sunLight.shadow.camera.near = 18;
    this.sunLight.shadow.camera.far = 170;
    const d = this.isMobile ? 42 : 52;
    this.sunLight.shadow.camera.left = -d;
    this.sunLight.shadow.camera.right = d;
    this.sunLight.shadow.camera.top = d;
    this.sunLight.shadow.camera.bottom = -d;
    this.sunLight.shadow.bias = 0.00025;
    this.sunLight.shadow.normalBias = 0.04;
    this.sunLight.shadow.radius = 2.5;
    this.scene.add(this.sunLight);
    this.scene.add(this.sunLight.target);

    this.fillLight = new THREE.DirectionalLight('#86a9d4', 0.36);
    this.fillLight.position.set(55, 28, -45);
    this.scene.add(this.fillLight);

    this.atriumGF = new THREE.PointLight('#ffddaa', 22, 46, 1.4);
    this.atriumGF.position.set(0, 6.2, 0);
    this.scene.add(this.atriumGF);

    this.atriumF1 = new THREE.PointLight('#ffe5bc', 16, 42, 1.4);
    this.atriumF1.position.set(0, 12.0, 0);
    this.scene.add(this.atriumF1);

    // Subtle real warm exterior lamp pools (only bright during evening/night!)
    const lampSpots: [number, number, number][] = [
      [-6.2, 5.6, 56.0],
      [6.2, 5.6, 56.0],
      [-11.0, 4.9, 28.0],
      [11.0, 4.9, 28.0],
      [59.5, 5.2, 25.0],
      [72.5, 5.2, 25.0],
    ];
    for (const [lx, ly, lz] of lampSpots) {
      const pt = new THREE.PointLight('#ffd08a', 0, 26, 1.5);
      pt.position.set(lx, ly, lz);
      this.scene.add(pt);
      this.exteriorLampLights.push(pt);
    }

    this.applyTimeOfDay('auto');
  }

  private setupNightStars(): void {
    const count = this.isMobile ? 260 : 480;
    const pos = new Float32Array(count * 3);
    for (let i = 0; i < count; i++) {
      const theta = Math.random() * Math.PI * 2;
      const phi = Math.random() * (Math.PI * 0.44); // upper hemisphere
      const r = 290;
      pos[i * 3] = r * Math.sin(phi) * Math.cos(theta);
      pos[i * 3 + 1] = r * Math.cos(phi);
      pos[i * 3 + 2] = r * Math.sin(phi) * Math.sin(theta);
    }
    const geo = new THREE.BufferGeometry();
    geo.setAttribute('position', new THREE.BufferAttribute(pos, 3));
    const mat = new THREE.PointsMaterial({
      color: '#e2ecff',
      size: 1.45,
      transparent: true,
      opacity: 0,
      depthWrite: false,
      fog: false,
    });
    this.nightStars = new THREE.Points(geo, mat);
    this.scene.add(this.nightStars);
  }

  public applyTimeOfDay(preset: TimePreset): ResolvedTime {
    const mode = this.resolveTimePreset(preset);
    this.currentResolvedTime = mode;

    const configs = {
      morning: {
        turb: 4.8, ray: 2.1, mie: 0.005, mieG: 0.82,
        elev: 21, azim: -115,
        sunCol: '#ffe2bd', sunInt: 2.65,
        hemiSky: '#a8d0f2', hemiGround: '#4a5640', hemiInt: 0.62,
        fillCol: '#9bc0e8', fillInt: 0.36,
        bg: '#84aecd', fogCol: '#a6c0d6', fogDens: 0.0022,
        envInt: 0.36, exposure: 0.80,
        atriumInt: 12, lampInt: 0, winEmissive: 0.0, starOp: 0.0,
      },
      noon: {
        turb: 3.4, ray: 1.35, mie: 0.0035, mieG: 0.78,
        elev: 52, azim: -145,
        sunCol: '#fff6e8', sunInt: 2.95,
        hemiSky: '#bad8f5', hemiGround: '#505b46', hemiInt: 0.68,
        fillCol: '#a5c8eb', fillInt: 0.42,
        bg: '#6d9ed0', fogCol: '#9fbcd6', fogDens: 0.0018,
        envInt: 0.38, exposure: 0.76,
        atriumInt: 10, lampInt: 0, winEmissive: 0.0, starOp: 0.0,
      },
      evening: {
        turb: 7.4, ray: 2.6, mie: 0.008, mieG: 0.85,
        elev: 10.0, azim: -68,
        sunCol: '#ffd0a1', sunInt: 1.85,
        hemiSky: '#c2cde0', hemiGround: '#4a4038', hemiInt: 0.62,
        fillCol: '#b6c2d9', fillInt: 0.45,
        bg: '#5d5673', fogCol: '#8b7780', fogDens: 0.0024,
        envInt: 0.28, exposure: 0.80,
        atriumInt: 16, lampInt: 24, winEmissive: 0.48, starOp: 0.22,
      },
      night: {
        turb: 1.8, ray: 0.35, mie: 0.002, mieG: 0.70,
        elev: 28, azim: 42, // Moonlight!
        sunCol: '#8fb2e6', sunInt: 0.68,
        hemiSky: '#1c2b4a', hemiGround: '#0e1420', hemiInt: 0.38,
        fillCol: '#364d78', fillInt: 0.26,
        bg: '#081020', fogCol: '#0d1629', fogDens: 0.0034,
        envInt: 0.14, exposure: 0.90,
        atriumInt: 28, lampInt: 62, winEmissive: 1.15, starOp: 0.92,
      },
    } as const;

    const c = configs[mode];
    const skyU = this.sky.material.uniforms;
    skyU['turbidity'].value = c.turb;
    skyU['rayleigh'].value = c.ray;
    skyU['mieCoefficient'].value = c.mie;
    skyU['mieDirectionalG'].value = c.mieG;

    const sunVec = new THREE.Vector3().setFromSphericalCoords(
      1,
      THREE.MathUtils.degToRad(90 - c.elev),
      THREE.MathUtils.degToRad(c.azim)
    );
    this.sunDir.copy(sunVec).normalize();
    skyU['sunPosition'].value.copy(sunVec);
    this.sky.visible = mode !== 'night';

    // Update scene background, fog, lights & exposure
    this.scene.background = new THREE.Color(c.bg);
    if (this.scene.fog instanceof THREE.FogExp2) {
      this.scene.fog.color.set(c.fogCol);
      this.scene.fog.density = c.fogDens;
    }

    this.sunLight.color.set(c.sunCol);
    this.sunLight.intensity = c.sunInt;
    const p = this.camera.position;
    this.sunLight.target.position.set(p.x, 0, p.z);
    this.sunLight.position.copy(sunVec).multiplyScalar(92).add(this.sunLight.target.position);

    this.hemiLight.color.set(c.hemiSky);
    this.hemiLight.groundColor.set(c.hemiGround);
    this.hemiLight.intensity = c.hemiInt;
    this.fillLight.color.set(c.fillCol);
    this.fillLight.intensity = c.fillInt;

    this.atriumGF.intensity = c.atriumInt;
    this.atriumF1.intensity = c.atriumInt * 0.78;
    for (const lp of this.exteriorLampLights) {
      lp.intensity = c.lampInt;
    }
    this.renderer.toneMappingExposure = c.exposure;

    // Subtle translucent evening/night warm window glow (never blinding white!)
    for (const wm of this.windowMats) {
      wm.emissive.set('#ffcf86');
      wm.emissiveIntensity = mode === 'night' ? 0.36 : mode === 'evening' ? 0.18 : 0.0;
    }
    for (const lm of this.lampMats) {
      lm.emissive.set('#ffe0a3');
      lm.emissiveIntensity = mode === 'night' ? 4.2 : mode === 'evening' ? 2.4 : 0.35;
    }

    if (this.nightStars) {
      (this.nightStars.material as THREE.PointsMaterial).opacity = c.starOp;
      this.nightStars.visible = c.starOp > 0.02;
    }

    // Regenerate compact PMREM environment map for accurate sky reflections on glass & cars
    if (mode !== 'night') {
      const envScene = new THREE.Scene();
      const envSky = new Sky();
      envSky.scale.setScalar(60);
      const eu = envSky.material.uniforms;
      eu['turbidity'].value = c.turb;
      eu['rayleigh'].value = c.ray;
      eu['mieCoefficient'].value = c.mie;
      eu['mieDirectionalG'].value = c.mieG;
      eu['sunPosition'].value.copy(sunVec);
      envScene.add(envSky);
      const nextRT = this.pmremGen.fromScene(envScene, 0.04);
      this.scene.environment = nextRT.texture;
      this.envRT?.dispose();
      this.envRT = nextRT;
    } else {
      this.scene.environment = null;
    }
    this.scene.environmentIntensity = c.envInt;
    return mode;
  }

  public getResolvedTimeOfDay(): ResolvedTime {
    return this.currentResolvedTime;
  }

  private setupAtmosphericMotes(): void {
    const count = this.isMobile ? 55 : 110;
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
    // Match ONLY top-level door nodes (never glTF split multi-material child primitives!)
    const isFrontDoor = n === 'MainDoor_Front_L' || n === 'MainDoor_Front_R';
    const isRearDoor = n === 'MainDoor_Rear_L' || n === 'MainDoor_Rear_R';
    const isStallDoor = /^WC_New_(GF|F1|F2)_(Boys|Girls)_StallDoor_[012]$/.test(n);
    const isRoomDoor = /^Door_.+_[LR]$/.test(n);
    if (!isFrontDoor && !isRearDoor && !isStallDoor && !isRoomDoor) return;
    // Prevent double-registering if a child mesh shares the parent's door name
    if (obj.parent && obj.parent.name === n) return;

    // Ensure clean YXZ Euler rotation order before storing rest yaw
    obj.rotation.order = 'YXZ';

    // Measure trigger position at the DOOR CENTER (not hinge corner!)
    const bbox = new THREE.Box3().setFromObject(obj);
    const worldPos = new THREE.Vector3();
    if (!bbox.isEmpty()) bbox.getCenter(worldPos);
    else obj.getWorldPosition(worldPos);

    const isLeft = n.endsWith('_L') || isStallDoor;
    const swingRad = THREE.MathUtils.degToRad(
      isFrontDoor || isRearDoor ? 85 : isStallDoor ? 82 : 88
    );
    const openAngle = isLeft ? swingRad : -swingRad;

    this.autoDoors.push({
      obj,
      baseRotY: obj.rotation.y,
      openAngle,
      currentAngle: 0,
      angularVelocity: 0,
      worldPos,
      // Symmetrical close-range door opening measured from door center
      triggerDist: isFrontDoor || isRearDoor ? 3.2 : isStallDoor ? 1.85 : 2.85,
      isMainGate: false,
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
    const maxAniso = Math.min(this.isMobile ? 2 : 6, this.renderer.capabilities.getMaxAnisotropy());

    try {
      this.callbacks.onProgress(8, 'Loading 3D campus & guide in parallel…');

      let campusPct = 0;
      let teacherPct = 0;
      const emitTotal = () => {
        const total = Math.min(95, Math.round(8 + campusPct * 0.65 + teacherPct * 0.22));
        this.callbacks.onProgress(total, total < 65 ? 'Streaming campus architecture…' : 'Preparing 3D Campus Guide…');
      };

      // Load campus & teacher GLBs IN PARALLEL -> ~45% faster startup!
      const [campusGltf, teacherGltf] = await Promise.all([
        new Promise<{ scene: THREE.Group; animations: THREE.AnimationClip[] }>((resolve, reject) => {
          gltfLoader.load(
            '/models/campus_optimized.glb?v=8',
            (gltf) => { campusPct = 100; emitTotal(); resolve(gltf); },
            (evt) => { if (evt.total > 0) { campusPct = (evt.loaded / evt.total) * 100; emitTotal(); } },
            (err) => reject(err)
          );
        }),
        new Promise<{ scene: THREE.Group; animations: THREE.AnimationClip[] }>((resolve, reject) => {
          gltfLoader.load(
            '/models/teacher.glb',
            (gltf) => { teacherPct = 100; emitTotal(); resolve(gltf); },
            (evt) => { if (evt.total > 0) { teacherPct = (evt.loaded / evt.total) * 100; emitTotal(); } },
            (err) => reject(err)
          );
        }),
      ]);

      if (this.disposed) return;

      const root = campusGltf.scene;
      root.updateMatrixWorld(true);

      const groundMeshes: THREE.Object3D[] = [];
      const wallMeshes: THREE.Object3D[] = [];

      root.traverse((obj) => {
        this.registerAutoDoor(obj);
        if ((obj as THREE.Mesh).isMesh) {
          const mesh = obj as THREE.Mesh;
          const n = mesh.name;
          const lname = n.toLowerCase();
          const isGlass = lname.includes('glass') || lname.includes('window');

          // ONLY major EXTERIOR architectural structures cast shadows
          // (Interior pillars/walls excluded -> ZERO self-shadowing zebra acne inside!)
          const isMajorShadowCaster =
            !isGlass &&
            (n.startsWith('Ext_') ||
              n.startsWith('Pav_') ||
              n.startsWith('Portico_') ||
              n.startsWith('Roof_') ||
              n.startsWith('Dome_') ||
              n.startsWith('Drum_') ||
              n.startsWith('Lantern_') ||
              n.startsWith('Campus_Tree') ||
              n.startsWith('Gate_Pier') ||
              n.startsWith('Main_Gate_') ||
              n.startsWith('PERIM_') ||
              n.startsWith('Car_'));
          mesh.castShadow = isMajorShadowCaster;

          // Exclude interior walls, columns, ceilings & doors from exterior sun shadow-map receiving
          // -> completely eliminates blotchy zebra acne stripes on pillars, walls & washrooms!
          const isInteriorNoSunShadow =
            n.startsWith('Rotunda_Col') ||
            n.startsWith('GF_') ||
            n.startsWith('F1_') ||
            n.startsWith('F2_') ||
            n.startsWith('ArchFix_Wall_') ||
            n.startsWith('WC_New_') ||
            n.startsWith('LiftCore_') ||
            n.startsWith('Ceil_') ||
            n.startsWith('Door_') ||
            n.startsWith('Reception_') ||
            n.startsWith('Slab_');
          mesh.receiveShadow =
            !isInteriorNoSunShadow &&
            !lname.includes('line') &&
            !lname.includes('dash') &&
            !lname.includes('text');

          if (mesh.material) {
            const mats = Array.isArray(mesh.material) ? mesh.material : [mesh.material];
            for (const m of mats) {
              this.applyAnisotropy(m, maxAniso);
              const sm = m as THREE.MeshStandardMaterial;
              const mn = (sm.name || '').toLowerCase();

              // Check ONLY material name (NEVER mesh name like Drum_Window_*!)
              // so MAT_Trim_Cream / Pediment / Cornice stay 100% solid opaque!
              const isMatGlass =
                mn.includes('glass_window') ||
                mn.includes('openglass') ||
                mn.includes('opensky');
              const isLampGlobe =
                mn.includes('light_warm') ||
                lname.includes('lantern') ||
                lname.includes('lamp_globe');
              const isShinyReal =
                mn.includes('copper') ||
                mn.includes('brass') ||
                mn.includes('gold') ||
                mn.includes('car_') ||
                mn.includes('rim') ||
                mn.includes('mirror');

              if (isMatGlass && 'roughness' in sm) {
                // Realistic translucent blue-slate see-through glass (NO bright white slabs!)
                sm.side = THREE.DoubleSide;
                sm.transparent = true;
                sm.opacity = 0.30;
                sm.depthWrite = false;
                sm.color.set('#4c6b82');
                sm.roughness = 0.14;
                sm.metalness = 0.08;
                sm.envMapIntensity = 0.45;
                if (!this.windowMats.includes(sm)) this.windowMats.push(sm);
              } else if (isLampGlobe && 'emissive' in sm) {
                if (!this.lampMats.includes(sm)) this.lampMats.push(sm);
              } else if (isShinyReal) {
                sm.envMapIntensity = mn.includes('copper') ? 0.95 : 0.72;
              } else if ('roughness' in sm) {
                // Enforce realistic matte finish on ALL walls, pillars, stone, brick, ceilings, wood & roads!
                const isTile = mn.includes('corridor_floor') || mn.includes('marble');
                sm.roughness = isTile ? Math.max(sm.roughness, 0.56) : Math.max(sm.roughness, 0.82);
                sm.envMapIntensity = isTile ? 0.28 : 0.16;

                // CRITICAL: Blender glTF-exported wavy normal/bump maps on plaster walls, pillars,
                // trim & doors caused stark orange/blue camouflage patches under directional lights!
                const isSmoothArch =
                  mn.includes('interior_wall') ||
                  mn.includes('pillar') ||
                  mn.includes('plaster') ||
                  mn.includes('trim_cream') ||
                  mn.includes('limestone') ||
                  mn.includes('door_panel') ||
                  mn.includes('marble') ||
                  mn.includes('wood_oak') ||
                  mn.includes('light_brown_wood');
                if (isSmoothArch) {
                  if (sm.normalMap) {
                    sm.normalMap = null;
                    sm.needsUpdate = true;
                  }
                  if (sm.bumpMap) {
                    sm.bumpMap = null;
                    sm.needsUpdate = true;
                  }
                } else {
                  if (sm.normalMap) sm.normalScale.set(0.25, 0.25);
                  if (sm.bumpMap) sm.bumpScale = Math.min(sm.bumpScale || 0.02, 0.02);
                }
              }
            }
          }

          // ONLY actual walkable floor/step meshes go in groundMeshes!
          // (Previously n.startsWith('ArchFix_Stair_') accidentally included 52 handrails & posts!)
          const isStairTreads =
            n === 'ArchFix_Stair_W_G1' ||
            n === 'ArchFix_Stair_E_G1' ||
            n === 'ArchFix_Stair_W_12' ||
            n === 'ArchFix_Stair_E_12';
          const isGround =
            isStairTreads ||
            n.startsWith('StairLand_Bridge_') ||
            n.startsWith('Vestibule_Front_Step_') ||
            n.startsWith('Vestibule_Rear_Step_') ||
            n.startsWith('Slab_') ||
            n.startsWith('Floor_') ||
            n.startsWith('Site_Lawn') ||
            n.startsWith('Site_Surrounding') ||
            n.startsWith('Road_') ||
            n.startsWith('Path_') ||
            n.startsWith('Walkway_') ||
            n.startsWith('Plaza_') ||
            n.startsWith('Parking_Asphalt') ||
            n.startsWith('Sports_Turf') ||
            n.startsWith('Front_Step') ||
            n.startsWith('Rear_Step') ||
            n.startsWith('Portico_Pod') ||
            n.startsWith('REF_MPH_Floor') ||
            n.startsWith('LiftFloor_') ||
            n.startsWith('LiftThreshold_') ||
            (n.startsWith('WC_New_') && n.endsWith('_Floor'));

          const isStairRailOrGuard =
            !isStairTreads &&
            (n.startsWith('ArchFix_Guard_') ||
              (n.startsWith('ArchFix_Stair_') && (n.includes('Rail') || n.includes('Post'))));

          const isWall =
            !isGround &&
            !lname.includes('tree') &&
            !lname.includes('foliage') &&
            !lname.includes('leaf') &&
            !lname.includes('fan') &&
            !lname.includes('door') &&
            !lname.includes('gate') &&
            !lname.includes('lift_cab') &&
            !n.startsWith('LiftBtn_') &&
            !n.startsWith('LiftPanelPlate_') &&
            !n.startsWith('LiftBackWood_') &&
            !n.startsWith('LiftRail') &&
            !n.startsWith('LiftLED_') &&
            (isStairRailOrGuard ||
              n.startsWith('Ext_GF_') ||
              n.startsWith('Ext_Up_') ||
              n.startsWith('GF_') ||
              n.startsWith('F1_') ||
              n.startsWith('F2_') ||
              n.startsWith('ArchFix_Wall_') ||
              (n.startsWith('WC_New_') && n.includes('_Wall_')) ||
              n.startsWith('LiftCore_') ||
              n.startsWith('PERIM_') ||
              n.startsWith('Turf_Fence') ||
              n.startsWith('Furn_Cupboard_') ||
              n.startsWith('Furn_WoodSafe_') ||
              n.startsWith('Principal_Desk_') ||
              n.startsWith('Canteen_Table_') ||
              n.startsWith('CanExtra_Tbl_') ||
              n.startsWith('REF_STF_TableTop') ||
              n.startsWith('GF_Office_Desk_') ||
              n.startsWith('Rotunda_Col') ||
              lname.includes('bookcase') ||
              lname.includes('bookshelf'));

          if (isGround) groundMeshes.push(mesh);
          else if (isWall) wallMeshes.push(mesh);

          this.registerInteractable(mesh);
        }
      });

      this.initLifts(root);
      this.initWashroomMirrors(root);
      this.scene.add(root);
      this.wallMeshesCache = wallMeshes;
      this.controller.setCollidables(groundMeshes, wallMeshes);

      if (campusGltf.animations && campusGltf.animations.length > 0) {
        this.campusMixer = new THREE.AnimationMixer(root);
        campusGltf.animations.forEach((clip) => {
          if (clip.name.toLowerCase().includes('fan')) {
            const act = this.campusMixer!.clipAction(clip);
            act.setLoop(THREE.LoopRepeat, Infinity);
            act.play();
          }
        });
      }

      // Clone player FPP/TPP avatar FIRST from unscaled clean template
      this.playerAvatar.attachFromTemplate(teacherGltf.scene, teacherGltf.animations);
      this.teacher.attachModel(teacherGltf.scene, teacherGltf.animations);
      const startLoc = CAMPUS_LOCATIONS.main_gate;
      const isPortrait = this.camera.aspect < 0.85;

      // Responsive teacher & camera framing so teacher is ALWAYS cleanly inside portrait phone screen!
      const tx = isPortrait ? 0.35 : startLoc.teacherPos.x;
      const tz = isPortrait ? 56.2 : startLoc.teacherPos.z;
      const cz = isPortrait ? 62.6 : startLoc.camPos.z;

      const groundY = this.controller.sampleGroundAt(tx, 0, tz) ?? 0;
      this.teacher.setPosition(tx, groundY, tz);
      this.teacher.facePoint(startLoc.camPos.x, cz, true);

      const playerGround = this.controller.sampleGroundAt(startLoc.camPos.x, 0, cz) ?? 0;
      this.camera.position.set(startLoc.camPos.x, playerGround + 1.88, cz);
      this.camera.lookAt(
        isPortrait ? tx * 0.65 : startLoc.teacherPos.x * 0.45,
        groundY + (isPortrait ? 1.85 : 1.75),
        tz - (isPortrait ? 2.6 : 2.2)
      );
      this.controller.syncFromCamera(playerGround);
      this.controller.setEnabled(true);

      // Sync emissive windows & lamp globes to the active time-of-day right after loading!
      this.applyTimeOfDay(this.currentResolvedTime);

      this.callbacks.onProgress(100, 'Ready to explore!');
      dracoLoader.dispose();
      // Lightweight diagnostic handle for automated verification & coordinate checks
      (window as unknown as Record<string, unknown>).__campusDebug = {
        getPos: () => ({
          x: Number(this.camera.position.x.toFixed(2)),
          y: Number(this.camera.position.y.toFixed(2)),
          z: Number(this.camera.position.z.toFixed(2)),
        }),
        getTeacherPos: () => {
          const p = this.teacher.getPosition();
          return { x: Number(p.x.toFixed(2)), y: Number(p.y.toFixed(2)), z: Number(p.z.toFixed(2)) };
        },
        getDoorCount: () => this.autoDoors.length,
        getOpenDoors: () =>
          this.autoDoors
            .filter((d) => Math.abs(d.currentAngle) > 0.15)
            .map((d) => d.obj.name),
        setView: (x: number, y: number, z: number, lx: number, ly: number, lz: number) => {
          this.hasAppliedTppOffset = false;
          this.camera.position.set(x, y, z);
          this.camera.lookAt(lx, ly, lz);
          const gy = this.controller.sampleGroundAt(x, y - 1.88, z) ?? Math.max(0, y - 1.88);
          this.controller.syncFromCamera(gy);
        },
        groundCount: () => groundMeshes.length,
        wallCount: () => wallMeshes.length,
      };
      this.callbacks.onReady();
    } catch (err) {
      console.error('Asset load error:', err);
      this.callbacks.onError('Could not load 3D campus assets. Please refresh the page.');
    }
  }

  private initWashroomMirrors(root: THREE.Object3D): void {
    // Mount real-time planar Reflector mirrors on ALL 6 Boys & Girls washroom mirrors!
    const box = new THREE.Box3();
    const size = new THREE.Vector3();
    const center = new THREE.Vector3();
    const res = this.isMobile ? 256 : 512;

    root.traverse((obj) => {
      if (!(obj as THREE.Mesh).isMesh || !obj.name.startsWith('Mirror_WC_')) return;
      obj.updateMatrixWorld(true);
      box.setFromObject(obj);
      box.getSize(size);
      box.getCenter(center);

      // In Three.js Y-up: mirror runs along Z (Blender Y), vertical along Y (Blender Z)
      const width = Math.max(0.5, size.z);
      const height = Math.max(0.5, size.y);
      const isBoys = obj.name.includes('_Boys');

      const geo = new THREE.PlaneGeometry(width, height);
      const reflector = new Reflector(geo, {
        clipBias: 0.003,
        textureWidth: res,
        textureHeight: res,
        color: 0xd4dde5,
      });

      // Boys mirror sits on EAST wall facing -X; Girls mirror sits on WEST wall facing +X
      reflector.position.set(
        isBoys ? box.min.x - 0.006 : box.max.x + 0.006,
        center.y,
        center.z
      );
      reflector.rotation.y = isBoys ? -Math.PI / 2 : Math.PI / 2;
      reflector.visible = false; // Enabled dynamically only when player is near!

      // Show full player avatar head inside real-time washroom mirrors even when in FPP!
      const origBeforeRender = reflector.onBeforeRender;
      reflector.onBeforeRender = (renderer, scene, camera, geometry, material, group) => {
        if (this.viewMode === 'fpp') this.playerAvatar.setHeadVisible(true);
        origBeforeRender.call(reflector, renderer, scene, camera, geometry, material, group);
        if (this.viewMode === 'fpp') this.playerAvatar.setHeadVisible(false);
      };

      this.scene.add(reflector);
      this.wcReflectors.push({ mesh: reflector, center: center.clone() });
    });
  }

  private updateWashroomMirrors(): void {
    if (this.wcReflectors.length === 0) return;
    const px = this.camera.position.x;
    const py = this.camera.position.y;
    const pz = this.camera.position.z;
    for (let i = 0; i < this.wcReflectors.length; i++) {
      const r = this.wcReflectors[i];
      const dy = Math.abs(py - r.center.y);
      const dSq = (px - r.center.x) ** 2 + (pz - r.center.z) ** 2;
      r.mesh.visible = dy < 2.8 && dSq < 121.0; // within 11m & same floor -> zero FPS waste!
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

    // Register clickable physical 3D button meshes inside both elevator cabs
    // (glTF splits multi-material LiftBtn_* nodes into child primitives under a named Group)
    this.liftButtonMeshes = [];
    root.traverse((obj) => {
      const m = obj.name.match(/^LiftBtn_(West|East)_(0|1|2|Open|Close)$/);
      if (!m) return;
      const liftId = m[1].toLowerCase() as 'west' | 'east';
      const action = m[2] as '0' | '1' | '2' | 'Open' | 'Close';
      const registerMesh = (mesh: THREE.Mesh) => {
        const srcMat = Array.isArray(mesh.material) ? mesh.material[0] : mesh.material;
        const std = srcMat as THREE.MeshStandardMaterial;
        const hasIconMap = Boolean(std && std.map);
        const mat = std ? std.clone() : new THREE.MeshStandardMaterial();
        if (hasIconMap) {
          mat.emissiveMap = mat.map;
          mat.emissive.set('#ffffff');
        }
        mesh.material = mat;
        this.liftButtonMeshes.push({ mesh, liftId, action, mat: hasIconMap ? mat : (null as unknown as THREE.MeshStandardMaterial) });
      };
      if ((obj as THREE.Mesh).isMesh) {
        registerMesh(obj as THREE.Mesh);
      } else {
        obj.traverse((child) => {
          if ((child as THREE.Mesh).isMesh) registerMesh(child as THREE.Mesh);
        });
      }
    });
  }

  private handleLiftBtnPointerDown(e: PointerEvent): void {
    this.btnPointerDownPos.x = e.clientX;
    this.btnPointerDownPos.y = e.clientY;
  }

  private handleLiftBtnPointerUp(e: PointerEvent): void {
    if (this.liftButtonMeshes.length === 0) return;
    // Ignore drag-to-look releases so turning the camera never accidentally presses a button
    const moveDist = Math.hypot(
      e.clientX - this.btnPointerDownPos.x,
      e.clientY - this.btnPointerDownPos.y
    );
    if (moveDist > 8) return;

    const rect = this.renderer.domElement.getBoundingClientRect();
    this.btnNdc.x = ((e.clientX - rect.left) / rect.width) * 2 - 1;
    this.btnNdc.y = -((e.clientY - rect.top) / rect.height) * 2 + 1;
    this.btnRaycaster.setFromCamera(this.btnNdc, this.camera);
    this.btnRaycaster.far = 4.6;

    const hits = this.btnRaycaster.intersectObjects(
      this.liftButtonMeshes.map((b) => b.mesh),
      false
    );
    if (hits.length === 0) return;
    const hitBtn = this.liftButtonMeshes.find((b) => b.mesh === hits[0].object);
    if (!hitBtn) return;

    if (hitBtn.action === 'Open') {
      const lift = this.lifts.find((l) => l.id === hitBtn.liftId);
      if (lift && lift.phase !== 'moving') {
        lift.phase = 'doors_opening';
        lift.openTimer = 5.2;
        this.audio.playChime();
      }
    } else if (hitBtn.action === 'Close') {
      const lift = this.lifts.find((l) => l.id === hitBtn.liftId);
      if (lift && (lift.phase === 'doors_open' || lift.phase === 'doors_opening')) {
        lift.phase = 'doors_closing';
      }
    } else {
      const fl = Number(hitBtn.action) as 0 | 1 | 2;
      this.requestLiftFloor(hitBtn.liftId, fl);
    }
  }

  public setViewMode(mode: 'fpp' | 'tpp'): void {
    this.viewMode = mode;
    if (mode === 'fpp' && this.hasAppliedTppOffset) {
      this.camera.position.copy(this.savedLogicalCamPos);
      this.hasAppliedTppOffset = false;
    }
    this.playerAvatar.setHeadVisible(mode === 'tpp');
  }

  public toggleViewMode(): 'fpp' | 'tpp' {
    const next = this.viewMode === 'fpp' ? 'tpp' : 'fpp';
    this.setViewMode(next);
    return next;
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
    const doorSlideDist = 1.02;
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

      // Apply smooth cubic ease-in-out sliding door positions (left slides -X, right slides +X)
      for (let fl = 0; fl < 3; fl++) {
        const pair = lift.doors[fl];
        const t = pair.openAmount;
        const eased = t < 0.5 ? 4 * t * t * t : 1 - Math.pow(-2 * t + 2, 3) / 2;
        if (pair.left) pair.left.position.x = pair.baseLeftX - eased * doorSlideDist;
        if (pair.right) pair.right.position.x = pair.baseRightX + eased * doorSlideDist;
      }

      // Live emissive highlight on physical 3D cab buttons!
      for (let bi = 0; bi < this.liftButtonMeshes.length; bi++) {
        const b = this.liftButtonMeshes[bi];
        if (b.liftId !== lift.id || !b.mat) continue;
        if (b.action === 'Open' || b.action === 'Close') {
          const isOpenActive =
            b.action === 'Open' && (lift.phase === 'doors_opening' || lift.phase === 'doors_open');
          const isCloseActive = b.action === 'Close' && lift.phase === 'doors_closing';
          b.mat.emissiveIntensity = isOpenActive || isCloseActive ? 2.4 : 0.9;
        } else {
          const fl = Number(b.action) as 0 | 1 | 2;
          const isTarget = lift.phase === 'moving' && lift.targetFloor === fl;
          const isHere = lift.currentFloor === fl && lift.phase !== 'moving';
          b.mat.emissiveIntensity = isTarget ? 3.2 : isHere ? 2.2 : 0.72;
        }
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
    let nearPlayerDoor = 0;
    let nearTeacherDoor = 0;

    // Realistic spring-damper hydraulic door physics!
    for (let i = 0; i < this.autoDoors.length; i++) {
      const d = this.autoDoors[i];
      const dxP = pPos.x - d.worldPos.x;
      const dzP = pPos.z - d.worldPos.z;
      const dyP = Math.abs(pPos.y - d.worldPos.y);
      const dxT = tPos.x - d.worldPos.x;
      const dzT = tPos.z - d.worldPos.z;
      const dyT = Math.abs(tPos.y - d.worldPos.y);

      const dPSq = dxP * dxP + dzP * dzP;
      const dTSq = dxT * dxT + dzT * dzT;
      if (dPSq < 2.25 && dyP < 2.4) nearPlayerDoor = 1;
      if (dTSq < 2.25 && dyT < 2.4) nearTeacherDoor = 1;

      const tdSq = d.triggerDist * d.triggerDist;
      const shouldOpen =
        (dPSq < tdSq && dyP < 2.8) ||
        (dTSq < tdSq && dyT < 2.8);

      const target = shouldOpen ? d.openAngle : 0;
      const stiffness = 28.0;
      const damping = 10.6; // Crisp critically-damped smooth open/close with zero bounce!

      const force = (target - d.currentAngle) * stiffness - d.angularVelocity * damping;
      d.angularVelocity += force * dt;
      d.currentAngle += d.angularVelocity * dt;

      // Soft physical latch stop when virtually closed
      if (!shouldOpen && Math.abs(d.currentAngle) < 0.002 && Math.abs(d.angularVelocity) < 0.01) {
        d.currentAngle = 0;
        d.angularVelocity = 0;
      }
      d.obj.rotation.y = d.baseRotY + d.currentAngle;
    }
    this.playerDoorReach = nearPlayerDoor;
    this.teacherDoorReach = nearTeacherDoor;
  }

  public setReadingBook(reading: boolean): void {
    this.readingBook = reading;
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

    // Distance-cull interactables first -> skips 98% of meshes!
    const px = this.camera.position.x;
    const py = this.camera.position.y;
    const pz = this.camera.position.z;
    const nearby: THREE.Object3D[] = [];
    for (let i = 0; i < this.interactables.length; i++) {
      const it = this.interactables[i];
      const dx = it.prompt.pos.x - px;
      const dy = it.prompt.pos.y - py;
      const dz = it.prompt.pos.z - pz;
      if (dx * dx + dy * dy + dz * dz < 36.0) {
        nearby.push(it.obj);
      }
    }

    if (nearby.length === 0) {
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

    const hits = this.interactRaycaster.intersectObjects(nearby, false);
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
    const arrowCount = Math.min(34, Math.max(6, Math.floor(totalLen / 2.8)));

    // Sleek golden 3D directional chevron arrow pointing forward along path tangent!
    const shape = new THREE.Shape();
    shape.moveTo(0, 0.42);
    shape.lineTo(0.36, -0.18);
    shape.lineTo(0.16, -0.18);
    shape.lineTo(0, 0.12);
    shape.lineTo(-0.16, -0.18);
    shape.lineTo(-0.36, -0.18);
    shape.closePath();

    const arrowGeo = new THREE.ExtrudeGeometry(shape, {
      depth: 0.04,
      bevelEnabled: false,
    });
    // Lay arrow flat on XZ plane pointing along +Z so lookAt(ahead) points cleanly forward!
    arrowGeo.rotateX(Math.PI / 2);

    const arrowMat = new THREE.MeshBasicMaterial({
      color: '#facc15',
      transparent: true,
      opacity: 0.88,
      side: THREE.DoubleSide,
    });
    this.trailSharedMat = arrowMat;

    const p = new THREE.Vector3();
    const ahead = new THREE.Vector3();
    for (let i = 1; i <= arrowCount; i++) {
      const t = i / (arrowCount + 1);
      curve.getPointAt(t, p);
      curve.getPointAt(Math.min(1, t + 0.03), ahead);
      const arrow = new THREE.Mesh(arrowGeo, arrowMat);
      arrow.position.set(p.x, p.y + 0.12, p.z);
      arrow.lookAt(ahead.x, p.y + 0.12, ahead.z);
      this.guideTrailGroup.add(arrow);
    }

    const endPt = curve.getPointAt(1);
    const ringGeo = new THREE.RingGeometry(0.68, 0.96, 28);
    ringGeo.rotateX(-Math.PI / 2);
    const ringMat = new THREE.MeshBasicMaterial({
      color: '#fde047',
      side: THREE.DoubleSide,
      transparent: true,
      opacity: 0.88,
    });
    const ring = new THREE.Mesh(ringGeo, ringMat);
    ring.position.set(endPt.x, endPt.y + 0.12, endPt.z);
    this.guideTrailGroup.add(ring);
  }

  private clear3DGuideTrail(): void {
    while (this.guideTrailGroup.children.length > 0) {
      const child = this.guideTrailGroup.children[0] as THREE.Mesh;
      this.guideTrailGroup.remove(child);
      child.geometry?.dispose();
    }
    this.trailSharedMat?.dispose();
    this.trailSharedMat = null;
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
    this.activeCurve = new THREE.CatmullRomCurve3(curvePts, false, 'catmullrom', 0.12);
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

  private hasClearLineTo(fromX: number, fromY: number, fromZ: number, toX: number, toZ: number): boolean {
    if (this.wallMeshesCache.length === 0) return true;
    const dx = toX - fromX;
    const dz = toZ - fromZ;
    const dist = Math.hypot(dx, dz);
    if (dist < 0.2) return true;
    const orig = new THREE.Vector3(fromX, fromY + 1.0, fromZ);
    const dir = new THREE.Vector3(dx / dist, 0, dz / dist);
    this.teacherRaycaster.set(orig, dir);
    this.teacherRaycaster.near = 0.15;
    this.teacherRaycaster.far = Math.max(0.2, dist - 0.35);
    const hits = this.teacherRaycaster.intersectObjects(this.wallMeshesCache, false);
    return !hits.some((h) => !h.face || Math.abs(h.face.normal.y) < 0.65);
  }

  private moveTeacherSafe(targetX: number, targetZ: number, curY: number, speed: number, dt: number): boolean {
    const tPos = this.teacher.getPosition();
    const dx = targetX - tPos.x;
    const dz = targetZ - tPos.z;
    const dist = Math.hypot(dx, dz);
    if (dist < 0.08) return false;
    const step = Math.min(dist, speed * dt);
    const nx = dx / dist;
    const nz = dz / dist;

    let moveX = nx * step;
    let moveZ = nz * step;
    const clearance = 0.64;

    if (this.wallMeshesCache.length > 0) {
      for (const hOff of [0.65, 1.25]) {
        const orig = new THREE.Vector3(tPos.x, curY + hOff, tPos.z);
        if (Math.abs(moveX) > 0.001) {
          this.teacherRaycaster.set(orig, new THREE.Vector3(Math.sign(moveX), 0, 0));
          this.teacherRaycaster.far = clearance;
          const hitX = this.teacherRaycaster.intersectObjects(this.wallMeshesCache, false);
          if (hitX.some((h) => !h.face || Math.abs(h.face.normal.y) < 0.65)) moveX = 0;
        }
        if (Math.abs(moveZ) > 0.001) {
          this.teacherRaycaster.set(orig, new THREE.Vector3(0, 0, Math.sign(moveZ)));
          this.teacherRaycaster.far = clearance;
          const hitZ = this.teacherRaycaster.intersectObjects(this.wallMeshesCache, false);
          if (hitZ.some((h) => !h.face || Math.abs(h.face.normal.y) < 0.65)) moveZ = 0;
        }
      }
    }

    if (Math.abs(moveX) < 0.001 && Math.abs(moveZ) < 0.001) {
      return false;
    }

    const nextX = tPos.x + moveX;
    const nextZ = tPos.z + moveZ;
    const gY = this.controller.sampleGroundAt(nextX, curY, nextZ);
    // Strict ground check: NEVER float off ledges or walk through air!
    if (gY === null || Math.abs(gY - curY) > 0.72) {
      return false;
    }
    this.teacher.setPosition(nextX, gY, nextZ);
    this.teacher.facePoint(tPos.x + nx * 2, tPos.z + nz * 2);
    return true;
  }

  private updateTeacherEscort(dt: number, playerFootY: number, playerYaw: number): void {
    const tPos = this.teacher.getPosition();
    const pX = this.camera.position.x;
    const pZ = this.camera.position.z;
    const distToPlayer = Math.hypot(pX - tPos.x, pZ - tPos.z);

    // Idle companion tracking: strictly line-of-sight & same floor (ZERO wall passthrough, ZERO teleporting!)
    if (!this.activeCurve || !this.activeTarget || this.arrivedAtTarget) {
      const floorGap = Math.abs(playerFootY - tPos.y);
      if (floorGap > 1.8) {
        // Never fly or teleport across floors — stay grounded on current landing & wait!
        this.teacher.setWalking(false);
        this.teacher.facePoint(pX, pZ);
        return;
      }
      if (distToPlayer > 4.2 && this.hasClearLineTo(tPos.x, tPos.y, tPos.z, pX, pZ)) {
        const goalX = pX + Math.cos(playerYaw) * 2.1 - Math.sin(playerYaw) * 1.2;
        const goalZ = pZ - Math.sin(playerYaw) * 2.1 - Math.cos(playerYaw) * 1.2;
        const moved = this.moveTeacherSafe(goalX, goalZ, tPos.y, 4.0, dt);
        this.teacher.setWalking(moved);
        if (!moved) this.teacher.facePoint(pX, pZ);
      } else {
        this.teacher.setWalking(false);
        this.teacher.facePoint(pX, pZ);
      }
      return;
    }

    if (this.teacherProgress < 1) {
      if (!this.autoFollow && distToPlayer > 11.5) {
        this.teacher.setWalking(false);
        this.teacher.facePoint(pX, pZ);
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
      this.teacher.facePoint(pX, pZ);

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
    this.controller.updateBaseFovForAspect(this.camera.aspect);
    this.renderer.setSize(w, h);
  }

  private animate = (): void => {
    if (this.disposed) return;
    this.rafId = requestAnimationFrame(this.animate);

    const delta = Math.min(this.clock.getDelta(), 0.05);

    // Restore logical eye position before physics/triggers if previous frame rendered in TPP
    if (this.hasAppliedTppOffset) {
      this.camera.position.copy(this.savedLogicalCamPos);
      this.hasAppliedTppOffset = false;
    }

    if (this.campusMixer) {
      this.campusMixer.update(delta * 0.65);
    }

    const pose = this.controller.update(delta, this.autoFollow && this.activeCurve !== null);

    this.updateAutoDoors(delta);
    this.updateLifts(delta, pose.y);
    this.updateTeacherEscort(delta, pose.y, pose.yaw);

    const playerDy = Math.abs(pose.y - this.lastPlayerY) / Math.max(0.008, delta);
    this.lastPlayerY = pose.y;
    const tPosNow = this.teacher.getPosition();
    const teacherDy = Math.abs(tPosNow.y - this.lastTeacherY) / Math.max(0.008, delta);
    this.lastTeacherY = tPosNow.y;
    const teacherDist = Math.hypot(pose.x - tPosNow.x, pose.z - tPosNow.z);

    this.teacher.update(delta, {
      talking: this.lastTeacherState === 'waiting' || (this.lastTeacherState === 'idle' && teacherDist < 5.6),
      doorReach: this.teacherDoorReach,
      holdingBook: this.readingBook && teacherDist < 6.0,
      climbingStairs: teacherDy > 0.25 && this.carryingLiftId === null,
    });
    this.playerAvatar.update(
      delta,
      pose.x,
      pose.y,
      pose.z,
      pose.yaw,
      pose.moving,
      pose.sprinting,
      pose.seated,
      this.viewMode,
      {
        doorReach: this.playerDoorReach,
        holdingBook: this.readingBook,
        climbingStairs: playerDy > 0.25 && this.carryingLiftId === null,
      }
    );

    // Apply clean over-the-shoulder Third-Person (TPP) camera (NEVER shoots up above balconies!)
    if (this.viewMode === 'tpp') {
      this.savedLogicalCamPos.copy(this.camera.position);
      const horizBack = Math.cos(THREE.MathUtils.clamp(pose.pitch, -0.35, 0.35));
      const vertOffset = THREE.MathUtils.clamp(0.14 - pose.pitch * 0.22, 0.06, 0.26);
      const backDir = new THREE.Vector3(
        Math.sin(pose.yaw) * horizBack,
        vertOffset,
        Math.cos(pose.yaw) * horizBack
      ).normalize();
      let desiredDist = 2.75;
      const anchor = new THREE.Vector3(pose.x, pose.y + 1.56, pose.z);
      if (this.wallMeshesCache.length > 0) {
        this.tppRaycaster.set(anchor, backDir);
        this.tppRaycaster.near = 0.22;
        this.tppRaycaster.far = desiredDist + 0.3;
        const hits = this.tppRaycaster.intersectObjects(this.wallMeshesCache, false);
        if (hits.length > 0) {
          desiredDist = Math.max(0.85, hits[0].distance - 0.3);
        }
      }
      this.camera.position.copy(anchor).addScaledVector(backDir, desiredDist);
      // Keep camera safely below indoor ceiling height
      if (this.camera.position.y > pose.y + 2.45) {
        this.camera.position.y = pose.y + 2.45;
      }
      const lookAhead = new THREE.Vector3(
        pose.x - Math.sin(pose.yaw) * 4.5,
        pose.y + 1.48 + THREE.MathUtils.clamp(pose.pitch, -0.45, 0.45) * 1.8,
        pose.z - Math.cos(pose.yaw) * 4.5
      );
      this.camera.lookAt(lookAhead);
      this.hasAppliedTppOffset = true;
    }

    this.updateWashroomMirrors();

    // Follow active time-of-day sun direction (NOT a hardcoded angle!)
    if (
      this.sunLight &&
      Math.hypot(pose.x - this.lastSunAnchor.x, pose.z - this.lastSunAnchor.z) > 2.5
    ) {
      this.lastSunAnchor.set(pose.x, pose.y, pose.z);
      this.sunLight.target.position.set(pose.x, pose.y, pose.z);
      this.sunLight.position.copy(this.sunDir).multiplyScalar(92).add(this.sunLight.target.position);
    }

    const now = performance.now();
    if (now - this.lastInteractCheck > 180) {
      this.lastInteractCheck = now;
      this.updateInteractablesCheck();
    }

    const t = now * 0.002;
    if (this.dustParticles) {
      this.dustParticles.position.y = Math.sin(t * 0.4) * 0.35;
    }
    if (this.trailSharedMat) {
      this.trailSharedMat.opacity = 0.55 + 0.32 * Math.sin(t * 3);
    }
    if (this.guideTrailGroup.children.length > 0) {
      const ring = this.guideTrailGroup.children[this.guideTrailGroup.children.length - 1];
      const s = 1 + Math.sin(t * 2.5) * 0.14;
      ring.scale.set(s, s, 1);
    }

    // Throttle React HUD pose updates to ~10 Hz (eliminates React re-render lag on mobile!)
    if (now - this.lastPoseEmit > 100) {
      this.lastPoseEmit = now;
      this.callbacks.onPoseUpdate(pose);
    }

    this.renderer.render(this.scene, this.camera);
  };

  public dispose(): void {
    this.disposed = true;
    cancelAnimationFrame(this.rafId);
    window.removeEventListener('resize', this.boundResize);
    this.renderer.domElement.removeEventListener('pointerdown', this.boundBtnDown);
    this.renderer.domElement.removeEventListener('pointerup', this.boundBtnUp);
    this.controller.dispose();
    this.audio.dispose();
    // Dispose GPU resources cleanly
    for (const r of this.wcReflectors) {
      r.mesh.getRenderTarget?.()?.dispose();
      r.mesh.geometry?.dispose();
    }
    this.wcReflectors = [];
    this.envRT?.dispose();
    this.pmremGen.dispose();
    this.renderer.dispose();
    if (this.renderer.domElement.parentNode === this.container) {
      this.container.removeChild(this.renderer.domElement);
    }
  }
}
