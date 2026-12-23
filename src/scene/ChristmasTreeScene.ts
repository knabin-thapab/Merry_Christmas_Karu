import * as THREE from 'three';
import { OrbitControls } from 'three/addons/controls/OrbitControls.js';
import { RoomEnvironment } from 'three/addons/environments/RoomEnvironment.js';
import { EffectComposer } from 'three/addons/postprocessing/EffectComposer.js';
import { RenderPass } from 'three/addons/postprocessing/RenderPass.js';
import { UnrealBloomPass } from 'three/addons/postprocessing/UnrealBloomPass.js';
import { OutputPass } from 'three/addons/postprocessing/OutputPass.js';
import { createTreeTextures, type TreeTextureSet } from './textures';

function mulberry32(seed: number): () => number {
  let a = seed >>> 0;
  return () => {
    a |= 0;
    a = (a + 0x6d2b79f5) | 0;
    let t = Math.imul(a ^ (a >>> 15), 1 | a);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

function easeOutCubic(x: number): number {
  const c = Math.max(0, Math.min(1, x));
  return 1 - Math.pow(1 - c, 3);
}

function easeOutBack(x: number): number {
  const c = Math.max(0, Math.min(1, x));
  const c1 = 1.65;
  const c3 = c1 + 1;
  return 1 + c3 * Math.pow(c - 1, 3) + c1 * Math.pow(c - 1, 2);
}

function detectSoftwareGl(): boolean {
  try {
    const probeCanvas = document.createElement('canvas');
    const gl = probeCanvas.getContext('webgl2') || probeCanvas.getContext('webgl');
    if (!gl) return true;
    const ext = gl.getExtension('WEBGL_debug_renderer_info');
    const param = ext ? ext.UNMASKED_RENDERER_WEBGL : gl.RENDERER;
    const gpu = String(gl.getParameter(param));
    gl.getExtension('WEBGL_lose_context')?.loseContext();
    return /SwiftShader|llvmpipe|softpipe|Software|Basic Render/i.test(gpu);
  } catch {
    return false;
  }
}

function getEffectivePixelRatio(isSoftwareGl: boolean): number {
  if (isSoftwareGl) return 1;
  const isMobile =
    window.innerWidth <= 768 ||
    (typeof window.matchMedia === 'function' && window.matchMedia('(pointer: coarse)').matches);
  const cap = isMobile ? 1.5 : 2;
  return Math.min(window.devicePixelRatio || 1, cap);
}

function getPreferredCameraZ(width: number, height: number): number {
  const aspect = width / Math.max(1, height);
  if (aspect >= 0.85) return 11.4;
  // Pull back cleanly on narrow portrait phones (e.g. 360px) so the full tree width fits
  return Math.min(17.8, Math.max(11.4, 11.4 * (0.76 / aspect)));
}

/**
 * Shared beveled 3D heart geometry reused by all 5 interactive ornaments.
 */
function createHeartGeometry(): THREE.BufferGeometry {
  const shape = new THREE.Shape();
  shape.moveTo(0, -0.34);
  shape.bezierCurveTo(-0.08, -0.26, -0.44, -0.02, -0.44, 0.22);
  shape.bezierCurveTo(-0.44, 0.44, -0.18, 0.52, 0, 0.31);
  shape.bezierCurveTo(0.18, 0.52, 0.44, 0.44, 0.44, 0.22);
  shape.bezierCurveTo(0.44, -0.02, 0.08, -0.26, 0, -0.34);

  const geo = new THREE.ExtrudeGeometry(shape, {
    depth: 0.16,
    bevelEnabled: true,
    bevelThickness: 0.07,
    bevelSize: 0.06,
    bevelSegments: 3,
    curveSegments: 16,
  });
  geo.center();
  geo.computeVertexNormals();
  return geo;
}

/**
 * Smooth parametric 3D heart point used for the fairy-light finale morph.
 */
function sampleHeartPoint(u: number, out: THREE.Vector3, scale = 0.145): THREE.Vector3 {
  const s = Math.sin(u);
  const hx = 16 * s * s * s;
  const hy =
    13 * Math.cos(u) -
    5 * Math.cos(2 * u) -
    2 * Math.cos(3 * u) -
    Math.cos(4 * u);
  out.set(hx * scale, hy * scale + 3.22, 1.95 + Math.cos(u * 2) * 0.16);
  return out;
}

/**
 * Conical outer radius envelope of the Christmas tree at normalized height t ∈ [0, 1].
 */
function treeRadiusAt(t: number): number {
  const clamped = Math.max(0, Math.min(1, t));
  // Slight lush fullness in the lower third, tapering organically with real fir tier waves
  const taper = Math.pow(1 - clamped, 0.92);
  const lowerFlare = Math.sin(Math.min(1, clamped * 1.4) * Math.PI) * 0.14 * (1 - clamped);
  const tierWave = Math.sin(clamped * Math.PI * 13.0) * 0.085 * (1 - clamped * 0.68);
  return Math.max(0.08, 0.11 + 2.22 * (taper + lowerFlare) + tierWave);
}

/**
 * Smooth curved snowy dome ground height function.
 */
function groundHeightAt(x: number, z: number): number {
  const r2 = x * x + z * z;
  return -0.0155 * r2;
}

/**
 * Builds a slightly curved, drooping, V-folded pine bough plane geometry.
 * Pivot sits at (0, 0, 0) where the woody stem meets the trunk, extending along +Z.
 */
function createCurvedBoughGeometry(
  width: number,
  length: number,
  droop: number,
  vFold: number
): THREE.BufferGeometry {
  const segW = 2;
  const segL = 4;
  const geo = new THREE.PlaneGeometry(width, length, segW, segL);
  const pos = geo.attributes.position as THREE.BufferAttribute;

  for (let i = 0; i < pos.count; i++) {
    const ox = pos.getX(i); // [-width/2, width/2]
    const oy = pos.getY(i); // [-length/2, length/2]
    // Clamp v to [0, 1] because Float32 vertex values can round slightly below -length/2,
    // which would make Math.pow(v, 1.85) return NaN.
    const v = Math.max(0, Math.min(1, (oy + length * 0.5) / length)); // 0 = base, 1 = tip
    const uAbs = Math.max(0, Math.min(1, Math.abs(ox) / (width * 0.5))); // 0 = center spine, 1 = outer edge

    // Map base (v=0) to z=0, tip (v=1) to z=length
    const z = v * length;
    // Arch slightly up then droop softly downward toward tip + gentle V-fold ridge
    const archY = Math.sin(v * Math.PI * 0.85) * 0.08 * length - Math.pow(v, 1.85) * droop;
    const foldY = -uAbs * vFold * (0.45 + 0.55 * (1 - v * 0.4));

    pos.setXYZ(i, ox, archY + foldY, z);
  }

  geo.computeVertexNormals();
  geo.computeBoundingSphere();
  return geo;
}

/**
 * Builds a crisp, faceted 3D five-pointed star with raised front/back ridges.
 */
function createFacetedStarGeometry(
  outerRadius: number,
  innerRadius: number,
  depth: number
): THREE.BufferGeometry {
  const points = 5;
  const verts: number[] = [];
  const uvs: number[] = [];

  const pushTri = (
    ax: number, ay: number, az: number,
    bx: number, by: number, bz: number,
    cx: number, cy: number, cz: number
  ) => {
    verts.push(ax, ay, az, bx, by, bz, cx, cy, cz);
    uvs.push(0.5, 0.5, 0.5 + bx / (outerRadius * 2), 0.5 + by / (outerRadius * 2), 0.5 + cx / (outerRadius * 2), 0.5 + cy / (outerRadius * 2));
  };

  for (let i = 0; i < points; i++) {
    const a0 = Math.PI * 0.5 + (i * Math.PI * 2) / points;
    const aMid = a0 + Math.PI / points;
    const a1 = a0 + (Math.PI * 2) / points;

    const ox = Math.cos(a0) * outerRadius;
    const oy = Math.sin(a0) * outerRadius;
    const ix = Math.cos(aMid) * innerRadius;
    const iy = Math.sin(aMid) * innerRadius;
    const nx = Math.cos(a1) * outerRadius;
    const ny = Math.sin(a1) * outerRadius;

    // Front faces
    pushTri(0, 0, depth, ox, oy, 0, ix, iy, 0);
    pushTri(0, 0, depth, ix, iy, 0, nx, ny, 0);

    // Back faces
    pushTri(0, 0, -depth, ix, iy, 0, ox, oy, 0);
    pushTri(0, 0, -depth, nx, ny, 0, ix, iy, 0);
  }

  const geometry = new THREE.BufferGeometry();
  geometry.setAttribute('position', new THREE.Float32BufferAttribute(verts, 3));
  geometry.setAttribute('uv', new THREE.Float32BufferAttribute(uvs, 2));
  geometry.computeVertexNormals();
  return geometry;
}

interface AnimatedBough {
  mesh: THREE.Group;
  delay: number;
  duration: number;
  targetScale: number;
  baseRotX: number;
  swayPhase: number;
}

interface AnimatedOrnament {
  group: THREE.Group;
  delay: number;
  duration: number;
  targetScale: number;
}

interface AnimatedBulb {
  core: THREE.Mesh;
  halo: THREE.Sprite;
  basePos: THREE.Vector3;
  heartPos: THREE.Vector3;
  delay: number;
  duration: number;
  speed: number;
  phase: number;
  baseHaloScale: number;
  baseOpacity: number;
  colorKind: 'warm' | 'amber' | 'softWhite';
}

interface HeartOrnamentItem {
  id: number;
  group: THREE.Group;
  heartMesh: THREE.Mesh;
  halo: THREE.Sprite;
  hitMesh: THREE.Mesh;
  delay: number;
  duration: number;
  baseScale: number;
  phase: number;
  found: boolean;
}

export interface TreeSceneOptions {
  container: HTMLElement;
  autoStart?: boolean;
  onWebGLContextLost?: () => void;
  onWebGLContextRestored?: () => void;
  onStateChange?: (state: { paused: boolean; progress: number; elapsed: number }) => void;
  onHeartTap?: (heartId: number) => void;
  onVisibilityChange?: (hidden: boolean) => void;
}

export class ChristmasTreeScene {
  private readonly container: HTMLElement;
  private readonly isSoftwareGl: boolean;
  private readonly renderer: THREE.WebGLRenderer;
  private readonly scene: THREE.Scene;
  private readonly camera: THREE.PerspectiveCamera;
  private readonly controls: OrbitControls;
  private readonly textures: TreeTextureSet;

  private composer: EffectComposer | null = null;
  private bloomPass: UnrealBloomPass | null = null;

  private readonly treeRoot: THREE.Group;
  private trunkGroup!: THREE.Group;
  private rootGroup!: THREE.Group;
  private readonly starGroup: THREE.Group;
  private readonly starHaloSprite: THREE.Sprite;
  private readonly starRaysSprite: THREE.Sprite;
  private readonly ribbonMaterial: THREE.ShaderMaterial;
  private readonly ribbonCurve: THREE.CatmullRomCurve3;
  private readonly ribbonHeadSprite: THREE.Sprite;
  private readonly floorLightMesh: THREE.Mesh;
  private readonly trunkLight: THREE.PointLight;
  private readonly innerGlowLight: THREE.PointLight;
  private readonly topStarLight: THREE.PointLight;

  private readonly boughs: AnimatedBough[] = [];
  private readonly ornaments: AnimatedOrnament[] = [];
  private readonly bulbs: AnimatedBulb[] = [];
  private readonly heartOrnaments: HeartOrnamentItem[] = [];
  private readonly heartHitMeshes: THREE.Mesh[] = [];
  private heartUnfoundMat!: THREE.MeshPhysicalMaterial;
  private heartFoundMat!: THREE.MeshPhysicalMaterial;

  private snowSystem!: THREE.Points;
  private snowMaterial!: THREE.ShaderMaterial;
  private floatingHeartsSystem!: THREE.Points;
  private floatingHeartsMaterial!: THREE.ShaderMaterial;
  private hugBurstSystem!: THREE.Points;
  private hugBurstPositions!: Float32Array;
  private hugBurstVelocities!: Float32Array;
  private hugBurstMaterial!: THREE.ShaderMaterial;
  private hugBurstAge = -1;
  private readonly HUG_BURST_DURATION = 2.6;

  private sparkleSystem!: THREE.Points;
  private sparkleMaterial!: THREE.ShaderMaterial;
  private skyMaterial!: THREE.ShaderMaterial;

  private readonly disposables: Array<{ dispose: () => void }> = [];

  private readonly raycaster = new THREE.Raycaster();
  private readonly pointerNdc = new THREE.Vector2();
  private pointerDownId: number | null = null;
  private pointerDownX = 0;
  private pointerDownY = 0;
  private lastPointerX = 0;
  private dragPointerAccum = 0;
  private lastAzimuth = 0;
  private dragAzimuthAccum = 0;
  private pointerDownTime = 0;
  private interactionsEnabled = true;

  private frameId = 0;
  private disposed = false;
  private started = false;
  private paused = false;
  private tabHidden = false;
  private autoRotate = true;
  private autoRotateDir: 1 | -1 = -1;
  private autoRotateSpeed = 0;
  private readonly BASE_ROTATE_SPEED = 0.24;
  private userDragging = false;
  private finaleActive = false;
  private finaleBlend = 0;
  private lastPerfTime = 0;
  private animTime = 0;
  private visualTime = 0;
  private treeAngle = 0;

  // Timeline constants matching the ~7.8s spiral build-up
  private readonly GROWTH_END = 6.55;
  private readonly STAR_DELAY = 5.95;
  private readonly STAR_DURATION = 1.25;
  private readonly TOTAL_INTRO = 7.6;

  private readonly _vec3 = new THREE.Vector3();
  private readonly _pinkColor = new THREE.Color('#ff6e99');
  private readonly _warmBulbColor = new THREE.Color('#ffd97a');
  private readonly _amberBulbColor = new THREE.Color('#ffae34');
  private readonly _whiteBulbColor = new THREE.Color('#fff5cf');
  private readonly onStateChange?: TreeSceneOptions['onStateChange'];
  private readonly onHeartTap?: TreeSceneOptions['onHeartTap'];
  private readonly onVisibilityChange?: TreeSceneOptions['onVisibilityChange'];
  private lastReportedProgress = -1;
  private lastReportedElapsedStep = -1;

  constructor(options: TreeSceneOptions) {
    this.container = options.container;
    this.onStateChange = options.onStateChange;
    this.onHeartTap = options.onHeartTap;
    this.onVisibilityChange = options.onVisibilityChange;
    this.started = options.autoStart ?? false;
    this.isSoftwareGl = detectSoftwareGl();

    const width = Math.max(1, this.container.clientWidth);
    const height = Math.max(1, this.container.clientHeight);

    this.renderer = new THREE.WebGLRenderer({
      antialias: !this.isSoftwareGl,
      powerPreference: 'high-performance',
    });
    this.renderer.outputColorSpace = THREE.SRGBColorSpace;
    this.renderer.toneMapping = THREE.ACESFilmicToneMapping;
    this.renderer.toneMappingExposure = 1.08;
    this.renderer.setPixelRatio(getEffectivePixelRatio(this.isSoftwareGl));
    this.renderer.setSize(width, height);
    this.renderer.shadowMap.enabled = !this.isSoftwareGl;
    this.renderer.shadowMap.type = THREE.PCFSoftShadowMap;
    this.container.appendChild(this.renderer.domElement);

    this.scene = new THREE.Scene();
    this.scene.background = new THREE.Color('#021417');
    this.scene.fog = new THREE.FogExp2('#032224', 0.036);

    // Studio environment map so metallic red & gold baubles sparkle richly
    const pmremGenerator = new THREE.PMREMGenerator(this.renderer);
    const envTarget = pmremGenerator.fromScene(new RoomEnvironment(), 0.04);
    this.scene.environment = envTarget.texture;
    this.disposables.push(envTarget);
    pmremGenerator.dispose();

    const maxAnisotropy = this.renderer.capabilities.getMaxAnisotropy();
    this.textures = createTreeTextures(maxAnisotropy);

    // Adaptive portrait distance keeps the full tree nicely framed on 360px phones
    const startZ = getPreferredCameraZ(width, height);
    this.camera = new THREE.PerspectiveCamera(40, width / height, 0.1, 100);
    this.camera.position.set(0, 3.35, startZ);

    this.controls = new OrbitControls(this.camera, this.renderer.domElement);
    this.controls.target.set(0, 2.9, 0);
    this.controls.enableDamping = !this.isSoftwareGl;
    this.controls.dampingFactor = 0.06;
    this.controls.enablePan = false;
    this.controls.minDistance = 4.6;
    this.controls.maxDistance = 18.5;
    this.controls.minPolarAngle = Math.PI * 0.18;
    this.controls.maxPolarAngle = Math.PI * 0.525;
    this.controls.update();

    this.controls.addEventListener('start', () => {
      this.userDragging = true;
      this.lastAzimuth = this.controls.getAzimuthalAngle();
      this.dragAzimuthAccum = 0;
    });
    this.controls.addEventListener('end', () => {
      const currentAzimuth = this.controls.getAzimuthalAngle();
      let dAz = currentAzimuth - this.lastAzimuth;
      if (dAz > Math.PI) dAz -= Math.PI * 2;
      if (dAz < -Math.PI) dAz += Math.PI * 2;
      if (Math.abs(dAz) > 0.0005) {
        this.dragAzimuthAccum = this.dragAzimuthAccum * 0.72 + dAz;
      }
      if (Math.abs(this.dragAzimuthAccum) > 0.01) {
        // Positive azimuth delta means camera moved right (user dragged left -> rotate left)
        this.autoRotateDir = this.dragAzimuthAccum > 0 ? -1 : 1;
      }
      this.lastAzimuth = currentAzimuth;
      this.userDragging = false;
    });

    // Build atmospheric emerald-teal sky backdrop sphere
    this.buildSkyBackdrop();

    // Lighting rig: cool twilight teal ambience + warm golden holiday highlights
    const hemiLight = new THREE.HemisphereLight('#6ab3b5', '#152d30', 0.85);
    this.scene.add(hemiLight);

    const keyLight = new THREE.DirectionalLight('#ffe4b8', 1.55);
    keyLight.position.set(5.5, 9.5, 7.2);
    if (!this.isSoftwareGl) {
      keyLight.castShadow = true;
      keyLight.shadow.mapSize.set(1024, 1024);
      keyLight.shadow.camera.near = 2;
      keyLight.shadow.camera.far = 25;
      keyLight.shadow.camera.left = -4.5;
      keyLight.shadow.camera.right = 4.5;
      keyLight.shadow.camera.top = 7.5;
      keyLight.shadow.camera.bottom = -1.5;
      keyLight.shadow.bias = -0.0005;
      keyLight.shadow.normalBias = 0.02;
    }
    this.scene.add(keyLight);

    // Subtle cool emerald-cyan rim light separating needles from the dark sky
    const rimLight = new THREE.DirectionalLight('#5fd2cc', 0.92);
    rimLight.position.set(-6.5, 5.2, -5.5);
    this.scene.add(rimLight);

    // Dynamic warm point lights tracking the growing garland and illuminating the snow base
    this.trunkLight = new THREE.PointLight('#ffaa38', 1.2, 8.5, 1.8);
    this.trunkLight.position.set(0, 1.1, 2.2);
    this.scene.add(this.trunkLight);

    this.innerGlowLight = new THREE.PointLight('#ffbc4c', 1.6, 9.5, 1.6);
    this.innerGlowLight.position.set(0, 2.8, 0.9);
    this.scene.add(this.innerGlowLight);

    this.topStarLight = new THREE.PointLight('#ffd45a', 0, 10.0, 1.5);
    this.topStarLight.position.set(0, 6.25, 0.4);
    this.scene.add(this.topStarLight);

    // Build curved snowy ground dome + soft warm pool reflection
    this.floorLightMesh = this.buildSnowGround();

    // Tree root group (rotates smoothly around Y-axis)
    this.treeRoot = new THREE.Group();
    this.scene.add(this.treeRoot);

    this.buildTrunk();
    this.buildPineBoughs();

    // Build spiraling golden garland ribbon & fairy lights
    const { curve, material, headSprite } = this.buildGarlandRibbon();
    this.ribbonCurve = curve;
    this.ribbonMaterial = material;
    this.ribbonHeadSprite = headSprite;

    this.buildFairyLights();
    this.buildBaubleOrnaments();
    this.buildHeartOrnaments();

    // Build glowing 3D star topper
    const { starGroup, haloSprite, raysSprite } = this.buildStarTopper();
    this.starGroup = starGroup;
    this.starHaloSprite = haloSprite;
    this.starRaysSprite = raysSprite;

    // Build drifting snowflakes, finale floating hearts, hug burst & sparkle dust
    this.buildSnowfall();
    this.buildFloatingHearts();
    this.buildHugBurst();
    this.buildSparkleDust();

    // Setup optional Bloom post-processing on real GPUs
    if (!this.isSoftwareGl) {
      this.composer = new EffectComposer(this.renderer);
      this.composer.setPixelRatio(getEffectivePixelRatio(this.isSoftwareGl));
      this.composer.setSize(width, height);

      const renderPass = new RenderPass(this.scene, this.camera);
      this.composer.addPass(renderPass);

      this.bloomPass = new UnrealBloomPass(
        new THREE.Vector2(width, height),
        0.44, // subtle silky glow on lights & star without blowing out greens
        0.58,
        0.74
      );
      this.composer.addPass(this.bloomPass);

      const outputPass = new OutputPass();
      this.composer.addPass(outputPass);
    }

    // Bind WebGL context loss/restore handlers
    this.renderer.domElement.addEventListener('webglcontextlost', (e) => {
      e.preventDefault();
      options.onWebGLContextLost?.();
    });
    this.renderer.domElement.addEventListener('webglcontextrestored', () => {
      options.onWebGLContextRestored?.();
    });

    // Pointer listeners for drag-safe heart ornament tapping
    this.renderer.domElement.addEventListener('pointerdown', this.handlePointerDown);
    this.renderer.domElement.addEventListener('pointerup', this.handlePointerUp);
    this.renderer.domElement.addEventListener('pointercancel', this.handlePointerCancel);
    this.renderer.domElement.addEventListener('pointermove', this.handlePointerMove);

    document.addEventListener('visibilitychange', this.handleVisibilityChange);
    window.addEventListener('resize', this.handleResize);

    // Pre-compile shaders on hardware GPU
    if (!this.isSoftwareGl) {
      this.renderer.compile(this.scene, this.camera);
    }

    // Apply initial frame immediately so first render shows the bare trunk + first spark
    this.updateSceneAtTime(0);
    this.lastPerfTime = performance.now();
    this.tick();
  }

  private buildSkyBackdrop(): void {
    const geo = new THREE.SphereGeometry(48, 32, 24);
    this.skyMaterial = new THREE.ShaderMaterial({
      side: THREE.BackSide,
      depthWrite: false,
      uniforms: {
        uTime: { value: 0 },
      },
      vertexShader: `
        varying vec3 vWorldPos;
        void main() {
          vec4 wp = modelMatrix * vec4(position, 1.0);
          vWorldPos = wp.xyz;
          gl_Position = projectionMatrix * viewMatrix * wp;
        }
      `,
      fragmentShader: `
        varying vec3 vWorldPos;
        void main() {
          vec3 dir = normalize(vWorldPos);
          // Deep emerald-teal night sky matching the reference atmosphere
          vec3 topCol = vec3(0.004, 0.048, 0.056);
          vec3 horizonCol = vec3(0.024, 0.192, 0.184);
          vec3 bottomCol = vec3(0.006, 0.058, 0.064);

          float h = dir.y;
          vec3 col = h >= 0.0
            ? mix(horizonCol, topCol, pow(clamp(h * 1.45, 0.0, 1.0), 0.72))
            : mix(horizonCol, bottomCol, pow(clamp(-h * 2.2, 0.0, 1.0), 0.8));

          // Soft luminous teal-emerald radial aura centered behind the tree silhouette
          vec3 haloTarget = normalize(vec3(0.0, 0.05, -1.0));
          float halo = pow(max(0.0, dot(dir, haloTarget)), 3.2);
          col += vec3(0.015, 0.13, 0.115) * halo;

          gl_FragColor = vec4(col, 1.0);
        }
      `,
    });
    const skyMesh = new THREE.Mesh(geo, this.skyMaterial);
    this.scene.add(skyMesh);
    this.disposables.push(geo, this.skyMaterial);
  }

  private buildSnowGround(): THREE.Mesh {
    const geo = new THREE.PlaneGeometry(34, 34, 72, 72);
    geo.rotateX(-Math.PI * 0.5);
    const pos = geo.attributes.position as THREE.BufferAttribute;
    for (let i = 0; i < pos.count; i++) {
      const x = pos.getX(i);
      const z = pos.getZ(i);
      pos.setY(i, groundHeightAt(x, z));
    }
    geo.computeVertexNormals();

    const mat = new THREE.MeshStandardMaterial({
      map: this.textures.snowColor,
      bumpMap: this.textures.snowBump,
      bumpScale: 0.04,
      color: '#dcebf0',
      roughness: 0.82,
      metalness: 0.05,
    });
    const snowDome = new THREE.Mesh(geo, mat);
    snowDome.receiveShadow = !this.isSoftwareGl;
    this.scene.add(snowDome);
    this.disposables.push(geo, mat);

    // Subtle soft contact shadow under trunk
    const shadowGeo = new THREE.CircleGeometry(2.45, 48);
    shadowGeo.rotateX(-Math.PI * 0.5);
    const shadowMat = new THREE.MeshBasicMaterial({
      color: '#061a1e',
      transparent: true,
      opacity: 0.34,
      depthWrite: false,
      polygonOffset: true,
      polygonOffsetFactor: -1,
      polygonOffsetUnits: -1,
    });
    const shadowDisk = new THREE.Mesh(shadowGeo, shadowMat);
    shadowDisk.position.y = 0.015;
    this.scene.add(shadowDisk);
    this.disposables.push(shadowGeo, shadowMat);

    // Warm golden pool of light reflected onto the snow directly below the tree
    const poolGeo = new THREE.PlaneGeometry(7.2, 7.2);
    poolGeo.rotateX(-Math.PI * 0.5);
    const poolPos = poolGeo.attributes.position as THREE.BufferAttribute;
    for (let i = 0; i < poolPos.count; i++) {
      const px = poolPos.getX(i);
      const pz = poolPos.getZ(i);
      poolPos.setY(i, groundHeightAt(px, pz) + 0.026);
    }
    const poolMat = new THREE.MeshBasicMaterial({
      map: this.textures.floorLightPool,
      transparent: true,
      opacity: 0.0,
      blending: THREE.AdditiveBlending,
      depthWrite: false,
    });
    const poolMesh = new THREE.Mesh(poolGeo, poolMat);
    this.scene.add(poolMesh);
    this.disposables.push(poolGeo, poolMat);

    return poolMesh;
  }

  private buildTrunk(): void {
    const barkMat = new THREE.MeshStandardMaterial({
      map: this.textures.barkColor,
      bumpMap: this.textures.barkBump,
      bumpScale: 0.095,
      color: '#c2a690',
      roughness: 0.94,
      metalness: 0.01,
    });

    // Organic sculpted pine trunk with subtle natural sway, bark fluting & root flare
    const height = 5.88;
    const baseDepth = -0.14;
    const totalHeight = height - baseDepth;
    const radialSegs = 28;
    const heightSegs = 30;
    const geo = new THREE.CylinderGeometry(1, 1, totalHeight, radialSegs, heightSegs, false);
    // Shift pivot so y = 0 sits cleanly at the snow line
    geo.translate(0, baseDepth + totalHeight * 0.5, 0);

    const pos = geo.attributes.position as THREE.BufferAttribute;
    for (let i = 0; i < pos.count; i++) {
      const vx = pos.getX(i);
      const vy = pos.getY(i);
      const vz = pos.getZ(i);
      const t = Math.max(0, Math.min(1, (vy - baseDepth) / totalHeight));
      const angle = Math.atan2(vz, vx);
      const dist = Math.hypot(vx, vz);

      // Realistic tapered fir trunk profile with pronounced flared root collar
      let rBase: number;
      if (t < 0.14) {
        const ft = 1 - t / 0.14;
        rBase = 0.21 + 0.125 * ft * ft;
      } else {
        const ut = (t - 0.14) / 0.86;
        rBase = 0.21 * Math.pow(1 - ut, 1.18) + 0.012;
      }

      // 5 organic root-buttress flutes near the snow base + subtle vertical bark ridges
      const flareEnv = Math.pow(Math.max(0, 1 - t / 0.22), 2.1);
      const buttress = flareEnv * (0.055 * Math.cos(angle * 5 + 0.4) + 0.025 * Math.sin(angle * 3 - 0.8));
      const ridge =
        (1 - t * 0.72) *
        (0.012 * Math.sin(angle * 9 + t * 5.2) + 0.008 * Math.cos(angle * 13 - t * 7.8));
      // Subtle knotty horizontal swellings where tiers branch out
      const knotRing = 0.009 * Math.sin(t * Math.PI * 14.0) * (1 - t * 0.55);

      const finalR = Math.max(0.006, dist * (rBase + buttress + ridge + knotRing));

      // Gentle organic S-bend so trunk never looks ruler-straight
      const bendX = Math.sin(t * Math.PI * 1.35) * 0.042 * t;
      const bendZ = Math.cos(t * Math.PI * 1.15) * 0.026 * t * (1 - t * 0.35);

      const nx = dist > 1e-4 ? (vx / dist) * finalR + bendX : bendX;
      const nz = dist > 1e-4 ? (vz / dist) * finalR + bendZ : bendZ;
      pos.setXYZ(i, nx, vy, nz);
    }

    pos.needsUpdate = true;
    geo.computeVertexNormals();
    geo.computeBoundingSphere();

    this.trunkGroup = new THREE.Group();
    const trunk = new THREE.Mesh(geo, barkMat);
    trunk.castShadow = !this.isSoftwareGl;
    trunk.receiveShadow = !this.isSoftwareGl;
    this.trunkGroup.add(trunk);
    this.treeRoot.add(this.trunkGroup);
    this.disposables.push(geo, barkMat);

    // 5 sculpted woody root buttresses gripping into the snow mound around the trunk base
    this.rootGroup = new THREE.Group();
    const rootCount = 5;
    for (let i = 0; i < rootCount; i++) {
      const a = (i / rootCount) * Math.PI * 2 + 0.35 + (i % 2 === 0 ? 0.14 : -0.1);
      const len = 0.48 + (i % 3) * 0.1;
      const curve = new THREE.CatmullRomCurve3([
        new THREE.Vector3(Math.cos(a) * 0.12, 0.24, Math.sin(a) * 0.12),
        new THREE.Vector3(Math.cos(a + 0.08) * (len * 0.48), 0.11, Math.sin(a + 0.08) * (len * 0.48)),
        new THREE.Vector3(Math.cos(a - 0.04) * (len * 0.82), 0.025, Math.sin(a - 0.04) * (len * 0.82)),
        new THREE.Vector3(Math.cos(a) * len, -0.09, Math.sin(a) * len),
      ]);
      const rootGeo = new THREE.TubeGeometry(curve, 12, 0.082, 8, false);
      const rPos = rootGeo.attributes.position as THREE.BufferAttribute;
      for (let j = 0; j < rPos.count; j++) {
        const rx = rPos.getX(j);
        const ry = rPos.getY(j);
        const rz = rPos.getZ(j);
        const radial = Math.hypot(rx, rz);
        const taper = Math.max(0.45, 1.0 - (radial / len) * 0.48);
        const center = curve.getPoint(Math.max(0, Math.min(1, (radial - 0.1) / (len - 0.1))));
        rPos.setXYZ(
          j,
          center.x + (rx - center.x) * taper,
          center.y + (ry - center.y) * taper,
          center.z + (rz - center.z) * taper
        );
      }
      rPos.needsUpdate = true;
      rootGeo.computeVertexNormals();
      rootGeo.computeBoundingSphere();

      const rootMesh = new THREE.Mesh(rootGeo, barkMat);
      rootMesh.castShadow = !this.isSoftwareGl;
      rootMesh.receiveShadow = !this.isSoftwareGl;
      this.rootGroup.add(rootMesh);
      this.disposables.push(rootGeo);
    }
    this.treeRoot.add(this.rootGroup);
  }

  private buildPineBoughs(): void {
    const rand = mulberry32(20261225);

    // Two bough geometries: wider arching outer frond & plumper shorter inner filler frond
    const outerGeo = createCurvedBoughGeometry(1.18, 1.62, 0.34, 0.2);
    const innerGeo = createCurvedBoughGeometry(1.06, 1.32, 0.18, 0.16);
    const tipGeo = createCurvedBoughGeometry(0.76, 1.04, 0.08, 0.12);

    const outerMat = new THREE.MeshStandardMaterial({
      map: this.textures.pineBoughOuter,
      alphaTest: 0.24,
      side: THREE.DoubleSide,
      roughness: 0.84,
      metalness: 0.02,
      color: '#cbe0d1',
    });

    const innerMat = new THREE.MeshStandardMaterial({
      map: this.textures.pineBoughInner,
      alphaTest: 0.22,
      side: THREE.DoubleSide,
      roughness: 0.92,
      metalness: 0.01,
      color: '#739980',
    });

    const warmTipMat = new THREE.MeshStandardMaterial({
      map: this.textures.pineBoughOuter,
      alphaTest: 0.24,
      side: THREE.DoubleSide,
      roughness: 0.78,
      metalness: 0.03,
      color: '#d4e6d2',
      emissive: '#222b0c',
      emissiveIntensity: 0.22,
    });

    this.disposables.push(outerGeo, innerGeo, tipGeo, outerMat, innerMat, warmTipMat);

    // Spiraling lush evergreen boughs from bottom y=0.72 up to crown y=5.72
    const totalBoughs = 430;
    const goldenAngle = Math.PI * (3 - Math.sqrt(5));
    const yStart = 0.76;
    const yEnd = 5.66;

    for (let i = 0; i < totalBoughs; i++) {
      // Weight slightly more density in lower-mid section so there are zero bare spots
      const rawT = i / (totalBoughs - 1);
      const t = Math.pow(rawT, 0.86);
      const y = yStart + t * (yEnd - yStart) + (rand() - 0.5) * 0.08;
      const radius = treeRadiusAt(t);

      // First bough matches frame 00:00 (single green sprig jutting left)
      const angle = i === 0 ? -Math.PI * 0.58 : i * goldenAngle + (rand() - 0.5) * 0.25;

      const boughGroup = new THREE.Group();
      boughGroup.position.set(0, y, 0);

      const isTopCrown = t > 0.86;
      const isInner = !isTopCrown && i % 3 === 1;

      const mainGeo = isTopCrown ? tipGeo : isInner ? innerGeo : outerGeo;
      const mainMat = isInner ? innerMat : i % 5 === 0 ? warmTipMat : outerMat;

      const primary = new THREE.Mesh(mainGeo, mainMat);
      boughGroup.add(primary);

      // Crossed vertical/angled secondary tuft for full volumetric 3D needle fluff from all angles
      if (i % 2 === 0 || isTopCrown) {
        const cross = new THREE.Mesh(isInner ? innerGeo : tipGeo, isInner ? innerMat : outerMat);
        cross.rotation.z = (rand() > 0.5 ? 1 : -1) * (0.58 + rand() * 0.35);
        cross.rotation.x = -0.18 + rand() * 0.14;
        cross.scale.setScalar(0.84 + rand() * 0.18);
        boughGroup.add(cross);
      }

      // Compute branch scale so outer tip hugs the exact lush pyramid envelope
      const desiredLen = radius * (isInner ? 0.82 : 1.0 + (rand() - 0.4) * 0.18);
      const baseLen = isTopCrown ? 1.04 : isInner ? 1.32 : 1.62;
      const s = Math.max(0.28, (desiredLen / baseLen) * (1.02 + rand() * 0.14));

      // Slightly steeper upward pitch near top crown, soft graceful outward droop at bottom
      const pitch = isTopCrown
        ? -0.92 + (1 - t) * 0.9
        : -0.05 + (1 - t) * 0.18 + (rand() - 0.5) * 0.14;

      boughGroup.rotation.order = 'YXZ';
      boughGroup.rotation.y = angle;
      boughGroup.rotation.x = pitch;
      boughGroup.rotation.z = (rand() - 0.5) * 0.18;

      // Spiraling growth delay matching the reference video (0.0s -> 6.1s)
      const delay = i === 0 ? 0.0 : 0.12 + t * 5.65 + rand() * 0.22;
      const duration = 0.65 + (1 - t) * 0.35;

      boughGroup.scale.setScalar(0.0001);
      boughGroup.visible = false;
      this.treeRoot.add(boughGroup);

      this.boughs.push({
        mesh: boughGroup,
        delay,
        duration,
        targetScale: s,
        baseRotX: pitch,
        swayPhase: rand() * Math.PI * 2,
      });
    }

    // Upright finial needle cluster right below the star
    for (let k = 0; k < 10; k++) {
      const a = (k / 10) * Math.PI * 2;
      const g = new THREE.Group();
      g.position.set(0, 5.56, 0);
      const m = new THREE.Mesh(tipGeo, outerMat);
      g.add(m);
      g.rotation.order = 'YXZ';
      g.rotation.y = a;
      g.rotation.x = -1.25 + rand() * 0.18;
      g.visible = false;
      this.treeRoot.add(g);
      this.boughs.push({
        mesh: g,
        delay: 5.75 + rand() * 0.25,
        duration: 0.65,
        targetScale: 0.42 + rand() * 0.1,
        baseRotX: g.rotation.x,
        swayPhase: a,
      });
    }
  }

  private buildGarlandRibbon(): {
    curve: THREE.CatmullRomCurve3;
    material: THREE.ShaderMaterial;
    headSprite: THREE.Sprite;
  } {
    const pts: THREE.Vector3[] = [];
    const totalPts = 320;
    const turns = 5.75;
    const yBottom = 0.72;
    const yTop = 5.68;

    for (let i = 0; i <= totalPts; i++) {
      const t = i / totalPts;
      // Slightly scalloped garland drape between imaginary branch anchor points
      const angle = -Math.PI * 0.72 + t * Math.PI * 2 * turns;
      const scallop = Math.abs(Math.sin(t * turns * Math.PI * 6));
      const sagY = (1 - scallop) * 0.065 * (1 - t * 0.65);
      const r = treeRadiusAt(t) * 0.99 + 0.08 + Math.sin(t * 28.0) * 0.03;
      const y = yBottom + t * (yTop - yBottom) - sagY;

      pts.push(new THREE.Vector3(Math.sin(angle) * r, y, Math.cos(angle) * r));
    }

    const curve = new THREE.CatmullRomCurve3(pts);
    const tubeGeo = new THREE.TubeGeometry(curve, 360, 0.022, 6, false);

    const material = new THREE.ShaderMaterial({
      transparent: true,
      depthWrite: false,
      blending: THREE.AdditiveBlending,
      uniforms: {
        uReveal: { value: 0 },
        uTime: { value: 0 },
        uOpacityScale: { value: 1 },
      },
      vertexShader: `
        varying vec2 vUv;
        void main() {
          vUv = uv;
          gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0);
        }
      `,
      fragmentShader: `
        uniform float uReveal;
        uniform float uTime;
        uniform float uOpacityScale;
        varying vec2 vUv;

        void main() {
          float p = vUv.x;
          if (p > uReveal) discard;

          // Bright leading golden spark sweep at the growing tip
          float distFromHead = max(0.0, uReveal - p);
          float headBoost = exp(-distFromHead * 34.0) * (1.0 - smoothstep(0.96, 1.0, uReveal));

          // Soft shimmering golden wire glow after settled
          float shimmer = 0.72 + 0.28 * sin(p * 140.0 - uTime * 3.8);
          vec3 baseGold = vec3(1.0, 0.68, 0.20) * (0.42 + 0.35 * shimmer);
          vec3 hotTip = vec3(1.0, 0.96, 0.78) * 1.95;

          vec3 col = mix(baseGold, hotTip, headBoost);
          float alpha = smoothstep(0.0, 0.018, uReveal - p + 0.006);
          alpha *= (0.62 + 0.38 * headBoost) * uOpacityScale;
          gl_FragColor = vec4(col, alpha);
        }
      `,
    });

    const ribbonMesh = new THREE.Mesh(tubeGeo, material);
    this.treeRoot.add(ribbonMesh);
    this.disposables.push(tubeGeo, material);

    // Bright glowing leading comet sprite riding the front of the ribbon during build-up
    const headMat = new THREE.SpriteMaterial({
      map: this.textures.warmGlow,
      color: '#fff2b8',
      transparent: true,
      opacity: 0.95,
      blending: THREE.AdditiveBlending,
      depthWrite: false,
    });
    const headSprite = new THREE.Sprite(headMat);
    headSprite.scale.set(0.85, 0.85, 1);
    this.treeRoot.add(headSprite);
    this.disposables.push(headMat);

    return { curve, material, headSprite };
  }

  private buildFairyLights(): void {
    const rand = mulberry32(771122);
    const bulbGeo = new THREE.SphereGeometry(0.032, 8, 8);
    const warmBulbMat = new THREE.MeshBasicMaterial({ color: '#fff7d4' });
    const amberBulbMat = new THREE.MeshBasicMaterial({ color: '#ffd56a' });
    const softWhiteMat = new THREE.MeshBasicMaterial({ color: '#fffdf2' });
    this.disposables.push(bulbGeo, warmBulbMat, amberBulbMat, softWhiteMat);

    const addBulb = (
      pos: THREE.Vector3,
      delay: number,
      haloSize: number,
      opacity: number,
      kind: 'warm' | 'amber' | 'softWhite'
    ) => {
      const mat = kind === 'warm' ? warmBulbMat : kind === 'amber' ? amberBulbMat : softWhiteMat;
      const core = new THREE.Mesh(bulbGeo, mat);
      core.position.copy(pos);
      core.visible = false;
      this.treeRoot.add(core);

      const spriteMat = new THREE.SpriteMaterial({
        map: this.textures.warmGlow,
        color: kind === 'amber' ? '#ffae34' : kind === 'warm' ? '#ffd97a' : '#fff5cf',
        transparent: true,
        opacity: 0,
        blending: THREE.AdditiveBlending,
        depthWrite: false,
      });
      const halo = new THREE.Sprite(spriteMat);
      halo.position.copy(pos);
      halo.scale.setScalar(haloSize);
      halo.visible = false;
      this.treeRoot.add(halo);
      this.disposables.push(spriteMat);

      this.bulbs.push({
        core,
        halo,
        basePos: pos.clone(),
        heartPos: new THREE.Vector3(),
        delay,
        duration: 0.38,
        speed: 1.8 + rand() * 3.4,
        phase: rand() * Math.PI * 2,
        baseHaloScale: haloSize,
        baseOpacity: opacity,
        colorKind: kind,
      });
    };

    // Main fairy lights tightly tracing the golden spiral ribbon
    const spiralCount = 195;
    for (let i = 0; i < spiralCount; i++) {
      const t = i / (spiralCount - 1);
      const p = this.ribbonCurve.getPointAt(t);
      // Slight organic jitter around the wire
      p.x += (rand() - 0.5) * 0.09;
      p.y += (rand() - 0.5) * 0.07;
      p.z += (rand() - 0.5) * 0.09;

      const kindRoll = rand();
      const kind = kindRoll < 0.52 ? 'warm' : kindRoll < 0.82 ? 'amber' : 'softWhite';
      const delay = t * this.GROWTH_END * 0.96 + 0.05;
      addBulb(p, delay, 0.32 + rand() * 0.16, 0.82 + rand() * 0.18, kind);
    }

    // Secondary tucked warm glow bulbs nestled slightly deeper in the foliage for cozy inner depth
    const innerCount = 72;
    const goldenAngle = Math.PI * (3 - Math.sqrt(5));
    for (let i = 0; i < innerCount; i++) {
      const t = Math.pow(i / innerCount, 0.9);
      const y = 0.9 + t * 4.7;
      const r = treeRadiusAt(t) * (0.68 + rand() * 0.24);
      const a = i * goldenAngle * 1.3 + rand() * 0.5;
      const p = new THREE.Vector3(Math.cos(a) * r, y, Math.sin(a) * r);
      const delay = 0.35 + t * 5.75 + rand() * 0.25;
      addBulb(p, delay, 0.42 + rand() * 0.18, 0.62 + rand() * 0.22, 'amber');
    }

    // Precompute smooth parametric heart target positions for every fairy light bulb
    const totalBulbs = this.bulbs.length;
    for (let i = 0; i < totalBulbs; i++) {
      const isOuter = i < spiralCount;
      const frac = isOuter ? i / spiralCount : (i - spiralCount) / innerCount;
      const u = frac * Math.PI * 2;
      const scale = isOuter ? 0.145 : 0.098;
      sampleHeartPoint(u, this.bulbs[i].heartPos, scale);
      if (!isOuter) {
        this.bulbs[i].heartPos.z += 0.18;
      }
    }
  }

  private buildBaubleOrnaments(): void {
    const rand = mulberry32(551234);

    // High-gloss metallic crimson red & champagne gold baubles matching the video
    const sphereGeo = new THREE.SphereGeometry(1, 22, 18);
    const capGeo = new THREE.CylinderGeometry(0.24, 0.29, 0.22, 12);
    const loopGeo = new THREE.TorusGeometry(0.16, 0.036, 6, 12);

    const redMat = new THREE.MeshPhysicalMaterial({
      color: '#c9141d',
      emissive: '#380406',
      emissiveIntensity: 0.24,
      metalness: 0.72,
      roughness: 0.14,
      clearcoat: 1.0,
      clearcoatRoughness: 0.06,
      envMapIntensity: 1.45,
    });

    const goldMat = new THREE.MeshPhysicalMaterial({
      color: '#ebb942',
      emissive: '#3a2204',
      emissiveIntensity: 0.18,
      metalness: 0.92,
      roughness: 0.14,
      clearcoat: 0.85,
      clearcoatRoughness: 0.08,
      envMapIntensity: 1.55,
    });

    const capMat = new THREE.MeshStandardMaterial({
      color: '#f2ca63',
      metalness: 0.95,
      roughness: 0.22,
    });

    this.disposables.push(sphereGeo, capGeo, loopGeo, redMat, goldMat, capMat);

    // Height-weighted golden-angle distribution for natural balanced ornament coverage
    const totalOrnaments = 92;
    const goldenAngle = Math.PI * (3 - Math.sqrt(5));

    for (let i = 0; i < totalOrnaments; i++) {
      // Square-root distribution gives proportionally more ornaments on wide lower tiers
      const u = (i + 0.5) / totalOrnaments;
      const t = 1 - Math.sqrt(1 - u * 0.96);
      const y = 0.88 + t * 4.55;
      const r = treeRadiusAt(t) * (0.9 + (rand() - 0.5) * 0.14) + 0.05;
      const a = i * goldenAngle + (rand() - 0.5) * 0.32;

      const isRed = i % 2 === 0 ? rand() < 0.78 : rand() < 0.22;
      const baseRadius = (0.148 - t * 0.056) * (0.86 + rand() * 0.28);

      // Composite 3-part bauble ornament (sphere + crown cap + hanging loop)
      const group = new THREE.Group();
      group.position.set(Math.cos(a) * r, y, Math.sin(a) * r);

      const ball = new THREE.Mesh(sphereGeo, isRed ? redMat : goldMat);
      ball.castShadow = !this.isSoftwareGl;
      group.add(ball);

      const cap = new THREE.Mesh(capGeo, capMat);
      cap.position.y = 1.01;
      group.add(cap);

      const loop = new THREE.Mesh(loopGeo, capMat);
      loop.position.y = 1.18;
      loop.rotation.y = a;
      group.add(loop);

      // Slight subtle soft red/gold glint halo behind each bauble so it echoes the reference glow
      if (i % 2 === 0) {
        const gMat = new THREE.SpriteMaterial({
          map: isRed ? this.textures.redGlow : this.textures.warmGlow,
          color: isRed ? '#ff5544' : '#ffdf88',
          transparent: true,
          opacity: isRed ? 0.34 : 0.28,
          blending: THREE.AdditiveBlending,
          depthWrite: false,
        });
        const gSprite = new THREE.Sprite(gMat);
        gSprite.scale.setScalar(3.4);
        group.add(gSprite);
        this.disposables.push(gMat);
      }

      const delay = 0.28 + t * 5.75 + rand() * 0.32;
      group.scale.setScalar(0.0001);
      group.visible = false;
      this.treeRoot.add(group);

      this.ornaments.push({
        group,
        delay,
        duration: 0.58,
        targetScale: baseRadius,
      });
    }
  }

  private buildHeartOrnaments(): void {
    // Reuse a single beveled heart geometry, hit sphere, cap & materials across all 5 ornaments
    const heartGeo = createHeartGeometry();
    const hitGeo = new THREE.SphereGeometry(0.46, 10, 10);
    const loopGeo = new THREE.TorusGeometry(0.08, 0.018, 6, 12);

    this.heartUnfoundMat = new THREE.MeshPhysicalMaterial({
      color: '#ff4f82',
      emissive: '#ff1f60',
      emissiveIntensity: 1.45,
      metalness: 0.32,
      roughness: 0.18,
      clearcoat: 1.0,
      clearcoatRoughness: 0.08,
      envMapIntensity: 1.35,
    });

    this.heartFoundMat = new THREE.MeshPhysicalMaterial({
      color: '#ffd7c9',
      emissive: '#ff8da8',
      emissiveIntensity: 0.72,
      metalness: 0.58,
      roughness: 0.22,
      clearcoat: 0.85,
      clearcoatRoughness: 0.12,
      envMapIntensity: 1.35,
    });

    const loopMat = new THREE.MeshStandardMaterial({
      color: '#f5ce6b',
      metalness: 0.94,
      roughness: 0.2,
    });

    const hitMat = new THREE.MeshBasicMaterial({
      transparent: true,
      opacity: 0,
      depthWrite: false,
    });

    this.disposables.push(
      heartGeo,
      hitGeo,
      loopGeo,
      this.heartUnfoundMat,
      this.heartFoundMat,
      loopMat,
      hitMat
    );

    // 5 well-spaced glowing hearts encircling the tree (at least 2 clearly front-facing)
    const placements: Array<{ t: number; angle: number; scale: number }> = [
      { t: 0.24, angle: 0.22, scale: 0.44 },
      { t: 0.42, angle: -0.78, scale: 0.42 },
      { t: 0.58, angle: 1.42, scale: 0.41 },
      { t: 0.71, angle: 2.68, scale: 0.39 },
      { t: 0.82, angle: -2.05, scale: 0.37 },
    ];

    placements.forEach((cfg, idx) => {
      const y = 0.85 + cfg.t * 4.75;
      const r = treeRadiusAt(cfg.t) + 0.22;

      const group = new THREE.Group();
      group.position.set(Math.sin(cfg.angle) * r, y, Math.cos(cfg.angle) * r);
      group.rotation.y = cfg.angle;

      const heartMesh = new THREE.Mesh(heartGeo, this.heartUnfoundMat);
      group.add(heartMesh);

      const loop = new THREE.Mesh(loopGeo, loopMat);
      loop.position.y = 0.46;
      group.add(loop);

      const haloMat = new THREE.SpriteMaterial({
        map: this.textures.heart,
        color: '#ff8fb3',
        transparent: true,
        opacity: 0.85,
        blending: THREE.AdditiveBlending,
        depthWrite: false,
      });
      const halo = new THREE.Sprite(haloMat);
      halo.scale.setScalar(1.95);
      group.add(halo);
      this.disposables.push(haloMat);

      // Generous invisible tap target for effortless 360px thumb tapping
      const hitMesh = new THREE.Mesh(hitGeo, hitMat);
      hitMesh.scale.setScalar(1 / cfg.scale);
      hitMesh.userData.heartId = idx;
      group.add(hitMesh);

      const delay = 1.0 + cfg.t * 5.2;
      group.scale.setScalar(0.0001);
      group.visible = false;
      this.treeRoot.add(group);

      this.heartHitMeshes.push(hitMesh);
      this.heartOrnaments.push({
        id: idx,
        group,
        heartMesh,
        halo,
        hitMesh,
        delay,
        duration: 0.7,
        baseScale: cfg.scale,
        phase: idx * 1.25,
        found: false,
      });
    });
  }

  private buildStarTopper(): {
    starGroup: THREE.Group;
    haloSprite: THREE.Sprite;
    raysSprite: THREE.Sprite;
  } {
    const starGroup = new THREE.Group();
    starGroup.position.set(0, 6.08, 0);

    // Tapered golden mounting collar
    const collarGeo = new THREE.CylinderGeometry(0.055, 0.088, 0.36, 12);
    const goldMetal = new THREE.MeshStandardMaterial({
      color: '#ffd85c',
      emissive: '#ffaa1d',
      emissiveIntensity: 0.65,
      metalness: 0.92,
      roughness: 0.16,
    });
    const collar = new THREE.Mesh(collarGeo, goldMetal);
    collar.position.y = -0.28;
    starGroup.add(collar);

    // Crisp faceted 3D five-pointed star
    const starGeo = createFacetedStarGeometry(0.46, 0.195, 0.155);
    const starMat = new THREE.MeshStandardMaterial({
      color: '#ffe57a',
      emissive: '#ffb82a',
      emissiveIntensity: 1.55,
      metalness: 0.85,
      roughness: 0.14,
      envMapIntensity: 1.6,
    });
    const starMesh = new THREE.Mesh(starGeo, starMat);
    starGroup.add(starMesh);

    // Soft additive radial golden halo
    const haloMat = new THREE.SpriteMaterial({
      map: this.textures.starHalo,
      color: '#ffdf75',
      transparent: true,
      opacity: 0.85,
      blending: THREE.AdditiveBlending,
      depthWrite: false,
    });
    const haloSprite = new THREE.Sprite(haloMat);
    haloSprite.scale.set(2.45, 2.45, 1);
    starGroup.add(haloSprite);

    // Soft 8-point diffraction glint rays
    const raysMat = new THREE.SpriteMaterial({
      map: this.textures.starRays,
      color: '#fff1b5',
      transparent: true,
      opacity: 0.78,
      blending: THREE.AdditiveBlending,
      depthWrite: false,
    });
    const raysSprite = new THREE.Sprite(raysMat);
    raysSprite.scale.set(2.8, 2.8, 1);
    starGroup.add(raysSprite);

    starGroup.scale.setScalar(0.0001);
    starGroup.visible = false;
    this.treeRoot.add(starGroup);

    this.disposables.push(collarGeo, goldMetal, starGeo, starMat, haloMat, raysMat);
    return { starGroup, haloSprite, raysSprite };
  }

  private buildSnowfall(): void {
    const rand = mulberry32(990011);
    const count = 620;
    const positions = new Float32Array(count * 3);
    const seeds = new Float32Array(count * 3); // x: speed, y: size, z: phase

    for (let i = 0; i < count; i++) {
      positions[i * 3 + 0] = (rand() - 0.5) * 24;
      positions[i * 3 + 1] = rand() * 14 - 1.5;
      positions[i * 3 + 2] = (rand() - 0.5) * 20;

      seeds[i * 3 + 0] = 0.45 + rand() * 0.95; // fall speed
      seeds[i * 3 + 1] = rand() < 0.14 ? 22 + rand() * 18 : 7 + rand() * 12; // mixed crisp & bokeh flakes
      seeds[i * 3 + 2] = rand() * Math.PI * 2;
    }

    const geo = new THREE.BufferGeometry();
    geo.setAttribute('position', new THREE.BufferAttribute(positions, 3));
    geo.setAttribute('aSeed', new THREE.BufferAttribute(seeds, 3));

    this.snowMaterial = new THREE.ShaderMaterial({
      transparent: true,
      depthWrite: false,
      blending: THREE.AdditiveBlending,
      uniforms: {
        uTime: { value: 0 },
        uPixelRatio: { value: this.renderer.getPixelRatio() },
        uMap: { value: this.textures.snowflake },
        uOpacity: { value: 1 },
      },
      vertexShader: `
        attribute vec3 aSeed;
        uniform float uTime;
        uniform float uPixelRatio;
        varying float vAlpha;

        void main() {
          vec3 p = position;
          float speed = aSeed.x;
          float size = aSeed.y;
          float phase = aSeed.z;

          // Seamless vertical wrapping snowfall with gentle horizontal drift
          p.y = mod(p.y - uTime * speed + 1.5, 14.0) - 1.5;
          p.x += sin(uTime * 0.55 + phase) * 0.55;
          p.z += cos(uTime * 0.42 + phase * 1.3) * 0.45;

          vec4 mvPos = modelViewMatrix * vec4(p, 1.0);
          gl_Position = projectionMatrix * mvPos;
          gl_PointSize = size * uPixelRatio * (11.5 / max(1.0, -mvPos.z));

          // Soft fade near ground and high edge
          float fadeBottom = smoothstep(-1.2, 0.4, p.y);
          float fadeTop = 1.0 - smoothstep(10.0, 12.2, p.y);
          vAlpha = fadeBottom * fadeTop * (0.48 + 0.36 * sin(uTime * 1.8 + phase));
        }
      `,
      fragmentShader: `
        uniform sampler2D uMap;
        uniform float uOpacity;
        varying float vAlpha;
        void main() {
          vec4 tex = texture2D(uMap, gl_PointCoord);
          if (tex.a < 0.02) discard;
          gl_FragColor = vec4(tex.rgb, tex.a * vAlpha * uOpacity);
        }
      `,
    });

    this.snowSystem = new THREE.Points(geo, this.snowMaterial);
    this.snowSystem.frustumCulled = false;
    this.scene.add(this.snowSystem);
    this.disposables.push(geo, this.snowMaterial);
  }

  private buildFloatingHearts(): void {
    const rand = mulberry32(314159);
    const count = 160;
    const positions = new Float32Array(count * 3);
    const seeds = new Float32Array(count * 3); // x: speed, y: size, z: phase

    for (let i = 0; i < count; i++) {
      positions[i * 3 + 0] = (rand() - 0.5) * 18;
      positions[i * 3 + 1] = rand() * 12 - 1.5;
      positions[i * 3 + 2] = (rand() - 0.5) * 14;

      seeds[i * 3 + 0] = 0.48 + rand() * 0.72;
      seeds[i * 3 + 1] = 22 + rand() * 24;
      seeds[i * 3 + 2] = rand() * Math.PI * 2;
    }

    const geo = new THREE.BufferGeometry();
    geo.setAttribute('position', new THREE.BufferAttribute(positions, 3));
    geo.setAttribute('aSeed', new THREE.BufferAttribute(seeds, 3));

    this.floatingHeartsMaterial = new THREE.ShaderMaterial({
      transparent: true,
      depthWrite: false,
      blending: THREE.AdditiveBlending,
      uniforms: {
        uTime: { value: 0 },
        uPixelRatio: { value: this.renderer.getPixelRatio() },
        uMap: { value: this.textures.heart },
        uOpacity: { value: 0 },
      },
      vertexShader: `
        attribute vec3 aSeed;
        uniform float uTime;
        uniform float uPixelRatio;
        varying float vAlpha;
        varying float vTint;

        void main() {
          vec3 p = position;
          float speed = aSeed.x;
          float size = aSeed.y;
          float phase = aSeed.z;

          // Gently rise upward across the night sky in the finale
          p.y = mod(p.y + uTime * speed + 1.5, 12.5) - 1.5;
          p.x += sin(uTime * 0.7 + phase) * 0.65;
          p.z += cos(uTime * 0.5 + phase * 1.4) * 0.4;

          vec4 mvPos = modelViewMatrix * vec4(p, 1.0);
          gl_Position = projectionMatrix * mvPos;
          gl_PointSize = size * uPixelRatio * (11.5 / max(1.0, -mvPos.z));

          float fadeBottom = smoothstep(-1.2, 0.7, p.y);
          float fadeTop = 1.0 - smoothstep(8.2, 10.6, p.y);
          vAlpha = fadeBottom * fadeTop * (0.62 + 0.32 * sin(uTime * 2.1 + phase));
          vTint = 0.5 + 0.5 * sin(phase * 3.1);
        }
      `,
      fragmentShader: `
        uniform sampler2D uMap;
        uniform float uOpacity;
        varying float vAlpha;
        varying float vTint;
        void main() {
          vec4 tex = texture2D(uMap, gl_PointCoord);
          if (tex.a < 0.02) discard;
          vec3 col = mix(vec3(1.0, 0.62, 0.78), vec3(1.0, 0.85, 0.68), vTint);
          gl_FragColor = vec4(col * tex.rgb, tex.a * vAlpha * uOpacity);
        }
      `,
    });

    this.floatingHeartsSystem = new THREE.Points(geo, this.floatingHeartsMaterial);
    this.floatingHeartsSystem.frustumCulled = false;
    this.floatingHeartsSystem.visible = false;
    this.scene.add(this.floatingHeartsSystem);
    this.disposables.push(geo, this.floatingHeartsMaterial);
  }

  private buildHugBurst(): void {
    const count = 95;
    this.hugBurstPositions = new Float32Array(count * 3);
    this.hugBurstVelocities = new Float32Array(count * 3);
    const sizes = new Float32Array(count);
    const rand = mulberry32(888111);

    for (let i = 0; i < count; i++) {
      sizes[i] = 24 + rand() * 30;
    }

    const geo = new THREE.BufferGeometry();
    geo.setAttribute('position', new THREE.BufferAttribute(this.hugBurstPositions, 3));
    geo.setAttribute('aSize', new THREE.BufferAttribute(sizes, 1));

    this.hugBurstMaterial = new THREE.ShaderMaterial({
      transparent: true,
      depthWrite: false,
      blending: THREE.AdditiveBlending,
      uniforms: {
        uPixelRatio: { value: this.renderer.getPixelRatio() },
        uMap: { value: this.textures.heart },
        uOpacity: { value: 0 },
      },
      vertexShader: `
        attribute float aSize;
        uniform float uPixelRatio;
        void main() {
          vec4 mvPos = modelViewMatrix * vec4(position, 1.0);
          gl_Position = projectionMatrix * mvPos;
          gl_PointSize = aSize * uPixelRatio * (11.5 / max(1.0, -mvPos.z));
        }
      `,
      fragmentShader: `
        uniform sampler2D uMap;
        uniform float uOpacity;
        void main() {
          vec4 tex = texture2D(uMap, gl_PointCoord);
          if (tex.a < 0.02) discard;
          gl_FragColor = vec4(vec3(1.0, 0.78, 0.84) * tex.rgb, tex.a * uOpacity);
        }
      `,
    });

    this.hugBurstSystem = new THREE.Points(geo, this.hugBurstMaterial);
    this.hugBurstSystem.frustumCulled = false;
    this.hugBurstSystem.visible = false;
    this.scene.add(this.hugBurstSystem);
    this.disposables.push(geo, this.hugBurstMaterial);
  }

  private buildSparkleDust(): void {
    const rand = mulberry32(424242);
    const count = 190;
    const positions = new Float32Array(count * 3);
    const data = new Float32Array(count * 3); // x: revealDelay, y: size, z: phase

    for (let i = 0; i < count; i++) {
      const t = rand();
      const y = 0.55 + t * 5.85;
      const r = treeRadiusAt(t) * (0.95 + rand() * 0.35) + 0.14;
      const a = rand() * Math.PI * 2;
      positions[i * 3 + 0] = Math.cos(a) * r;
      positions[i * 3 + 1] = y;
      positions[i * 3 + 2] = Math.sin(a) * r;

      data[i * 3 + 0] = t * this.GROWTH_END * 0.94;
      data[i * 3 + 1] = 10 + rand() * 14;
      data[i * 3 + 2] = rand() * Math.PI * 2;
    }

    const geo = new THREE.BufferGeometry();
    geo.setAttribute('position', new THREE.BufferAttribute(positions, 3));
    geo.setAttribute('aData', new THREE.BufferAttribute(data, 3));

    this.sparkleMaterial = new THREE.ShaderMaterial({
      transparent: true,
      depthWrite: false,
      blending: THREE.AdditiveBlending,
      uniforms: {
        uTime: { value: 0 },
        uAnimTime: { value: 0 },
        uPixelRatio: { value: this.renderer.getPixelRatio() },
        uMap: { value: this.textures.sparkle },
      },
      vertexShader: `
        attribute vec3 aData;
        uniform float uTime;
        uniform float uAnimTime;
        uniform float uPixelRatio;
        varying float vAlpha;

        void main() {
          float delay = aData.x;
          float size = aData.y;
          float phase = aData.z;

          float visible = smoothstep(delay, delay + 0.5, uAnimTime);
          vec3 p = position;
          p.y += sin(uTime * 0.9 + phase) * 0.08;
          p.x += cos(uTime * 0.7 + phase) * 0.06;

          vec4 mvPos = modelViewMatrix * vec4(p, 1.0);
          gl_Position = projectionMatrix * mvPos;

          float twinkle = pow(0.5 + 0.5 * sin(uTime * 3.1 + phase * 2.1), 2.5);
          gl_PointSize = size * uPixelRatio * (10.5 / max(1.0, -mvPos.z)) * (0.45 + 0.75 * twinkle);
          vAlpha = visible * twinkle * 0.85;
        }
      `,
      fragmentShader: `
        uniform sampler2D uMap;
        varying float vAlpha;
        void main() {
          vec4 tex = texture2D(uMap, gl_PointCoord);
          if (tex.a < 0.02) discard;
          gl_FragColor = vec4(vec3(1.0, 0.88, 0.52) * tex.rgb, tex.a * vAlpha);
        }
      `,
    });

    this.sparkleSystem = new THREE.Points(geo, this.sparkleMaterial);
    this.sparkleSystem.frustumCulled = false;
    this.treeRoot.add(this.sparkleSystem);
    this.disposables.push(geo, this.sparkleMaterial);
  }

  private updateSceneAtTime(elapsed: number): void {
    // 0. Real organic wood growth: trunk shoots upward & thickens ahead of the sprouting boughs
    const trunkT = Math.max(0, Math.min(1, elapsed / 5.85));
    const trunkLead = 0.55 * trunkT + 0.45 * Math.pow(trunkT, 0.72);
    const trunkHeightScale = 0.15 + 0.85 * trunkLead;
    const trunkGirthScale = 0.58 + 0.42 * easeOutCubic(Math.min(1, elapsed / 4.2));
    this.trunkGroup.scale.set(trunkGirthScale, trunkHeightScale, trunkGirthScale);

    const rootT = easeOutCubic(Math.min(1, elapsed / 2.2));
    const rootSpread = 0.52 + 0.48 * rootT;
    const rootHeight = 0.45 + 0.55 * rootT;
    this.rootGroup.scale.set(rootSpread, rootHeight, rootSpread);

    // 1. Update lush spiraling pine boughs
    for (let i = 0; i < this.boughs.length; i++) {
      const b = this.boughs[i];
      const raw = (elapsed - b.delay) / b.duration;
      if (raw <= 0) {
        b.mesh.visible = false;
        continue;
      }
      b.mesh.visible = true;
      const s = raw >= 1 ? 1 : easeOutCubic(raw);
      b.mesh.scale.setScalar(Math.max(0.0001, b.targetScale * s));
      // Subtle living breeze after unfurled
      b.mesh.rotation.x = b.baseRotX + Math.sin(this.visualTime * 1.15 + b.swayPhase) * 0.012;
    }

    // 2. Update golden spiral garland ribbon + bright sweeping head spark
    const reveal = Math.max(0, Math.min(1, elapsed / this.GROWTH_END));
    const easedReveal = reveal < 1 ? Math.pow(reveal, 0.94) : 1;
    this.ribbonMaterial.uniforms.uReveal.value = easedReveal;
    this.ribbonMaterial.uniforms.uTime.value = this.visualTime;
    this.ribbonMaterial.uniforms.uOpacityScale.value = Math.max(0.14, 1 - this.finaleBlend * 0.86);

    if (easedReveal > 0.005 && easedReveal < 0.995) {
      this.ribbonCurve.getPointAt(easedReveal, this._vec3);
      this.ribbonHeadSprite.visible = true;
      this.ribbonHeadSprite.position.copy(this._vec3);
      const pulse = 0.82 + 0.25 * Math.sin(this.visualTime * 18.0);
      this.ribbonHeadSprite.scale.set(pulse, pulse, 1);

      // Dynamic inner light climbs with the garland frontier!
      this.innerGlowLight.position.set(this._vec3.x * 0.45, this._vec3.y, this._vec3.z * 0.45 + 0.5);
      this.innerGlowLight.intensity = 1.6 + 1.8 * Math.sin(easedReveal * Math.PI * 0.5);
    } else {
      this.ribbonHeadSprite.visible = false;
      this.innerGlowLight.position.set(0, 2.9, 1.15);
      this.innerGlowLight.intensity = 2.65 + 0.2 * Math.sin(this.visualTime * 2.2);
    }

    // 3. Update warm fairy light bulbs & additive halos (morph cleanly into a glowing heart in finale)
    const heartEase =
      this.finaleBlend * this.finaleBlend * (3 - 2 * this.finaleBlend);
    for (let i = 0; i < this.bulbs.length; i++) {
      const b = this.bulbs[i];
      const raw = (elapsed - b.delay) / b.duration;
      if (raw <= 0) {
        b.core.visible = false;
        b.halo.visible = false;
        continue;
      }
      b.core.visible = true;
      b.halo.visible = true;
      const pop = raw >= 1 ? 1 : easeOutBack(raw);
      const twinkle = 0.72 + 0.28 * Math.sin(this.visualTime * b.speed + b.phase);

      if (heartEase > 0.001) {
        this._vec3.lerpVectors(b.basePos, b.heartPos, heartEase);
        // Gentle living heartbeat shimmer once in heart formation
        const hb = 1 + 0.04 * Math.sin(this.visualTime * 3.0) * heartEase;
        b.core.position.set(
          this._vec3.x * hb,
          3.22 + (this._vec3.y - 3.22) * hb,
          this._vec3.z
        );
        b.halo.position.copy(b.core.position);

        const baseCol =
          b.colorKind === 'amber'
            ? this._amberBulbColor
            : b.colorKind === 'warm'
              ? this._warmBulbColor
              : this._whiteBulbColor;
        (b.halo.material as THREE.SpriteMaterial).color.lerpColors(
          baseCol,
          this._pinkColor,
          heartEase * 0.65
        );
      } else {
        b.core.position.copy(b.basePos);
        b.halo.position.copy(b.basePos);
      }

      const scaleBoost = 1 + heartEase * 0.45;
      b.core.scale.setScalar(Math.max(0.01, pop * (0.85 + 0.28 * twinkle) * scaleBoost));
      b.halo.scale.setScalar(
        Math.max(0.01, pop * b.baseHaloScale * (0.84 + 0.34 * twinkle) * scaleBoost)
      );
      (b.halo.material as THREE.SpriteMaterial).opacity = Math.min(
        1,
        pop * b.baseOpacity * twinkle * (1 + heartEase * 0.22)
      );
    }

    // 4. Update glossy red & champagne-gold bauble ornaments
    for (let i = 0; i < this.ornaments.length; i++) {
      const o = this.ornaments[i];
      const raw = (elapsed - o.delay) / o.duration;
      if (raw <= 0) {
        o.group.visible = false;
        continue;
      }
      o.group.visible = true;
      const pop = raw >= 1 ? 1 : easeOutBack(raw);
      o.group.scale.setScalar(Math.max(0.0001, o.targetScale * pop));
    }

    // 4b. Update 5 glowing interactive heart ornaments
    for (let i = 0; i < this.heartOrnaments.length; i++) {
      const h = this.heartOrnaments[i];
      const raw = (elapsed - h.delay) / h.duration;
      if (raw <= 0) {
        h.group.visible = false;
        continue;
      }
      h.group.visible = true;
      const pop = raw >= 1 ? 1 : easeOutBack(raw);
      const pulse = h.found
        ? 1.0 + 0.04 * Math.sin(this.visualTime * 1.8 + h.phase)
        : 1.0 + 0.13 * Math.sin(this.visualTime * 3.1 + h.phase);
      h.group.scale.setScalar(Math.max(0.0001, h.baseScale * pop * pulse));
      h.heartMesh.rotation.y = Math.sin(this.visualTime * 1.5 + h.phase) * 0.32;
      const hMat = h.halo.material as THREE.SpriteMaterial;
      hMat.opacity = h.found
        ? 0.42
        : 0.65 + 0.32 * Math.sin(this.visualTime * 3.1 + h.phase);
      h.halo.scale.setScalar(h.found ? 1.55 : 1.85 + 0.32 * Math.sin(this.visualTime * 3.1 + h.phase));
    }

    // 5. Update glowing faceted 3D star topper
    const starRaw = (elapsed - this.STAR_DELAY) / this.STAR_DURATION;
    if (starRaw <= 0) {
      this.starGroup.visible = false;
      this.topStarLight.intensity = 0;
    } else {
      this.starGroup.visible = true;
      const pop = starRaw >= 1 ? 1 : easeOutBack(starRaw);
      const pulse = 1.0 + 0.055 * Math.sin(this.visualTime * 2.8);
      this.starGroup.scale.setScalar(Math.max(0.0001, pop * pulse));
      this.starGroup.rotation.y = -this.treeAngle * 0.28 + Math.sin(this.visualTime * 1.45) * 0.26;
      this.starHaloSprite.scale.setScalar(2.4 + 0.28 * Math.sin(this.visualTime * 2.6));
      this.starRaysSprite.material.rotation = this.visualTime * 0.16;
      (this.starRaysSprite.material as THREE.SpriteMaterial).opacity =
        0.66 + 0.2 * Math.sin(this.visualTime * 3.1);
      this.topStarLight.intensity = Math.min(2.6, pop * 2.4);
    }

    // 6. Warm golden light pool reflected softly on snow dome grows with the tree
    const floorMat = this.floorLightMesh.material as THREE.MeshBasicMaterial;
    const poolFade = easeOutCubic(Math.min(1, elapsed / 4.2));
    floorMat.opacity = 0.08 + 0.72 * poolFade + 0.05 * Math.sin(this.visualTime * 1.8) * poolFade;
    this.trunkLight.intensity = 0.9 + 1.55 * poolFade;

    // 7. Continuous gentle turntable rotation
    this.treeRoot.rotation.y = this.treeAngle;

    // 8. Shaders for snowfall, floating hearts finale & sparkles
    this.snowMaterial.uniforms.uTime.value = this.visualTime;
    this.snowMaterial.uniforms.uOpacity.value = Math.max(0, 1 - this.finaleBlend * 1.05);
    this.snowSystem.visible = this.snowMaterial.uniforms.uOpacity.value > 0.01;

    this.floatingHeartsMaterial.uniforms.uTime.value = this.visualTime;
    this.floatingHeartsMaterial.uniforms.uOpacity.value = Math.min(1, this.finaleBlend * 1.15);
    this.floatingHeartsSystem.visible = this.finaleBlend > 0.01;

    this.sparkleMaterial.uniforms.uTime.value = this.visualTime;
    this.sparkleMaterial.uniforms.uAnimTime.value = elapsed;
    this.skyMaterial.uniforms.uTime.value = this.visualTime;

    // Report coarse progress / elapsed step only when meaningfully changed
    const prog = Math.min(1, Math.round((elapsed / this.TOTAL_INTRO) * 100) / 100);
    const elapsedStep = Math.floor(elapsed * 4);
    if (prog !== this.lastReportedProgress || elapsedStep !== this.lastReportedElapsedStep) {
      this.lastReportedProgress = prog;
      this.lastReportedElapsedStep = elapsedStep;
      this.onStateChange?.({ paused: this.paused, progress: prog, elapsed });
    }
  }

  private updateHugBurst(delta: number): void {
    if (this.hugBurstAge < 0) return;
    this.hugBurstAge += delta;
    const t = this.hugBurstAge / this.HUG_BURST_DURATION;
    if (t >= 1) {
      this.hugBurstAge = -1;
      this.hugBurstSystem.visible = false;
      this.hugBurstMaterial.uniforms.uOpacity.value = 0;
      return;
    }

    const posAttr = this.hugBurstSystem.geometry.attributes.position as THREE.BufferAttribute;
    const count = this.hugBurstPositions.length / 3;
    for (let i = 0; i < count; i++) {
      const idx = i * 3;
      this.hugBurstPositions[idx + 0] += this.hugBurstVelocities[idx + 0] * delta;
      this.hugBurstPositions[idx + 1] += this.hugBurstVelocities[idx + 1] * delta;
      this.hugBurstPositions[idx + 2] += this.hugBurstVelocities[idx + 2] * delta;
      // Gentle buoyancy & air drag
      this.hugBurstVelocities[idx + 0] *= 1 - 1.1 * delta;
      this.hugBurstVelocities[idx + 2] *= 1 - 1.1 * delta;
      this.hugBurstVelocities[idx + 1] += 0.9 * delta;
    }
    posAttr.needsUpdate = true;

    const fadeIn = Math.min(1, t * 8);
    const fadeOut = 1 - Math.pow(t, 1.35);
    this.hugBurstMaterial.uniforms.uOpacity.value = fadeIn * fadeOut;
  }

  private scheduleNextSoftwareFrame(): void {
    if (this.tabHidden || this.disposed) return;
    const gl = this.renderer.getContext() as WebGL2RenderingContext;
    if (typeof gl.fenceSync === 'function') {
      const sync = gl.fenceSync(gl.SYNC_GPU_COMMANDS_COMPLETE, 0);
      gl.flush();
      const poll = () => {
        if (this.disposed || this.tabHidden) {
          if (sync) gl.deleteSync(sync);
          return;
        }
        const state = sync && gl.getSyncParameter(sync, gl.SYNC_STATUS);
        if (state === gl.UNSIGNALED) {
          this.frameId = window.setTimeout(poll, 5);
        } else {
          if (sync) gl.deleteSync(sync);
          this.frameId = window.setTimeout(this.tick, 80);
        }
      };
      this.frameId = window.setTimeout(poll, 5);
    } else {
      this.frameId = window.setTimeout(this.tick, 80);
    }
  }

  private readonly tick = (): void => {
    if (this.disposed || this.tabHidden) return;

    const now = performance.now();
    const delta = Math.min(0.08, Math.max(0, (now - this.lastPerfTime) / 1000));
    this.lastPerfTime = now;

    if (!this.paused) {
      if (this.started) {
        this.animTime += delta;
      }
      this.visualTime += delta;

      // Smoothly blend into finale floating-hearts & fairy-light heart morph
      const finaleTarget = this.finaleActive ? 1 : 0;
      this.finaleBlend = THREE.MathUtils.damp(this.finaleBlend, finaleTarget, 1.35, delta);

      const currentAzimuth = this.controls.getAzimuthalAngle();
      if (this.userDragging) {
        let dAz = currentAzimuth - this.lastAzimuth;
        if (dAz > Math.PI) dAz -= Math.PI * 2;
        if (dAz < -Math.PI) dAz += Math.PI * 2;
        if (Math.abs(dAz) > 0.0005) {
          this.dragAzimuthAccum = this.dragAzimuthAccum * 0.72 + dAz;
          if (Math.abs(this.dragAzimuthAccum) > 0.012) {
            this.autoRotateDir = this.dragAzimuthAccum > 0 ? -1 : 1;
          }
        }
        this.autoRotateSpeed = THREE.MathUtils.damp(this.autoRotateSpeed, 0, 10, delta);
      } else if (this.finaleActive) {
        // Gently orient tree forward so the fairy-light heart reads clearly
        const nearestFront = Math.round(this.treeAngle / (Math.PI * 2)) * (Math.PI * 2);
        this.treeAngle = THREE.MathUtils.damp(this.treeAngle, nearestFront, 2.2, delta);
        this.autoRotateSpeed = THREE.MathUtils.damp(this.autoRotateSpeed, 0, 3.0, delta);
      } else if (this.started && this.autoRotate) {
        const targetSpeed = this.autoRotateDir * this.BASE_ROTATE_SPEED;
        this.autoRotateSpeed = THREE.MathUtils.damp(this.autoRotateSpeed, targetSpeed, 2.2, delta);
        this.treeAngle += delta * this.autoRotateSpeed;
      }
      this.lastAzimuth = currentAzimuth;

      this.updateHugBurst(delta);
    }

    this.controls.update();
    this.updateSceneAtTime(this.animTime);

    if (this.composer && !this.isSoftwareGl) {
      this.composer.render();
    } else {
      this.renderer.render(this.scene, this.camera);
    }

    if (this.isSoftwareGl) {
      this.scheduleNextSoftwareFrame();
    } else {
      this.frameId = window.requestAnimationFrame(this.tick);
    }
  };

  private readonly handleVisibilityChange = (): void => {
    const hidden = document.hidden;
    this.tabHidden = hidden;
    this.onVisibilityChange?.(hidden);
    if (hidden) {
      window.cancelAnimationFrame(this.frameId);
      window.clearTimeout(this.frameId);
    } else if (!this.disposed) {
      this.lastPerfTime = performance.now();
      this.tick();
    }
  };

  private pickHeartId(clientX: number, clientY: number): number | null {
    if (!this.interactionsEnabled || !this.started || this.heartHitMeshes.length === 0) {
      return null;
    }
    const rect = this.renderer.domElement.getBoundingClientRect();
    this.pointerNdc.x = ((clientX - rect.left) / rect.width) * 2 - 1;
    this.pointerNdc.y = -((clientY - rect.top) / rect.height) * 2 + 1;
    this.raycaster.setFromCamera(this.pointerNdc, this.camera);

    const visibleHits = this.heartHitMeshes.filter((m) => m.parent?.visible);
    if (visibleHits.length === 0) return null;

    const hits = this.raycaster.intersectObjects(visibleHits, false);
    if (hits.length > 0) {
      const id = hits[0].object.userData.heartId;
      return typeof id === 'number' ? id : null;
    }
    return null;
  }

  private readonly handlePointerDown = (e: PointerEvent): void => {
    this.pointerDownId = e.pointerId;
    this.pointerDownX = e.clientX;
    this.pointerDownY = e.clientY;
    this.lastPointerX = e.clientX;
    this.dragPointerAccum = 0;
    this.pointerDownTime = performance.now();
  };

  private readonly handlePointerCancel = (): void => {
    this.pointerDownId = null;
    this.dragPointerAccum = 0;
  };

  private readonly handlePointerUp = (e: PointerEvent): void => {
    if (this.pointerDownId !== e.pointerId) return;
    const dx = e.clientX - this.pointerDownX;
    const dy = e.clientY - this.pointerDownY;
    const dist = Math.hypot(dx, dy);
    const dt = performance.now() - this.pointerDownTime;
    this.pointerDownId = null;
    this.dragPointerAccum = 0;

    // Strict drag guard: ignore orbit drags and long presses
    if (dist > 10 || dt > 520) return;

    const heartId = this.pickHeartId(e.clientX, e.clientY);
    if (heartId !== null) {
      this.onHeartTap?.(heartId);
    }
  };

  private lastHoverCheck = 0;
  private readonly handlePointerMove = (e: PointerEvent): void => {
    // Track horizontal drag direction for both touch and mouse so rotation follows the user
    if (this.pointerDownId === e.pointerId) {
      const stepDx = e.clientX - this.lastPointerX;
      this.lastPointerX = e.clientX;
      if (Math.abs(stepDx) > 0.4) {
        this.dragPointerAccum = this.dragPointerAccum * 0.7 + stepDx;
        const totalDist = Math.hypot(e.clientX - this.pointerDownX, e.clientY - this.pointerDownY);
        if (totalDist > 10 && Math.abs(this.dragPointerAccum) > 6) {
          this.autoRotateDir = this.dragPointerAccum < 0 ? -1 : 1;
        }
      }
    }

    if (e.pointerType !== 'mouse') return;
    const now = performance.now();
    if (now - this.lastHoverCheck < 50) return;
    this.lastHoverCheck = now;

    const hitId = this.pickHeartId(e.clientX, e.clientY);
    this.renderer.domElement.style.cursor = hitId !== null ? 'pointer' : '';
  };

  private readonly handleResize = (): void => {
    if (this.disposed) return;
    const width = Math.max(1, this.container.clientWidth);
    const height = Math.max(1, this.container.clientHeight);
    const pr = getEffectivePixelRatio(this.isSoftwareGl);

    this.camera.aspect = width / height;
    this.camera.updateProjectionMatrix();
    this.renderer.setPixelRatio(pr);
    this.renderer.setSize(width, height);

    if (this.composer) {
      this.composer.setPixelRatio(pr);
      this.composer.setSize(width, height);
    }
    if (this.bloomPass) {
      this.bloomPass.resolution.set(width, height);
    }
    this.snowMaterial.uniforms.uPixelRatio.value = pr;
    this.floatingHeartsMaterial.uniforms.uPixelRatio.value = pr;
    this.hugBurstMaterial.uniforms.uPixelRatio.value = pr;
    this.sparkleMaterial.uniforms.uPixelRatio.value = pr;
  };

  public startExperience(): void {
    this.started = true;
    this.animTime = 0;
    this.treeAngle = 0;
    this.autoRotateDir = -1;
    this.autoRotateSpeed = 0;
    this.dragPointerAccum = 0;
    this.dragAzimuthAccum = 0;
    this.paused = false;
    this.finaleActive = false;
    this.finaleBlend = 0;
    this.lastReportedProgress = -1;
    this.lastReportedElapsedStep = -1;
    this.resetHearts();
    this.updateSceneAtTime(0);
    this.onStateChange?.({ paused: false, progress: 0, elapsed: 0 });
  }

  public setHeartFound(id: number): void {
    const item = this.heartOrnaments[id];
    if (!item) return;
    item.found = true;
    item.heartMesh.material = this.heartFoundMat;
  }

  public resetHearts(): void {
    for (const item of this.heartOrnaments) {
      item.found = false;
      item.heartMesh.material = this.heartUnfoundMat;
    }
    for (const b of this.bulbs) {
      const mat = b.halo.material as THREE.SpriteMaterial;
      if (b.colorKind === 'amber') mat.color.copy(this._amberBulbColor);
      else if (b.colorKind === 'warm') mat.color.copy(this._warmBulbColor);
      else mat.color.copy(this._whiteBulbColor);
    }
  }

  public setInteractionsEnabled(enabled: boolean): void {
    this.interactionsEnabled = enabled;
  }

  public triggerFinale(): void {
    this.finaleActive = true;
  }

  public triggerHugBurst(): void {
    const count = this.hugBurstPositions.length / 3;
    for (let i = 0; i < count; i++) {
      const idx = i * 3;
      const theta = Math.random() * Math.PI * 2;
      const phi = Math.acos(2 * Math.random() - 1);
      const speed = 2.0 + Math.random() * 4.4;

      this.hugBurstPositions[idx + 0] = (Math.random() - 0.5) * 0.45;
      this.hugBurstPositions[idx + 1] = 3.2 + (Math.random() - 0.5) * 0.4;
      this.hugBurstPositions[idx + 2] = 2.0 + (Math.random() - 0.5) * 0.3;

      this.hugBurstVelocities[idx + 0] = Math.sin(phi) * Math.cos(theta) * speed;
      this.hugBurstVelocities[idx + 1] = Math.abs(Math.cos(phi)) * speed * 0.85 + 1.1;
      this.hugBurstVelocities[idx + 2] = Math.sin(phi) * Math.sin(theta) * speed * 0.65;
    }
    (this.hugBurstSystem.geometry.attributes.position as THREE.BufferAttribute).needsUpdate = true;
    this.hugBurstAge = 0;
    this.hugBurstSystem.visible = true;
  }

  public replay(): void {
    this.started = true;
    this.animTime = 0;
    this.treeAngle = 0;
    this.autoRotateDir = -1;
    this.autoRotateSpeed = 0;
    this.dragPointerAccum = 0;
    this.dragAzimuthAccum = 0;
    this.paused = false;
    this.finaleActive = false;
    this.finaleBlend = 0;
    this.hugBurstAge = -1;
    this.hugBurstSystem.visible = false;
    this.hugBurstMaterial.uniforms.uOpacity.value = 0;
    this.lastReportedProgress = -1;
    this.lastReportedElapsedStep = -1;
    this.resetHearts();
    this.updateSceneAtTime(0);
    this.onStateChange?.({ paused: false, progress: 0, elapsed: 0 });
  }

  public togglePause(): boolean {
    this.paused = !this.paused;
    this.onStateChange?.({
      paused: this.paused,
      progress: Math.min(1, this.animTime / this.TOTAL_INTRO),
      elapsed: this.animTime,
    });
    return this.paused;
  }

  public toggleAutoRotate(): boolean {
    this.autoRotate = !this.autoRotate;
    return this.autoRotate;
  }

  public resetCamera(): void {
    const z = getPreferredCameraZ(this.container.clientWidth, this.container.clientHeight);
    this.camera.position.set(0, 3.35, z);
    this.controls.target.set(0, 2.9, 0);
    this.controls.update();
  }

  public dispose(): void {
    this.disposed = true;
    window.cancelAnimationFrame(this.frameId);
    window.clearTimeout(this.frameId);
    document.removeEventListener('visibilitychange', this.handleVisibilityChange);
    window.removeEventListener('resize', this.handleResize);
    this.renderer.domElement.removeEventListener('pointerdown', this.handlePointerDown);
    this.renderer.domElement.removeEventListener('pointerup', this.handlePointerUp);
    this.renderer.domElement.removeEventListener('pointercancel', this.handlePointerCancel);
    this.renderer.domElement.removeEventListener('pointermove', this.handlePointerMove);
    this.controls.dispose();
    this.textures.dispose();
    for (const item of this.disposables) {
      item.dispose();
    }
    if (this.composer) {
      this.composer.dispose();
    }
    this.renderer.dispose();
    if (this.renderer.domElement.parentNode === this.container) {
      this.container.removeChild(this.renderer.domElement);
    }
  }
}
