import * as THREE from 'three';

export interface PlayerPose {
  x: number;
  y: number;
  z: number;
  yaw: number;
  pitch: number;
  floor: 'G' | '1' | '2';
  moving: boolean;
  sprinting: boolean;
  seated: boolean;
}

const EYE_HEIGHT = 1.88;
const SEATED_HEIGHT = 1.18;
const WALK_SPEED = 5.2;
const SPRINT_SPEED = 8.9;
const TURN_SPEED = 1.65;
const WALL_CLEARANCE = 0.62;
const BASE_FOV = 54;
const SPRINT_FOV = 59.5;

/**
 * Always-on Realistic First-Person Controller:
 * - Keyboard: W/Up, S/Down, A/D strafe, Left/Right or Q/E turn, Shift sprint
 * - Desktop Mouse: drag to look or double-click for Pointer-Lock
 * - Mobile Touch: single-finger drag to look + virtual analog joystick
 * - Phone Gyroscope: DeviceOrientationEvent (iOS 13+ permission + Android)
 * - Seated State: smoothly lowers camera onto chairs/benches; move or press E to stand
 */
export class FirstPersonController {
  private camera: THREE.PerspectiveCamera;
  private domElement: HTMLElement;
  private raycaster = new THREE.Raycaster();
  private collidables: THREE.Object3D[] = [];

  private keys = new Set<string>();
  private enabled = true;
  private isDragging = false;
  private lastPointerX = 0;
  private lastPointerY = 0;
  private pointerLocked = false;

  // Mobile touch look state
  private activeLookTouchId: number | null = null;
  private lastTouchX = 0;
  private lastTouchY = 0;
  private virtualForward = 0;
  private virtualRight = 0;
  private liftCarryTimer = 0;
  private liftCarryY = 0;

  // Gyroscope state
  private gyroEnabled = false;
  private gyroBaseAlpha: number | null = null;
  private gyroYawOffset = 0;
  private gyroPitch = 0;

  private yaw = 0;
  private pitch = 0;
  private targetYaw = 0;
  private targetPitch = 0;

  private velocity = new THREE.Vector3();
  private bobTimer = 0;
  private breathTimer = 0;
  private baseGroundY = 0;
  private currentRoll = 0;
  private currentFov = BASE_FOV;

  // Seated transition state
  private seated = false;
  private preSeatPos = new THREE.Vector3();
  private seatTargetPos = new THREE.Vector3();
  private currentEyeOffset = EYE_HEIGHT;

  public onStep?: (sprinting: boolean) => void;
  public onStandUp?: () => void;
  public onManualMove?: () => void;
  private lastBobSin = 0;

  private boundKeyDown: (e: KeyboardEvent) => void;
  private boundKeyUp: (e: KeyboardEvent) => void;
  private boundMouseDown: (e: MouseEvent) => void;
  private boundMouseMove: (e: MouseEvent) => void;
  private boundMouseUp: () => void;
  private boundTouchStart: (e: TouchEvent) => void;
  private boundTouchMove: (e: TouchEvent) => void;
  private boundTouchEnd: (e: TouchEvent) => void;
  private boundPointerLockChange: () => void;
  private boundDeviceOrientation: (e: DeviceOrientationEvent) => void;

  constructor(camera: THREE.PerspectiveCamera, domElement: HTMLElement) {
    this.camera = camera;
    this.domElement = domElement;
    this.camera.rotation.order = 'YXZ';

    this.boundKeyDown = this.handleKeyDown.bind(this);
    this.boundKeyUp = this.handleKeyUp.bind(this);
    this.boundMouseDown = this.handleMouseDown.bind(this);
    this.boundMouseMove = this.handleMouseMove.bind(this);
    this.boundMouseUp = this.handleMouseUp.bind(this);
    this.boundTouchStart = this.handleTouchStart.bind(this);
    this.boundTouchMove = this.handleTouchMove.bind(this);
    this.boundTouchEnd = this.handleTouchEnd.bind(this);
    this.boundPointerLockChange = this.handlePointerLockChange.bind(this);
    this.boundDeviceOrientation = this.handleDeviceOrientation.bind(this);

    window.addEventListener('keydown', this.boundKeyDown);
    window.addEventListener('keyup', this.boundKeyUp);
    this.domElement.addEventListener('mousedown', this.boundMouseDown);
    window.addEventListener('mousemove', this.boundMouseMove);
    window.addEventListener('mouseup', this.boundMouseUp);
    this.domElement.addEventListener('touchstart', this.boundTouchStart, { passive: true });
    this.domElement.addEventListener('touchmove', this.boundTouchMove, { passive: false });
    this.domElement.addEventListener('touchend', this.boundTouchEnd, { passive: true });
    this.domElement.addEventListener('touchcancel', this.boundTouchEnd, { passive: true });
    document.addEventListener('pointerlockchange', this.boundPointerLockChange);
  }

  public setCollidables(objects: THREE.Object3D[]): void {
    this.collidables = objects;
  }

  public setEnabled(enabled: boolean): void {
    this.enabled = enabled;
    if (!enabled) {
      this.velocity.set(0, 0, 0);
      this.isDragging = false;
      this.exitPointerLock();
    }
  }

  public isEnabled(): boolean {
    return this.enabled;
  }

  public isSeated(): boolean {
    return this.seated;
  }

  public sitOn(seatWorldPos: THREE.Vector3, groundY: number): void {
    if (!this.seated) {
      this.preSeatPos.copy(this.camera.position);
    }
    this.seated = true;
    this.velocity.set(0, 0, 0);
    this.seatTargetPos.set(seatWorldPos.x, groundY + SEATED_HEIGHT, seatWorldPos.z);
    this.baseGroundY = groundY;
  }

  public standUp(): void {
    if (!this.seated) return;
    this.seated = false;
    this.camera.position.x = this.preSeatPos.x;
    this.camera.position.z = this.preSeatPos.z;
    this.onStandUp?.();
  }

  public setLiftCarryY(footY: number): void {
    this.liftCarryY = footY;
    this.baseGroundY = footY;
    this.liftCarryTimer = 0.25;
  }

  public setVirtualMove(forward: number, right: number): void {
    this.virtualForward = THREE.MathUtils.clamp(forward, -1, 1);
    this.virtualRight = THREE.MathUtils.clamp(right, -1, 1);
    if (this.seated && (Math.abs(forward) > 0.35 || Math.abs(right) > 0.35)) {
      this.standUp();
    }
    if (Math.abs(forward) > 0.25 || Math.abs(right) > 0.25) {
      this.onManualMove?.();
    }
  }

  public async enableGyro(): Promise<boolean> {
    if (typeof window === 'undefined' || !('DeviceOrientationEvent' in window)) {
      return false;
    }
    try {
      const DOE = DeviceOrientationEvent as unknown as {
        requestPermission?: () => Promise<'granted' | 'denied'>;
      };
      if (typeof DOE.requestPermission === 'function') {
        const res = await DOE.requestPermission();
        if (res !== 'granted') return false;
      }
      this.gyroBaseAlpha = null;
      this.gyroYawOffset = this.targetYaw;
      this.gyroEnabled = true;
      window.addEventListener('deviceorientation', this.boundDeviceOrientation, true);
      return true;
    } catch {
      return false;
    }
  }

  public disableGyro(): void {
    this.gyroEnabled = false;
    this.gyroBaseAlpha = null;
    window.removeEventListener('deviceorientation', this.boundDeviceOrientation, true);
  }

  public isGyroEnabled(): boolean {
    return this.gyroEnabled;
  }

  private handleDeviceOrientation(e: DeviceOrientationEvent): void {
    if (!this.gyroEnabled || e.alpha === null || e.beta === null) return;
    if (this.gyroBaseAlpha === null) {
      this.gyroBaseAlpha = e.alpha;
    }
    const deltaAlpha = THREE.MathUtils.degToRad(e.alpha - this.gyroBaseAlpha);
    // Natural handheld phone pitch (beta around ~75-90deg is looking level ahead)
    const rawPitch = THREE.MathUtils.degToRad((e.beta - 80) * 0.85);
    this.gyroPitch = THREE.MathUtils.clamp(rawPitch, -1.05, 1.05);
    this.targetYaw = this.gyroYawOffset + deltaAlpha;
    this.targetPitch = this.gyroPitch;
  }

  public requestPointerLock(): void {
    if (!this.enabled) return;
    try {
      if (this.domElement.requestPointerLock) {
        this.domElement.requestPointerLock();
      }
    } catch {
      // Fallback drag-to-look remains active
    }
  }

  public exitPointerLock(): void {
    try {
      if (document.pointerLockElement === this.domElement && document.exitPointerLock) {
        document.exitPointerLock();
      }
    } catch {
      // Ignore
    }
  }

  public setLookAnglesSmooth(targetYaw: number, targetPitch: number, groundY: number, alpha: number): void {
    let diff = targetYaw - this.targetYaw;
    while (diff > Math.PI) diff -= Math.PI * 2;
    while (diff < -Math.PI) diff += Math.PI * 2;
    this.targetYaw += diff * alpha;
    this.yaw = this.targetYaw;
    this.targetPitch = THREE.MathUtils.lerp(this.targetPitch, THREE.MathUtils.clamp(targetPitch, -1.12, 1.12), alpha);
    this.pitch = this.targetPitch;
    this.baseGroundY = groundY;
    this.velocity.set(0, 0, 0);
  }

  public syncFromCamera(groundY?: number): void {
    const euler = new THREE.Euler().setFromQuaternion(this.camera.quaternion, 'YXZ');
    this.yaw = euler.y;
    this.pitch = THREE.MathUtils.clamp(euler.x, -1.12, 1.12);
    this.targetYaw = this.yaw;
    this.targetPitch = this.pitch;
    this.baseGroundY = groundY !== undefined ? groundY : Math.max(0, this.camera.position.y - EYE_HEIGHT);
  }

  private handleKeyDown(e: KeyboardEvent): void {
    const code = e.code;
    if (
      code === 'KeyW' ||
      code === 'KeyA' ||
      code === 'KeyS' ||
      code === 'KeyD' ||
      code === 'KeyQ' ||
      code === 'KeyE' ||
      code === 'ArrowUp' ||
      code === 'ArrowDown' ||
      code === 'ArrowLeft' ||
      code === 'ArrowRight' ||
      code === 'ShiftLeft' ||
      code === 'ShiftRight'
    ) {
      if (code.startsWith('Arrow')) {
        e.preventDefault();
      }
      if (this.seated && (code === 'KeyW' || code === 'KeyS' || code === 'KeyA' || code === 'KeyD' || code === 'ArrowUp' || code === 'ArrowDown')) {
        this.standUp();
      }
      if (code === 'KeyW' || code === 'KeyS' || code === 'KeyA' || code === 'KeyD' || code === 'ArrowUp' || code === 'ArrowDown') {
        this.onManualMove?.();
      }
      this.keys.add(code);
    }
  }

  private handleKeyUp(e: KeyboardEvent): void {
    this.keys.delete(e.code);
  }

  private handleMouseDown(e: MouseEvent): void {
    if (!this.enabled || e.button !== 0) return;
    this.isDragging = true;
    this.lastPointerX = e.clientX;
    this.lastPointerY = e.clientY;
  }

  private handleMouseMove(e: MouseEvent): void {
    if (!this.enabled) return;

    if (this.pointerLocked) {
      const sens = 0.002;
      this.targetYaw -= e.movementX * sens;
      this.targetPitch = THREE.MathUtils.clamp(this.targetPitch - e.movementY * sens, -1.12, 1.12);
    } else if (this.isDragging) {
      const dx = e.clientX - this.lastPointerX;
      const dy = e.clientY - this.lastPointerY;
      this.lastPointerX = e.clientX;
      this.lastPointerY = e.clientY;
      const sens = 0.004;
      this.targetYaw -= dx * sens;
      this.targetPitch = THREE.MathUtils.clamp(this.targetPitch - dy * sens, -1.12, 1.12);
    }
  }

  private handleMouseUp(): void {
    this.isDragging = false;
  }

  private handleTouchStart(e: TouchEvent): void {
    if (!this.enabled || this.activeLookTouchId !== null) return;
    const t = e.changedTouches[0];
    if (!t) return;
    this.activeLookTouchId = t.identifier;
    this.lastTouchX = t.clientX;
    this.lastTouchY = t.clientY;
  }

  private handleTouchMove(e: TouchEvent): void {
    if (!this.enabled || this.activeLookTouchId === null) return;
    for (let i = 0; i < e.changedTouches.length; i++) {
      const t = e.changedTouches[i];
      if (t.identifier === this.activeLookTouchId) {
        e.preventDefault();
        const dx = t.clientX - this.lastTouchX;
        const dy = t.clientY - this.lastTouchY;
        this.lastTouchX = t.clientX;
        this.lastTouchY = t.clientY;
        const sens = 0.0052;
        if (this.gyroEnabled) {
          this.gyroYawOffset -= dx * sens;
        } else {
          this.targetYaw -= dx * sens;
          this.targetPitch = THREE.MathUtils.clamp(this.targetPitch - dy * sens, -1.12, 1.12);
        }
        break;
      }
    }
  }

  private handleTouchEnd(e: TouchEvent): void {
    for (let i = 0; i < e.changedTouches.length; i++) {
      if (e.changedTouches[i].identifier === this.activeLookTouchId) {
        this.activeLookTouchId = null;
        break;
      }
    }
  }

  private handlePointerLockChange(): void {
    this.pointerLocked = document.pointerLockElement === this.domElement;
  }

  private getFloorFromY(y: number): 'G' | '1' | '2' {
    if (y >= 8.2) return '2';
    if (y >= 3.6) return '1';
    return 'G';
  }

  public sampleGroundAt(x: number, currentFootY: number, z: number): number | null {
    if (this.collidables.length === 0) return null;
    const origin = new THREE.Vector3(x, currentFootY + 1.45, z);
    this.raycaster.set(origin, new THREE.Vector3(0, -1, 0));
    this.raycaster.near = 0.05;
    this.raycaster.far = 4.2;
    const hits = this.raycaster.intersectObjects(this.collidables, false);
    if (hits.length > 0) {
      return hits[0].point.y;
    }
    return null;
  }

  private isBlocked(origin: THREE.Vector3, dir: THREE.Vector3): boolean {
    if (this.collidables.length === 0 || dir.lengthSq() < 0.0001) return false;
    const nDir = dir.clone().normalize();
    this.raycaster.set(origin, nDir);
    this.raycaster.near = 0.05;
    this.raycaster.far = WALL_CLEARANCE;
    const hits = this.raycaster.intersectObjects(this.collidables, false);
    return hits.some((h) => !h.face || Math.abs(h.face.normal.y) < 0.65);
  }

  public update(delta: number): PlayerPose {
    const dt = Math.min(delta, 0.05);
    this.breathTimer += dt;

    if (this.enabled) {
      if (this.keys.has('ArrowLeft') || this.keys.has('KeyQ')) {
        if (this.gyroEnabled) this.gyroYawOffset += TURN_SPEED * dt;
        else this.targetYaw += TURN_SPEED * dt;
      }
      if (this.keys.has('ArrowRight')) {
        if (this.gyroEnabled) this.gyroYawOffset -= TURN_SPEED * dt;
        else this.targetYaw -= TURN_SPEED * dt;
      }

      const lookLerp = Math.min(1, dt * (this.gyroEnabled ? 10 : 13));
      this.yaw = THREE.MathUtils.lerp(this.yaw, this.targetYaw, lookLerp);
      this.pitch = THREE.MathUtils.lerp(this.pitch, this.targetPitch, lookLerp);

      if (this.seated) {
        this.camera.position.lerp(this.seatTargetPos, Math.min(1, dt * 6));
        const idleBreath = Math.sin(this.breathTimer * 1.6) * 0.008;
        this.camera.rotation.set(this.pitch + idleBreath * 0.25, this.yaw, 0, 'YXZ');
        return {
          x: this.camera.position.x,
          y: this.baseGroundY,
          z: this.camera.position.z,
          yaw: this.yaw,
          pitch: this.pitch,
          floor: this.getFloorFromY(this.baseGroundY),
          moving: false,
          sprinting: false,
          seated: true,
        };
      }

      let inputForward = this.virtualForward;
      let inputRight = this.virtualRight;
      if (this.keys.has('KeyW') || this.keys.has('ArrowUp')) inputForward += 1;
      if (this.keys.has('KeyS') || this.keys.has('ArrowDown')) inputForward -= 1;
      if (this.keys.has('KeyD')) inputRight += 1;
      if (this.keys.has('KeyA')) inputRight -= 1;

      const sprinting = this.keys.has('ShiftLeft') || this.keys.has('ShiftRight');
      const moveSpeed = sprinting ? SPRINT_SPEED : WALK_SPEED;

      const forward = new THREE.Vector3(-Math.sin(this.yaw), 0, -Math.cos(this.yaw));
      const right = new THREE.Vector3(Math.cos(this.yaw), 0, -Math.sin(this.yaw));
      const wishDir = new THREE.Vector3()
        .addScaledVector(forward, THREE.MathUtils.clamp(inputForward, -1, 1))
        .addScaledVector(right, THREE.MathUtils.clamp(inputRight, -1, 1));

      if (wishDir.lengthSq() > 0) {
        wishDir.normalize().multiplyScalar(moveSpeed);
      }

      const accel = wishDir.lengthSq() > 0 ? 7.8 : 6.4;
      this.velocity.x = THREE.MathUtils.lerp(this.velocity.x, wishDir.x, Math.min(1, dt * accel));
      this.velocity.z = THREE.MathUtils.lerp(this.velocity.z, wishDir.z, Math.min(1, dt * accel));

      const waist = this.camera.position.clone();
      waist.y = this.baseGroundY + 1.05;

      const stepX = this.velocity.x * dt;
      if (Math.abs(stepX) > 0.0001) {
        if (!this.isBlocked(waist, new THREE.Vector3(Math.sign(stepX), 0, 0))) {
          this.camera.position.x = THREE.MathUtils.clamp(this.camera.position.x + stepX, -82, 92);
        } else {
          this.velocity.x = 0;
        }
      }

      const stepZ = this.velocity.z * dt;
      if (Math.abs(stepZ) > 0.0001) {
        if (!this.isBlocked(waist, new THREE.Vector3(0, 0, Math.sign(stepZ)))) {
          this.camera.position.z = THREE.MathUtils.clamp(this.camera.position.z + stepZ, -58, 86);
        } else {
          this.velocity.z = 0;
        }
      }

      if (this.liftCarryTimer > 0) {
        this.liftCarryTimer = Math.max(0, this.liftCarryTimer - dt);
        this.baseGroundY = this.liftCarryY;
      } else {
        const sampledY = this.sampleGroundAt(this.camera.position.x, this.baseGroundY, this.camera.position.z);
        if (sampledY !== null) {
          this.baseGroundY = THREE.MathUtils.lerp(this.baseGroundY, sampledY, Math.min(1, dt * 10));
        } else {
          this.baseGroundY = THREE.MathUtils.lerp(this.baseGroundY, 0, Math.min(1, dt * 2.5));
        }
      }

      const speed = Math.hypot(this.velocity.x, this.velocity.z);
      const isMoving = speed > 0.25;
      let bobY = 0;
      let bobRoll = 0;
      let pitchBob = 0;

      if (isMoving) {
        const freq = sprinting ? 10.8 : 7.6;
        this.bobTimer += dt * freq;
        const factor = Math.min(1, speed / WALK_SPEED);
        const amp = factor * (sprinting ? 0.075 : 0.048);
        const s = Math.sin(this.bobTimer);
        bobY = Math.abs(s) * amp;
        bobRoll = Math.cos(this.bobTimer * 0.5) * factor * 0.0085;
        pitchBob = Math.sin(this.bobTimer * 2) * factor * 0.0035;
        if (this.lastBobSin < 0 && s >= 0) {
          this.onStep?.(sprinting);
        }
        this.lastBobSin = s;
      } else {
        bobY = Math.sin(this.breathTimer * 1.65) * 0.011;
        this.lastBobSin = 0;
      }

      this.currentEyeOffset = THREE.MathUtils.lerp(this.currentEyeOffset, EYE_HEIGHT, Math.min(1, dt * 8));

      const targetFov = isMoving && sprinting ? SPRINT_FOV : BASE_FOV;
      if (Math.abs(this.currentFov - targetFov) > 0.02) {
        this.currentFov = THREE.MathUtils.lerp(this.currentFov, targetFov, Math.min(1, dt * 5.5));
        this.camera.fov = this.currentFov;
        this.camera.updateProjectionMatrix();
      }

      const strafeRoll = -THREE.MathUtils.clamp(inputRight, -1, 1) * 0.015;
      this.currentRoll = THREE.MathUtils.lerp(this.currentRoll, strafeRoll + bobRoll, Math.min(1, dt * 8));

      this.camera.position.y = this.baseGroundY + this.currentEyeOffset + bobY;
      this.camera.rotation.set(this.pitch + pitchBob, this.yaw, this.currentRoll, 'YXZ');

      return {
        x: this.camera.position.x,
        y: this.baseGroundY,
        z: this.camera.position.z,
        yaw: this.yaw,
        pitch: this.pitch,
        floor: this.getFloorFromY(this.baseGroundY),
        moving: isMoving,
        sprinting,
        seated: false,
      };
    }

    const euler = new THREE.Euler().setFromQuaternion(this.camera.quaternion, 'YXZ');
    return {
      x: this.camera.position.x,
      y: Math.max(0, this.camera.position.y - EYE_HEIGHT),
      z: this.camera.position.z,
      yaw: euler.y,
      pitch: euler.x,
      floor: this.getFloorFromY(Math.max(0, this.camera.position.y - EYE_HEIGHT)),
      moving: false,
      sprinting: false,
      seated: false,
    };
  }

  public dispose(): void {
    window.removeEventListener('keydown', this.boundKeyDown);
    window.removeEventListener('keyup', this.boundKeyUp);
    this.domElement.removeEventListener('mousedown', this.boundMouseDown);
    window.removeEventListener('mousemove', this.boundMouseMove);
    window.removeEventListener('mouseup', this.boundMouseUp);
    this.domElement.removeEventListener('touchstart', this.boundTouchStart);
    this.domElement.removeEventListener('touchmove', this.boundTouchMove);
    this.domElement.removeEventListener('touchend', this.boundTouchEnd);
    this.domElement.removeEventListener('touchcancel', this.boundTouchEnd);
    document.removeEventListener('pointerlockchange', this.boundPointerLockChange);
    this.disableGyro();
  }
}
