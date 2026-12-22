import * as THREE from "three";
import { OrbitControls } from "three/addons/controls/OrbitControls.js";
import { GLTFLoader } from "three/addons/loaders/GLTFLoader.js";
import { RoomEnvironment } from "three/addons/environments/RoomEnvironment.js";

// ---------------------------------------------------------------------------
// Exact CAD -> GLB Constants (meters, Y-up, front +Z, feet on Y = 0)
// ---------------------------------------------------------------------------
const GLB_URL = "./vending_machine_v2.glb";

// Left hinge knuckle axis: CAD (X = 6 mm, Y = 36 mm) -> GLB (-0.444, 0, +0.389)
const DOOR_PIVOT_POS = new THREE.Vector3(-0.444, 0.0, 0.389);
const DOOR_MAX_DEG = 110;
const DOOR_ATTACH_PARTS = [
  "door_frame",
  "door_window_pane",
  "door_window_retainer",
  "tablet_bezel_pocket",
  "ordering_tablet_screen",
  "door_lock_latch",
];

// Chute push-flap hinge pin: CAD (Y = 12 mm, Z = 546 mm) -> GLB (-0.115, +0.571, +0.413)
const FLAP_PIVOT_POS = new THREE.Vector3(-0.115, 0.571, 0.413);
const FLAP_SWING_MAX_DEG = 19;
const FLAP_SWING_DUR_S = 0.62;

// Opposing IR break-beam sensor axis: CAD Z = 520 mm -> GLB Y = 0.545 m, Z = 0.160 m
const IR_BEAM_Y = 0.545;
const IR_BEAM_Z = 0.16;
const IR_TX_X = -0.391;
const IR_RX_X = 0.161;
const IR_MID_X = -0.115;
const IR_RED_DUR_S = 0.24;
const IR_GREEN_DUR_S = 0.48;
const IR_TOTAL_DUR_S = IR_RED_DUR_S + IR_GREEN_DUR_S;

// 3x5 dispensing matrix coil axes (spiral_coil_M01 .. spiral_coil_M15)
const SHELF_YS_GLB = [1.567, 1.192, 0.817]; // Top (M01-M05), Mid (M06-M10), Bottom (M11-M15)
const SHELF_LABELS = ["Top Shelf", "Mid Shelf", "Bottom Shelf"];
const LANE_XS_GLB = [-0.369, -0.235, -0.101, 0.033, 0.167];
const VEND_DURATION_S = 1.15;
const CHUTE_ROLL_DUR_S = 0.9;

// Tablet 2D CanvasTexture dimensions and 3x5 grid layout (px)
const TAB_CW = 512;
const TAB_CH = 768;
const TAB_GRID_X0 = 32;
const TAB_GRID_Y0 = 248;
const TAB_GRID_W = 448;
const TAB_GRID_H = 382;
const TAB_GAP = 10;

// Distinctive beverage-can colors per column/row for visual variety
const CAN_COLORS = [
  0xe11d48,
  0x2563eb,
  0x16a34a,
  0xea580c,
  0x9333ea,
  0x0891b2,
  0xdc2626,
  0xca8a04,
  0x0d9488,
  0x4f46e5,
  0xc026d3,
  0x0284c7,
  0x65a30d,
  0xd97706,
  0xdb2777,
];

// X-Ray / Ghost cabinet outer steel panels (opacity = 0.18, depthWrite = false)
const XRAY_PARTS = [
  "side_panel_left",
  "side_panel_right",
  "top_panel",
  "rear_panel",
  "rear_service_panel",
  "door_frame",
  "vertical_divider",
];

// Exact GLB node-name groups for Show/Hide controls
const PART_GROUPS = {
  outerPanels: ["side_panel_left", "side_panel_right", "top_panel", "rear_panel"],
  frontDoor: [
    "door_frame",
    "door_window_pane",
    "door_window_retainer",
    "door_lock_latch",
    "door_hinge_1",
    "door_hinge_2",
    "door_hinge_3",
  ],
  orderingTablet: ["tablet_bezel_pocket", "ordering_tablet_screen"],
  shelfCoils: Array.from(
    { length: 15 },
    (_, idx) => `spiral_coil_M${String(idx + 1).padStart(2, "0")}`
  ),
  dropChute: ["chute_bin", "chute_push_flap", "chute_antitheft_baffle"],
  irSensors: ["ir_sensor_tx_left", "ir_sensor_rx_right"],
  rearService: ["rear_service_panel"],
  elecModules: {
    ac: "elec_ac_switch_fuse",
    psu: "elec_psu_12v_10a",
    buck: "elec_buck_lm2596",
    esp32: "elec_esp32_terminal_board",
    mcp: "elec_mcp23017_expander",
    relay: "elec_relay_16ch_5v",
  },
};

function getPartCategory(name) {
  if (name === "door_window_pane") return "Acrylic";
  if (
    name.startsWith("elec_") ||
    name.startsWith("ir_sensor_") ||
    name === "ordering_tablet_screen"
  ) {
    return "Electronics";
  }
  return "Steel";
}

// ---------------------------------------------------------------------------
// DOM References
// ---------------------------------------------------------------------------
const canvas = document.getElementById("viewport");
const loadingOverlay = document.getElementById("loading-overlay");
const loadingCard = loadingOverlay.querySelector(".loading-card");
const loadingTitle = document.getElementById("loading-title");
const loadingDetail = document.getElementById("loading-detail");
const progressFill = document.getElementById("progress-fill");
const statusPill = document.getElementById("status-pill");

const inspectBadge = document.getElementById("inspect-badge");
const inspectPartName = document.getElementById("inspect-part-name");
const inspectPartCat = document.getElementById("inspect-part-cat");
const btnInspectClose = document.getElementById("btn-inspect-close");

const tabletModal = document.getElementById("tablet-modal");
const btnTabletClose = document.getElementById("btn-tablet-close");
const tabletKeypadGrid = document.getElementById("tablet-keypad-grid");

const controlPanel = document.getElementById("control-panel");
const panelToggle = document.getElementById("panel-toggle");
const presetButtons = Array.from(document.querySelectorAll("[data-preset]"));

const btnDoorToggle = document.getElementById("btn-door-toggle");
const sliderDoorAngle = document.getElementById("slider-door-angle");
const doorAngleVal = document.getElementById("door-angle-val");
const sliderExplode = document.getElementById("slider-explode");
const explodeVal = document.getElementById("explode-val");
const chkXrayCabinet = document.getElementById("chk-xray-cabinet");
const chkShowDimensions = document.getElementById("chk-show-dimensions");
const chkRearService = document.getElementById("chk-rear-service");

const selectCoil = document.getElementById("select-coil");
const btnVend = document.getElementById("btn-vend");
const btnOpenKeypad = document.getElementById("btn-open-keypad");
const btnShowAll = document.getElementById("btn-show-all");

const chkOuterPanels = document.getElementById("chk-outer-panels");
const chkFrontDoor = document.getElementById("chk-front-door");
const chkOrderingTablet = document.getElementById("chk-ordering-tablet");
const chkShelfCoils = document.getElementById("chk-shelf-coils");
const chkDropChute = document.getElementById("chk-drop-chute");
const chkIrSensors = document.getElementById("chk-ir-sensors");
const chkElecAll = document.getElementById("chk-elec-all");
const elecCheckboxes = {
  ac: document.getElementById("chk-elec-ac"),
  psu: document.getElementById("chk-elec-psu"),
  buck: document.getElementById("chk-elec-buck"),
  esp32: document.getElementById("chk-elec-esp32"),
  mcp: document.getElementById("chk-elec-mcp"),
  relay: document.getElementById("chk-elec-relay"),
};

// Populate coil selector & modal keypad buttons M01..M15
const keypadButtons = new Map();
for (let i = 1; i <= 15; i += 1) {
  const code = `M${String(i).padStart(2, "0")}`;
  const row = Math.floor((i - 1) / 5);
  const col = (i - 1) % 5;

  const opt = document.createElement("option");
  opt.value = code;
  opt.textContent = `${code} · ${SHELF_LABELS[row]}, Lane ${col + 1}`;
  selectCoil.appendChild(opt);

  const keyBtn = document.createElement("button");
  keyBtn.type = "button";
  keyBtn.className = "slot-key-btn";
  keyBtn.dataset.slot = code;
  keyBtn.textContent = code;
  keyBtn.setAttribute("aria-label", `Vend ${code}, ${SHELF_LABELS[row]}, Lane ${col + 1}`);
  keyBtn.addEventListener("click", () => {
    if (!modelLoaded) return;
    selectCoil.value = code;
    syncKeypadActive(code);
    drawTabletUI({ activeCode: code, statusLabel: `DISPENSING ${code}` });
    closeTabletModal();
    triggerVend(code);
    applyCameraPreset("inside", { duration: 0.85 });
  });
  tabletKeypadGrid.appendChild(keyBtn);
  keypadButtons.set(code, keyBtn);
}

// Collapse panel by default only on very short landscape viewports
if (window.innerHeight < 560) {
  controlPanel.classList.add("is-collapsed");
  panelToggle.setAttribute("aria-expanded", "false");
}

// ---------------------------------------------------------------------------
// Three.js Renderer, Scene, RoomEnvironment & Soft Shadows
// ---------------------------------------------------------------------------
const renderer = new THREE.WebGLRenderer({
  canvas,
  antialias: true,
  powerPreference: "high-performance",
});
renderer.setPixelRatio(Math.min(window.devicePixelRatio || 1, 2));
renderer.setSize(window.innerWidth, window.innerHeight);
renderer.outputColorSpace = THREE.SRGBColorSpace;
renderer.toneMapping = THREE.ACESFilmicToneMapping;
renderer.toneMappingExposure = 1.08;
renderer.shadowMap.enabled = true;
renderer.shadowMap.type = THREE.PCFSoftShadowMap;

const scene = new THREE.Scene();
const pmrem = new THREE.PMREMGenerator(renderer);
const roomEnv = new RoomEnvironment();
const envRT = pmrem.fromScene(roomEnv, 0.04);
scene.environment = envRT.texture;
scene.environmentIntensity = 0.85;
roomEnv.dispose();
pmrem.dispose();

const camera = new THREE.PerspectiveCamera(
  42,
  window.innerWidth / window.innerHeight,
  0.05,
  30
);

const controls = new OrbitControls(camera, canvas);
controls.enableDamping = true;
controls.dampingFactor = 0.07;
controls.screenSpacePanning = true;
controls.minDistance = 0.4;
controls.maxDistance = 6.5;
controls.maxPolarAngle = Math.PI * 0.51;
controls.touches = {
  ONE: THREE.TOUCH.ROTATE,
  TWO: THREE.TOUCH.DOLLY_PAN,
};

// Studio lighting rig
const hemiLight = new THREE.HemisphereLight(0xeef4ff, 0x1e2530, 0.45);
scene.add(hemiLight);

const keyLight = new THREE.DirectionalLight(0xfff8ef, 2.1);
keyLight.position.set(2.4, 3.8, 2.8);
keyLight.castShadow = true;
keyLight.shadow.mapSize.set(2048, 2048);
keyLight.shadow.camera.left = -1.4;
keyLight.shadow.camera.right = 1.4;
keyLight.shadow.camera.top = 2.4;
keyLight.shadow.camera.bottom = -0.2;
keyLight.shadow.camera.near = 0.5;
keyLight.shadow.camera.far = 9.0;
keyLight.shadow.bias = -0.0004;
keyLight.shadow.normalBias = 0.015;
keyLight.shadow.radius = 3;
scene.add(keyLight);

const fillLight = new THREE.DirectionalLight(0xc7dcf7, 0.85);
fillLight.position.set(-2.5, 1.8, 1.6);
scene.add(fillLight);

const rimLight = new THREE.DirectionalLight(0xdbeafe, 0.9);
rimLight.position.set(0.5, 2.2, -2.6);
scene.add(rimLight);

// Matte studio pedestal disc & soft shadow receiver on Y = 0
const floorDisc = new THREE.Mesh(
  new THREE.CircleGeometry(1.8, 64),
  new THREE.MeshStandardMaterial({
    color: 0x151b26,
    roughness: 0.9,
    metalness: 0.08,
  })
);
floorDisc.rotation.x = -Math.PI / 2;
floorDisc.position.y = 0.0;
floorDisc.receiveShadow = false;
scene.add(floorDisc);

const shadowPlane = new THREE.Mesh(
  new THREE.PlaneGeometry(5.0, 5.0),
  new THREE.ShadowMaterial({ opacity: 0.35 })
);
shadowPlane.rotation.x = -Math.PI / 2;
shadowPlane.position.y = 0.0005;
shadowPlane.receiveShadow = true;
scene.add(shadowPlane);

// ---------------------------------------------------------------------------
// Dimension Caliper Overlay (900 W x 850 D x 1950 H / 1975 mm with feet)
// ---------------------------------------------------------------------------
function makeLabelSprite(text, { bg = "rgba(15, 23, 42, 0.92)", border = "#38bdf8", fg = "#f8fafc", scaleH = 0.095 } = {}) {
  const c = document.createElement("canvas");
  const ctx = c.getContext("2d");
  const font = "700 32px -apple-system, BlinkMacSystemFont, 'Segoe UI', sans-serif";
  c.height = 68;
  ctx.font = font;
  const textW = Math.ceil(ctx.measureText(text).width);
  c.width = textW + 44;

  // Rounded dark pill
  ctx.fillStyle = bg;
  ctx.strokeStyle = border;
  ctx.lineWidth = 4;
  ctx.beginPath();
  ctx.roundRect(4, 4, c.width - 8, c.height - 8, 18);
  ctx.fill();
  ctx.stroke();

  ctx.font = font;
  ctx.fillStyle = fg;
  ctx.textAlign = "center";
  ctx.textBaseline = "middle";
  ctx.fillText(text, c.width / 2, c.height / 2 + 1);

  const tex = new THREE.CanvasTexture(c);
  tex.colorSpace = THREE.SRGBColorSpace;
  const mat = new THREE.SpriteMaterial({
    map: tex,
    transparent: true,
    depthTest: false,
    depthWrite: false,
  });
  const sprite = new THREE.Sprite(mat);
  const aspect = c.width / c.height;
  sprite.scale.set(scaleH * aspect, scaleH, 1);
  sprite.renderOrder = 20;
  return sprite;
}

function buildDimensionOverlay() {
  const grp = new THREE.Group();
  grp.name = "dimension_calipers";
  grp.visible = false;

  const cyanVerts = [];
  const amberVerts = [];
  const seg = (arr, a, b) => arr.push(...a, ...b);

  // Width: 900 mm (X: -0.450 .. +0.450) in front of base
  const wy = 0.004;
  const wz = 0.545;
  seg(cyanVerts, [-0.45, wy, wz], [0.45, wy, wz]);
  seg(cyanVerts, [-0.45, wy, 0.435], [-0.45, wy, wz + 0.025]);
  seg(cyanVerts, [0.45, wy, 0.435], [0.45, wy, wz + 0.025]);
  seg(cyanVerts, [-0.45, wy, wz - 0.022], [-0.45, wy, wz + 0.022]);
  seg(cyanVerts, [0.45, wy, wz - 0.022], [0.45, wy, wz + 0.022]);

  // Depth: 850 mm (Z: -0.425 .. +0.425) along right floor edge
  const dx = 0.575;
  const dy = 0.004;
  seg(cyanVerts, [dx, dy, -0.425], [dx, dy, 0.425]);
  seg(cyanVerts, [0.46, dy, -0.425], [dx + 0.025, dy, -0.425]);
  seg(cyanVerts, [0.46, dy, 0.425], [dx + 0.025, dy, 0.425]);
  seg(cyanVerts, [dx - 0.022, dy, -0.425], [dx + 0.022, dy, -0.425]);
  seg(cyanVerts, [dx - 0.022, dy, 0.425], [dx + 0.022, dy, 0.425]);

  // Cabinet Height: 1950 mm (Y: +0.025 .. +1.975) along front-left edge
  const hx = -0.575;
  const hz = 0.425;
  seg(cyanVerts, [hx, 0.025, hz], [hx, 1.975, hz]);
  seg(cyanVerts, [-0.46, 0.025, hz], [hx - 0.025, 0.025, hz]);
  seg(cyanVerts, [-0.46, 1.975, hz], [hx - 0.025, 1.975, hz]);
  seg(cyanVerts, [hx - 0.022, 0.025, hz], [hx + 0.022, 0.025, hz]);
  seg(cyanVerts, [hx - 0.022, 1.975, hz], [hx + 0.022, 1.975, hz]);

  // Total Height with leveling feet: 1975 mm (Y: 0.000 .. +1.975)
  const fx = -0.75;
  seg(amberVerts, [fx, 0.0, hz], [fx, 1.975, hz]);
  seg(amberVerts, [-0.46, 0.0, hz], [fx - 0.025, 0.0, hz]);
  seg(amberVerts, [-0.46, 1.975, hz], [fx - 0.025, 1.975, hz]);
  seg(amberVerts, [fx - 0.022, 0.0, hz], [fx + 0.022, 0.0, hz]);
  seg(amberVerts, [fx - 0.022, 1.975, hz], [fx + 0.022, 1.975, hz]);

  const cyanGeo = new THREE.BufferGeometry();
  cyanGeo.setAttribute("position", new THREE.Float32BufferAttribute(cyanVerts, 3));
  const cyanLines = new THREE.LineSegments(
    cyanGeo,
    new THREE.LineBasicMaterial({ color: 0x38bdf8, transparent: true, opacity: 0.92 })
  );
  cyanLines.renderOrder = 19;

  const amberGeo = new THREE.BufferGeometry();
  amberGeo.setAttribute("position", new THREE.Float32BufferAttribute(amberVerts, 3));
  const amberLines = new THREE.LineSegments(
    amberGeo,
    new THREE.LineBasicMaterial({ color: 0xfbbf24, transparent: true, opacity: 0.92 })
  );
  amberLines.renderOrder = 19;

  grp.add(cyanLines, amberLines);

  const lblW = makeLabelSprite("900 mm (W)");
  lblW.position.set(0.0, 0.065, wz + 0.055);
  const lblD = makeLabelSprite("850 mm (D)");
  lblD.position.set(dx + 0.09, 0.065, 0.0);
  const lblH = makeLabelSprite("1950 mm (H)");
  lblH.position.set(hx, 1.0, hz + 0.04);
  const lblF = makeLabelSprite("1975 mm (with feet)", {
    border: "#fbbf24",
    fg: "#fef3c7",
    scaleH: 0.088,
  });
  lblF.position.set(fx - 0.03, 1.24, hz + 0.04);

  grp.add(lblW, lblD, lblH, lblF);
  return grp;
}

const dimensionGroup = buildDimensionOverlay();
scene.add(dimensionGroup);

// ---------------------------------------------------------------------------
// Ordering Tablet 2D CanvasTexture UI (512 x 768)
// ---------------------------------------------------------------------------
const tabletCanvas = document.createElement("canvas");
tabletCanvas.width = TAB_CW;
tabletCanvas.height = TAB_CH;
const tabletCtx = tabletCanvas.getContext("2d");
const tabletTexture = new THREE.CanvasTexture(tabletCanvas);
tabletTexture.colorSpace = THREE.SRGBColorSpace;
tabletTexture.anisotropy = Math.min(4, renderer.capabilities?.getMaxAnisotropy?.() || 1);

function drawTabletUI({ activeCode = "M01", statusLabel = "READY · TAP TO ORDER" } = {}) {
  const ctx = tabletCtx;
  // Solid outer chassis border for non-front UV (0.005, 0.005)
  ctx.fillStyle = "#0f172a";
  ctx.fillRect(0, 0, TAB_CW, TAB_CH);

  // Inner touchscreen background gradient
  const grad = ctx.createLinearGradient(0, 12, 0, TAB_CH - 12);
  grad.addColorStop(0, "#101b30");
  grad.addColorStop(1, "#0b1220");
  ctx.fillStyle = grad;
  ctx.beginPath();
  ctx.roundRect(12, 12, TAB_CW - 24, TAB_CH - 24, 24);
  ctx.fill();

  // Header strip
  ctx.fillStyle = "rgba(14, 165, 233, 0.14)";
  ctx.beginPath();
  ctx.roundRect(28, 30, TAB_CW - 56, 118, 18);
  ctx.fill();
  ctx.strokeStyle = "rgba(56, 189, 248, 0.45)";
  ctx.lineWidth = 2;
  ctx.stroke();

  ctx.fillStyle = "#38bdf8";
  ctx.font = "700 18px -apple-system, BlinkMacSystemFont, 'Segoe UI', sans-serif";
  ctx.textAlign = "left";
  ctx.textBaseline = "top";
  ctx.fillText("CASHLESS ORDER", 48, 48);

  ctx.fillStyle = "#f8fafc";
  ctx.font = "700 32px -apple-system, BlinkMacSystemFont, 'Segoe UI', sans-serif";
  ctx.fillText("SELECT SLOT", 48, 76);

  // Status pill
  const isDispensing = statusLabel.startsWith("DISPENSING");
  ctx.fillStyle = isDispensing ? "rgba(16, 185, 129, 0.25)" : "rgba(56, 189, 248, 0.2)";
  ctx.strokeStyle = isDispensing ? "#34d399" : "#38bdf8";
  ctx.lineWidth = 2;
  ctx.beginPath();
  ctx.roundRect(28, 166, TAB_CW - 56, 56, 14);
  ctx.fill();
  ctx.stroke();

  ctx.fillStyle = isDispensing ? "#a7f3d0" : "#e0f2fe";
  ctx.font = "700 21px -apple-system, BlinkMacSystemFont, 'Segoe UI', sans-serif";
  ctx.textAlign = "center";
  ctx.textBaseline = "middle";
  ctx.fillText(`${statusLabel}  ·  ${activeCode}`, TAB_CW / 2, 194);

  // 3 x 5 Slot Grid (M01..M15)
  const cols = 5;
  const rows = 3;
  const cellW = (TAB_GRID_W - TAB_GAP * (cols - 1)) / cols;
  const cellH = (TAB_GRID_H - TAB_GAP * (rows - 1)) / rows;

  for (let r = 0; r < rows; r += 1) {
    for (let c = 0; c < cols; c += 1) {
      const idx = r * cols + c + 1;
      const code = `M${String(idx).padStart(2, "0")}`;
      const isActive = code === activeCode;
      const x = TAB_GRID_X0 + c * (cellW + TAB_GAP);
      const y = TAB_GRID_Y0 + r * (cellH + TAB_GAP);

      ctx.fillStyle = isActive ? "#0284c7" : "#1e293b";
      ctx.strokeStyle = isActive ? "#7dd3fc" : "rgba(148, 163, 184, 0.32)";
      ctx.lineWidth = isActive ? 3 : 2;
      ctx.beginPath();
      ctx.roundRect(x, y, cellW, cellH, 14);
      ctx.fill();
      ctx.stroke();

      // Colored product indicator dot
      const dotHex = `#${CAN_COLORS[idx - 1].toString(16).padStart(6, "0")}`;
      ctx.fillStyle = dotHex;
      ctx.beginPath();
      ctx.arc(x + cellW / 2, y + cellH * 0.34, 11, 0, Math.PI * 2);
      ctx.fill();

      ctx.fillStyle = isActive ? "#ffffff" : "#e2e8f0";
      ctx.font = "700 22px -apple-system, BlinkMacSystemFont, 'Segoe UI', sans-serif";
      ctx.textAlign = "center";
      ctx.textBaseline = "middle";
      ctx.fillText(code, x + cellW / 2, y + cellH * 0.72);
    }
  }

  // Footer
  ctx.fillStyle = "rgba(148, 163, 184, 0.12)";
  ctx.beginPath();
  ctx.roundRect(28, 654, TAB_CW - 56, 76, 16);
  ctx.fill();

  ctx.fillStyle = "#94a3b8";
  ctx.font = "600 18px -apple-system, BlinkMacSystemFont, 'Segoe UI', sans-serif";
  ctx.textAlign = "center";
  ctx.textBaseline = "middle";
  ctx.fillText("NFC / QR Tap-to-Pay Ready", TAB_CW / 2, 682);

  ctx.fillStyle = "#34d399";
  ctx.font = "700 17px -apple-system, BlinkMacSystemFont, 'Segoe UI', sans-serif";
  ctx.fillText("Tap screen to open order keypad", TAB_CW / 2, 710);

  tabletTexture.needsUpdate = true;
}

drawTabletUI();

function applyTabletPlanarUVs(mesh) {
  const geom = mesh.geometry.toNonIndexed();
  geom.computeVertexNormals();
  geom.computeBoundingBox();

  const bb = geom.boundingBox;
  const minX = bb.min.x;
  const maxX = bb.max.x;
  const minY = bb.min.y;
  const maxY = bb.max.y;
  const maxZ = bb.max.z;
  const dx = Math.max(1e-6, maxX - minX);
  const dy = Math.max(1e-6, maxY - minY);

  const pos = geom.getAttribute("position");
  const uvs = new Float32Array(pos.count * 2);

  for (let i = 0; i < pos.count; i += 3) {
    const z0 = pos.getZ(i);
    const z1 = pos.getZ(i + 1);
    const z2 = pos.getZ(i + 2);
    const isFront =
      z0 > maxZ - 0.0005 && z1 > maxZ - 0.0005 && z2 > maxZ - 0.0005;

    for (let k = 0; k < 3; k += 1) {
      const vi = i + k;
      if (isFront) {
        uvs[vi * 2] = (pos.getX(vi) - minX) / dx;
        uvs[vi * 2 + 1] = (pos.getY(vi) - minY) / dy;
      } else {
        // Sample solid dark-slate chassis border on sides and rear standoffs
        uvs[vi * 2] = 0.005;
        uvs[vi * 2 + 1] = 0.005;
      }
    }
  }

  geom.setAttribute("uv", new THREE.BufferAttribute(uvs, 2));
  mesh.geometry = geom;
}

// ---------------------------------------------------------------------------
// Reusable IR Break-Beam Visual Effect (TX/RX glow + beam bar + point light)
// ---------------------------------------------------------------------------
const irBeamGroup = new THREE.Group();
irBeamGroup.name = "ir_beam_fx";
irBeamGroup.visible = false;

const irLedMat = new THREE.MeshBasicMaterial({
  color: 0xff2a4b,
  transparent: true,
  opacity: 0.95,
});
const irBeamMat = new THREE.MeshBasicMaterial({
  color: 0xff2a4b,
  transparent: true,
  opacity: 0.72,
  depthWrite: false,
});

const irLedGeo = new THREE.SphereGeometry(0.011, 16, 12);
const txLed = new THREE.Mesh(irLedGeo, irLedMat);
txLed.position.set(IR_TX_X, IR_BEAM_Y, IR_BEAM_Z);
const rxLed = new THREE.Mesh(irLedGeo, irLedMat);
rxLed.position.set(IR_RX_X, IR_BEAM_Y, IR_BEAM_Z);

const irSpan = IR_RX_X - IR_TX_X;
const irBeamBar = new THREE.Mesh(
  new THREE.CylinderGeometry(0.0028, 0.0028, irSpan, 10),
  irBeamMat
);
irBeamBar.rotation.z = Math.PI / 2;
irBeamBar.position.set(IR_MID_X, IR_BEAM_Y, IR_BEAM_Z);

const irPointLight = new THREE.PointLight(0xff2a4b, 0.0, 0.65, 2.0);
irPointLight.position.set(IR_MID_X, IR_BEAM_Y, IR_BEAM_Z + 0.02);

irBeamGroup.add(txLed, rxLed, irBeamBar, irPointLight);
scene.add(irBeamGroup);

// ---------------------------------------------------------------------------
// State
// ---------------------------------------------------------------------------
const partMap = new Map();
const cadMeshes = [];
const xraySet = new Set(XRAY_PARTS);

const doorPivot = new THREE.Group();
doorPivot.name = "door_hinge_pivot";
doorPivot.position.copy(DOOR_PIVOT_POS);

const flapPivot = new THREE.Group();
flapPivot.name = "chute_flap_pivot";
flapPivot.position.copy(FLAP_PIVOT_POS);

const coilPivots = new Map();
const activeSpins = new Map(); // coilCode -> { pivot, startRot, targetRot, elapsed, duration }
const activeVends = []; // procedural snack/can drop animations
const xrayEntries = []; // { mesh, origMat, ghostMat }
const explodeTargets = []; // { obj, basePos, offset }
const irSensorMats = []; // cloned materials on ir_sensor_tx_left & ir_sensor_rx_right
let mountPlateMat = null;
let selectedMesh = null;

const raycaster = new THREE.Raycaster();
const pointerNDC = new THREE.Vector2();
let tapState = null; // { x, y, t, id }
let multiTouchActive = false;

let currentDoorDeg = 0;
let targetDoorDeg = 0;
let currentExplode = 0;
let targetExplode = 0;
let irFlashElapsed = -1; // < 0 means idle
let flapSwingElapsed = -1; // < 0 means idle
let modelLoaded = false;

let camTween = null; // { startPos, endPos, startTarget, endTarget, elapsed, duration }
let statusTimer = null;

// Portrait-aware camera preset helper
function getPresetPose(name) {
  const aspect = window.innerWidth / Math.max(1, window.innerHeight);
  const portraitScale = Math.min(1.45, Math.max(1.0, 0.8 / aspect));
  switch (name) {
    case "front":
      return {
        pos: new THREE.Vector3(0.0, 1.0, 2.6 * portraitScale),
        target: new THREE.Vector3(0.0, 0.98, 0.0),
      };
    case "inside":
      return {
        pos: new THREE.Vector3(-0.1, 1.18, 1.3),
        target: new THREE.Vector3(-0.1, 1.06, 0.05),
      };
    case "electronics":
      return {
        pos: new THREE.Vector3(0.28, 0.96, 0.72),
        target: new THREE.Vector3(0.36, 0.9, -0.36),
      };
    case "reset":
    default:
      return {
        pos: new THREE.Vector3(-1.4 * portraitScale, 1.3, 2.3 * portraitScale),
        target: new THREE.Vector3(0.0, 0.98, 0.0),
      };
  }
}

// Set initial landing pose immediately
const initialPose = getPresetPose("reset");
camera.position.copy(initialPose.pos);
controls.target.copy(initialPose.target);
controls.update();

// Cancel camera preset tween when user begins dragging / zooming
controls.addEventListener("start", () => {
  camTween = null;
});

function showStatus(text, { isDone = false, autoHideMs = 2600 } = {}) {
  statusPill.textContent = text;
  statusPill.classList.toggle("is-done", isDone);
  statusPill.hidden = false;
  if (statusTimer) clearTimeout(statusTimer);
  if (autoHideMs > 0) {
    statusTimer = setTimeout(() => {
      statusPill.hidden = true;
    }, autoHideMs);
  }
}

function setActivePresetButton(name) {
  for (const btn of presetButtons) {
    btn.classList.toggle("active", btn.dataset.preset === name);
  }
}

function syncKeypadActive(code) {
  for (const [k, btn] of keypadButtons.entries()) {
    btn.classList.toggle("is-active", k === code);
  }
}

function openTabletModal(preselectedCode) {
  const code = preselectedCode || selectCoil.value || "M01";
  selectCoil.value = code;
  syncKeypadActive(code);
  drawTabletUI({ activeCode: code, statusLabel: "READY · TAP TO ORDER" });
  tabletModal.hidden = false;
}

function closeTabletModal() {
  tabletModal.hidden = true;
}

function setDoorTarget(deg, { announce = false } = {}) {
  const clamped = Math.max(0, Math.min(DOOR_MAX_DEG, Math.round(deg)));
  targetDoorDeg = clamped;
  sliderDoorAngle.value = String(clamped);
  doorAngleVal.textContent = `${clamped}°`;
  btnDoorToggle.textContent =
    targetDoorDeg > 5 ? "Close Door (0°)" : `Open Door (${DOOR_MAX_DEG}°)`;
  if (announce) {
    showStatus(
      targetDoorDeg > 5 ? `Door Opening (${targetDoorDeg}°)` : "Door Closing (0°)"
    );
  }
}

function setExplodeTarget(pct) {
  const clamped = Math.max(0, Math.min(100, Math.round(pct)));
  targetExplode = clamped / 100;
  sliderExplode.value = String(clamped);
  explodeVal.textContent = `${clamped}%`;
}

function applyCameraPreset(name, { duration = 0.75 } = {}) {
  setActivePresetButton(name);
  if (name === "electronics" && chkFrontDoor.checked && targetDoorDeg < 90) {
    setDoorTarget(DOOR_MAX_DEG);
  }
  const pose = getPresetPose(name);
  camTween = {
    startPos: camera.position.clone(),
    endPos: pose.pos,
    startTarget: controls.target.clone(),
    endTarget: pose.target,
    elapsed: 0,
    duration,
  };
}

function focusCameraOnTablet() {
  const tabMesh = partMap.get("ordering_tablet_screen");
  if (!tabMesh) return;
  tabMesh.updateWorldMatrix(true, false);
  doorPivot.updateWorldMatrix(true, false);

  const center = new THREE.Vector3();
  if (tabMesh.geometry?.boundingBox) {
    tabMesh.geometry.boundingBox.getCenter(center);
    center.applyMatrix4(tabMesh.matrixWorld);
  } else {
    tabMesh.getWorldPosition(center);
  }

  const q = new THREE.Quaternion();
  doorPivot.getWorldQuaternion(q);
  const normal = new THREE.Vector3(0, 0, 1).applyQuaternion(q).normalize();

  const endPos = center
    .clone()
    .addScaledVector(normal, 0.68)
    .add(new THREE.Vector3(-0.06, 0.02, 0));

  setActivePresetButton("");
  camTween = {
    startPos: camera.position.clone(),
    endPos,
    startTarget: controls.target.clone(),
    endTarget: center,
    elapsed: 0,
    duration: 0.72,
  };
}

function setGroupVisibility(names, visible) {
  for (const name of names) {
    const obj = partMap.get(name);
    if (obj) obj.visible = visible;
  }
}

function updateMasterElecState() {
  const states = Object.values(elecCheckboxes).map((el) => el.checked);
  const onCount = states.filter(Boolean).length;
  chkElecAll.checked = onCount === states.length;
  chkElecAll.indeterminate = onCount > 0 && onCount < states.length;
}

// ---------------------------------------------------------------------------
// Material Highlight & Part Inspection Helpers
// ---------------------------------------------------------------------------
function rememberBaseEmissive(mat) {
  if (!mat || !("emissive" in mat)) return;
  mat.userData = mat.userData || {};
  mat.userData.baseEmissiveHex = mat.emissive.getHex();
  mat.userData.baseEmissiveIntensity =
    typeof mat.emissiveIntensity === "number" ? mat.emissiveIntensity : 0;
}

function restoreMeshEmissive(mesh) {
  if (!mesh) return;
  const isFlashingIr =
    irFlashElapsed >= 0 &&
    (mesh.name === "ir_sensor_tx_left" || mesh.name === "ir_sensor_rx_right");
  if (isFlashingIr) return;

  const mats = [mesh.material];
  const xEntry = xrayEntries.find((e) => e.mesh === mesh);
  if (xEntry) {
    mats.push(xEntry.origMat, xEntry.ghostMat);
  }
  for (const m of new Set(mats)) {
    if (!m || !("emissive" in m) || !m.userData) continue;
    if (typeof m.userData.baseEmissiveHex === "number") {
      m.emissive.setHex(m.userData.baseEmissiveHex);
      m.emissiveIntensity = m.userData.baseEmissiveIntensity ?? 0;
    }
  }
}

function applyHighlightToMesh(mesh) {
  if (!mesh || !mesh.material || !("emissive" in mesh.material)) return;
  const isTablet = mesh.name === "ordering_tablet_screen";
  mesh.material.emissive.setHex(isTablet ? 0x93c5fd : 0x38bdf8);
  mesh.material.emissiveIntensity = isTablet ? 0.8 : 0.35;
}

function setSelectedPart(mesh) {
  if (selectedMesh && selectedMesh !== mesh) {
    restoreMeshEmissive(selectedMesh);
  }
  selectedMesh = mesh || null;

  if (!selectedMesh) {
    inspectBadge.hidden = true;
    return;
  }

  applyHighlightToMesh(selectedMesh);
  const cat = getPartCategory(selectedMesh.name);
  inspectPartName.textContent = selectedMesh.name;
  inspectPartCat.textContent = cat;
  inspectPartCat.dataset.cat = cat;
  inspectBadge.hidden = false;
}

function syncRearServiceVisuals() {
  const outerOn = chkOuterPanels.checked;
  const rearSvcOn = chkRearService.checked;
  const svcObj = partMap.get("rear_service_panel");
  if (svcObj) svcObj.visible = outerOn && rearSvcOn;

  // Ghost electronics_mount_plate when rear_service_panel is hidden so users can
  // actually see all 6 forward-facing modules from behind the cabinet (-Z).
  if (mountPlateMat) {
    const ghosted = !rearSvcOn;
    mountPlateMat.transparent = ghosted;
    mountPlateMat.opacity = ghosted ? 0.16 : 1.0;
    mountPlateMat.depthWrite = !ghosted;
    mountPlateMat.needsUpdate = true;
  }
}

function syncXRayVisuals() {
  const xrayOn = chkXrayCabinet.checked;
  for (const entry of xrayEntries) {
    if (xrayOn) {
      entry.mesh.material = entry.ghostMat;
      entry.mesh.castShadow = false;
      entry.mesh.renderOrder = 8;
    } else {
      entry.mesh.material = entry.origMat;
      entry.mesh.castShadow = true;
      entry.mesh.renderOrder = 0;
    }
    if (entry.mesh === selectedMesh) {
      applyHighlightToMesh(entry.mesh);
    } else {
      restoreMeshEmissive(entry.mesh);
    }
  }
}

function applyAllVisibility() {
  setGroupVisibility(PART_GROUPS.outerPanels, chkOuterPanels.checked);
  setGroupVisibility(PART_GROUPS.frontDoor, chkFrontDoor.checked);
  setGroupVisibility(PART_GROUPS.orderingTablet, chkOrderingTablet.checked);
  setGroupVisibility(PART_GROUPS.shelfCoils, chkShelfCoils.checked);
  setGroupVisibility(PART_GROUPS.dropChute, chkDropChute.checked);
  setGroupVisibility(PART_GROUPS.irSensors, chkIrSensors.checked);
  for (const [key, nodeName] of Object.entries(PART_GROUPS.elecModules)) {
    const obj = partMap.get(nodeName);
    if (obj) obj.visible = elecCheckboxes[key].checked;
  }
  if (!chkIrSensors.checked) irBeamGroup.visible = false;
  updateMasterElecState();
  syncRearServiceVisuals();
  syncXRayVisuals();
}

// ---------------------------------------------------------------------------
// Procedural Snack / Beverage Can Builder & Vend Simulation
// ---------------------------------------------------------------------------
function createVendItem(slotIdx) {
  const group = new THREE.Group();
  const color = CAN_COLORS[(slotIdx - 1) % CAN_COLORS.length];

  const bodyGeo = new THREE.CylinderGeometry(0.024, 0.024, 0.092, 24);
  const rimGeo = new THREE.CylinderGeometry(0.0225, 0.024, 0.006, 24);

  const bodyMat = new THREE.MeshStandardMaterial({
    color,
    metalness: 0.48,
    roughness: 0.28,
    transparent: true,
    opacity: 1.0,
  });
  const rimMat = new THREE.MeshStandardMaterial({
    color: 0xdce3ec,
    metalness: 0.85,
    roughness: 0.22,
    transparent: true,
    opacity: 1.0,
  });

  const body = new THREE.Mesh(bodyGeo, bodyMat);
  body.castShadow = true;
  body.receiveShadow = true;

  const topRim = new THREE.Mesh(rimGeo, rimMat);
  topRim.position.y = 0.049;
  topRim.castShadow = true;

  const botRim = new THREE.Mesh(rimGeo, rimMat);
  botRim.rotation.x = Math.PI;
  botRim.position.y = -0.049;
  botRim.castShadow = true;

  // Inner wrapper aligned horizontally along Z axis (fitting cleanly inside coil loop)
  const canMesh = new THREE.Group();
  canMesh.rotation.x = Math.PI / 2;
  canMesh.add(body, topRim, botRim);
  group.add(canMesh);

  return {
    group,
    materials: [bodyMat, rimMat],
    geometries: [bodyGeo, rimGeo],
  };
}

function disposeVendItem(vend) {
  scene.remove(vend.group);
  for (const g of vend.geometries) g.dispose();
  for (const m of vend.materials) m.dispose();
}

function setIrSensorIdle() {
  for (const mat of irSensorMats) {
    if ("emissive" in mat) {
      mat.emissive.setHex(0x000000);
      mat.emissiveIntensity = 0;
    }
  }
  irPointLight.intensity = 0;
  irBeamGroup.visible = false;
  if (
    selectedMesh &&
    (selectedMesh.name === "ir_sensor_tx_left" ||
      selectedMesh.name === "ir_sensor_rx_right")
  ) {
    applyHighlightToMesh(selectedMesh);
  }
}

function triggerIrFlash() {
  irFlashElapsed = 0;
}

function updateIrFlash(dt) {
  if (irFlashElapsed < 0) return;
  irFlashElapsed += dt;
  if (irFlashElapsed >= IR_TOTAL_DUR_S) {
    irFlashElapsed = -1;
    setIrSensorIdle();
    return;
  }

  const isRed = irFlashElapsed < IR_RED_DUR_S;
  const phaseT = isRed
    ? irFlashElapsed / IR_RED_DUR_S
    : (irFlashElapsed - IR_RED_DUR_S) / IR_GREEN_DUR_S;
  const pulse = isRed
    ? 0.65 + 0.35 * Math.sin(phaseT * Math.PI)
    : Math.max(0, 1.0 - Math.pow(phaseT, 1.4));
  const hex = isRed ? 0xff2a4b : 0x10b981;

  for (const mat of irSensorMats) {
    if ("emissive" in mat) {
      mat.emissive.setHex(hex);
      mat.emissiveIntensity = 1.6 * pulse;
    }
  }
  irLedMat.color.setHex(hex);
  irLedMat.opacity = 0.95 * pulse;
  irBeamMat.color.setHex(hex);
  irBeamMat.opacity = (isRed ? 0.78 : 0.48) * pulse;
  irPointLight.color.setHex(hex);
  irPointLight.intensity = 1.6 * pulse;
  irBeamGroup.visible = chkIrSensors.checked;
}

function updateFlapSwing(dt) {
  if (flapSwingElapsed < 0) return;
  flapSwingElapsed += dt;
  if (flapSwingElapsed >= FLAP_SWING_DUR_S) {
    flapSwingElapsed = -1;
    flapPivot.rotation.x = 0;
    return;
  }
  const p = flapSwingElapsed / FLAP_SWING_DUR_S;
  // Negative X rotation swings the lower edge of chute_push_flap outward (+Z)
  flapPivot.rotation.x =
    -Math.sin(Math.PI * p) * THREE.MathUtils.degToRad(FLAP_SWING_MAX_DEG);
}

function triggerVend(code) {
  const entry = coilPivots.get(code);
  if (!entry) return;

  const slotIdx = Number(code.slice(1));
  const row = Math.floor((slotIdx - 1) / 5);
  const col = (slotIdx - 1) % 5;

  const existing = activeSpins.get(code);
  const startRot = existing ? existing.pivot.rotation.z : entry.rotation.z;
  const targetRot =
    (existing ? existing.targetRot : entry.rotation.z) - Math.PI * 2;
  activeSpins.set(code, {
    pivot: entry,
    startRot,
    targetRot,
    elapsed: 0,
    duration: VEND_DURATION_S,
  });

  // Spawn procedural snack/beverage can at the selected coil's front tip
  const item = createVendItem(slotIdx);
  const startX = LANE_XS_GLB[col];
  const startY = SHELF_YS_GLB[row] - 0.005;
  const startZ = 0.218;
  item.group.position.set(startX, startY, startZ);
  scene.add(item.group);

  activeVends.push({
    code,
    group: item.group,
    materials: item.materials,
    geometries: item.geometries,
    startX,
    startY,
    startZ,
    dropDur: 0.38 + (2 - row) * 0.09,
    elapsed: 0,
    irTriggered: false,
    flapTriggered: false,
  });

  drawTabletUI({ activeCode: code, statusLabel: `DISPENSING ${code}` });
  showStatus(`Dispensing ${code} (360°)…`, { autoHideMs: 0 });
}

function updateActiveVends(dt) {
  for (let i = activeVends.length - 1; i >= 0; i -= 1) {
    const v = activeVends[i];
    v.elapsed += dt;

    const p1End = VEND_DURATION_S;
    const p2End = p1End + v.dropDur;
    const p3End = p2End + CHUTE_ROLL_DUR_S;

    if (v.elapsed < p1End) {
      // Phase 1: Slide forward as coil turns 360° over the 15 mm retainer lip
      const u = v.elapsed / p1End;
      const e = easeInOutCubic(u);
      v.group.position.x = v.startX;
      v.group.position.z = v.startZ + (0.315 - v.startZ) * e;
      const lipHop = Math.sin(u * Math.PI) * 0.006;
      v.group.position.y = v.startY + lipHop;
      v.group.rotation.x = Math.pow(u, 2.2) * 0.38;
      v.group.rotation.z = u * 0.12;
    } else if (v.elapsed < p2End) {
      // Phase 2: Gravity drop down front shaft, deflected by anti-theft baffle to IR throat
      const u = (v.elapsed - p1End) / v.dropDur;
      const prevY = v.group.position.y;
      const dropY = v.startY + 0.002 + (0.455 - (v.startY + 0.002)) * (u * u);
      const deflectT = Math.max(0, Math.min(1, (u - 0.32) / 0.68));
      v.group.position.x = v.startX;
      v.group.position.y = dropY;
      v.group.position.z = 0.315 + (IR_BEAM_Z - 0.315) * (deflectT * deflectT);
      v.group.rotation.x = 0.38 + u * 2.1;
      v.group.rotation.z = 0.12 * (1 - u);

      // Flash IR break-beam sensor as item crosses Z_cad = 520 mm (Y_glb = 0.545 m)
      if (!v.irTriggered && prevY >= IR_BEAM_Y && dropY <= IR_BEAM_Y) {
        v.irTriggered = true;
        triggerIrFlash();
        showStatus(`${v.code} · IR Beam Triggered`, { autoHideMs: 0 });
      }
    } else if (v.elapsed < p3End) {
      // Fallback IR check if drop frame skipped past Y=0.545
      if (!v.irTriggered) {
        v.irTriggered = true;
        triggerIrFlash();
      }
      // Phase 3: Roll down sloped chute_bin floor, swing push flap outward, fade out
      const u = (v.elapsed - p2End) / CHUTE_ROLL_DUR_S;
      const rollE = 1 - Math.pow(1 - u, 2.2);
      v.group.position.x = v.startX;
      v.group.position.y = 0.455 + (0.388 - 0.455) * rollE;
      v.group.position.z = IR_BEAM_Z + (0.348 - IR_BEAM_Z) * rollE;
      v.group.rotation.x = 2.48 + u * 3.1;

      if (!v.flapTriggered && u >= 0.22) {
        v.flapTriggered = true;
        flapSwingElapsed = 0;
      }

      if (u >= 0.55) {
        const fade = 1.0 - (u - 0.55) / 0.45;
        for (const m of v.materials) {
          m.opacity = Math.max(0, fade);
        }
      }
    } else {
      disposeVendItem(v);
      activeVends.splice(i, 1);
      if (activeVends.length === 0) {
        drawTabletUI({
          activeCode: selectCoil.value,
          statusLabel: "READY · TAP TO ORDER",
        });
        showStatus(`${v.code} Vend Complete — Ready`, {
          isDone: true,
          autoHideMs: 2800,
        });
      }
    }
  }
}

// ---------------------------------------------------------------------------
// Canvas Tap / Click Raycasting (disambiguated from OrbitControls drag)
// ---------------------------------------------------------------------------
function slotFromTabletUV(uv) {
  if (!uv) return null;
  const cx = uv.x * TAB_CW;
  const cy = (1 - uv.y) * TAB_CH;
  if (
    cx < TAB_GRID_X0 ||
    cx > TAB_GRID_X0 + TAB_GRID_W ||
    cy < TAB_GRID_Y0 ||
    cy > TAB_GRID_Y0 + TAB_GRID_H
  ) {
    return null;
  }
  const colW = (TAB_GRID_W + TAB_GAP) / 5;
  const rowH = (TAB_GRID_H + TAB_GAP) / 3;
  const col = Math.max(0, Math.min(4, Math.floor((cx - TAB_GRID_X0) / colW)));
  const row = Math.max(0, Math.min(2, Math.floor((cy - TAB_GRID_Y0) / rowH)));
  return `M${String(row * 5 + col + 1).padStart(2, "0")}`;
}

function handleCanvasTap(e) {
  if (!modelLoaded) return;
  const rect = canvas.getBoundingClientRect();
  pointerNDC.x = ((e.clientX - rect.left) / Math.max(1, rect.width)) * 2 - 1;
  pointerNDC.y = -((e.clientY - rect.top) / Math.max(1, rect.height)) * 2 + 1;

  raycaster.setFromCamera(pointerNDC, camera);
  const visibleMeshes = cadMeshes.filter((m) => m.visible);
  const hits = raycaster.intersectObjects(visibleMeshes, false);

  if (hits.length === 0) {
    setSelectedPart(null);
    return;
  }

  let pick = hits[0];
  // Second tap on same glass/X-Ray/selected panel drills through to interior part behind it
  if (
    hits.length > 1 &&
    pick.object === selectedMesh &&
    (pick.object.name === "door_window_pane" ||
      (chkXrayCabinet.checked && xraySet.has(pick.object.name)))
  ) {
    pick = hits[1];
  }

  const hitObj = pick.object;
  setSelectedPart(hitObj);

  if (
    hitObj.name === "ordering_tablet_screen" ||
    hitObj.name === "tablet_bezel_pocket"
  ) {
    const tappedSlot =
      hitObj.name === "ordering_tablet_screen" ? slotFromTabletUV(pick.uv) : null;
    focusCameraOnTablet();
    openTabletModal(tappedSlot);
  }
}

canvas.addEventListener("pointerdown", (e) => {
  if (!e.isPrimary) {
    multiTouchActive = true;
    tapState = null;
    return;
  }
  multiTouchActive = false;
  tapState = {
    x: e.clientX,
    y: e.clientY,
    t: performance.now(),
    id: e.pointerId,
  };
});

canvas.addEventListener("pointerup", (e) => {
  if (multiTouchActive || !tapState || e.pointerId !== tapState.id) {
    tapState = null;
    return;
  }
  const dx = e.clientX - tapState.x;
  const dy = e.clientY - tapState.y;
  const dt = performance.now() - tapState.t;
  tapState = null;
  if (dx * dx + dy * dy <= 36 && dt <= 450) {
    handleCanvasTap(e);
  }
});

canvas.addEventListener("pointercancel", () => {
  tapState = null;
  multiTouchActive = false;
});

// ---------------------------------------------------------------------------
// Load GLB Model & Build Hinge / Flap / Coil Pivots, X-Ray & Explode Targets
// ---------------------------------------------------------------------------
const loader = new GLTFLoader();

loader.load(
  GLB_URL,
  (gltf) => {
    const root = gltf.scene;
    scene.add(root);
    root.updateMatrixWorld(true);

    // Index all named objects and clone per-mesh materials for clean highlights
    root.traverse((obj) => {
      if (obj.name) partMap.set(obj.name, obj);
      if (!obj.isMesh) return;
      cadMeshes.push(obj);

      if (obj.material && !Array.isArray(obj.material)) {
        obj.material = obj.material.clone();
      }

      if (obj.name === "door_window_pane") {
        const mats = Array.isArray(obj.material) ? obj.material : [obj.material];
        for (const m of mats) {
          m.transparent = true;
          m.opacity = 0.2;
          m.depthWrite = false;
          m.side = THREE.DoubleSide;
          m.needsUpdate = true;
          rememberBaseEmissive(m);
        }
        obj.castShadow = false;
        obj.receiveShadow = false;
        obj.renderOrder = 10;
      } else {
        obj.castShadow = true;
        obj.receiveShadow = true;
        if (obj.material && !Array.isArray(obj.material)) {
          rememberBaseEmissive(obj.material);
        }
      }

      if (obj.name === "ordering_tablet_screen" && obj.material && !Array.isArray(obj.material)) {
        applyTabletPlanarUVs(obj);
        obj.material.color.setHex(0xffffff);
        obj.material.map = tabletTexture;
        obj.material.emissiveMap = tabletTexture;
        obj.material.emissive.setHex(0xffffff);
        obj.material.emissiveIntensity = 0.52;
        obj.material.roughness = 0.18;
        obj.material.metalness = 0.06;
        obj.material.needsUpdate = true;
        rememberBaseEmissive(obj.material);
      }

      if (obj.name === "electronics_mount_plate" && obj.material && !Array.isArray(obj.material)) {
        mountPlateMat = obj.material;
      }

      if (xraySet.has(obj.name) && obj.material && !Array.isArray(obj.material)) {
        const origMat = obj.material;
        const ghostMat = origMat.clone();
        ghostMat.transparent = true;
        ghostMat.opacity = 0.18;
        ghostMat.depthWrite = false;
        ghostMat.side = THREE.DoubleSide;
        ghostMat.needsUpdate = true;
        rememberBaseEmissive(ghostMat);
        xrayEntries.push({ mesh: obj, origMat, ghostMat });
      }

      if (
        (obj.name === "ir_sensor_tx_left" || obj.name === "ir_sensor_rx_right") &&
        obj.material &&
        !Array.isArray(obj.material)
      ) {
        irSensorMats.push(obj.material);
      }
    });

    // 1. Attach chute_push_flap to its own horizontal hinge pivot FIRST
    scene.add(flapPivot);
    flapPivot.updateMatrixWorld(true);
    const flapMesh = partMap.get("chute_push_flap");
    if (flapMesh) flapPivot.attach(flapMesh);

    // 2. Attach front door assembly + nested flapPivot to left-side hinge pivot
    scene.add(doorPivot);
    doorPivot.updateMatrixWorld(true);
    for (const partName of DOOR_ATTACH_PARTS) {
      const mesh = partMap.get(partName);
      if (mesh) doorPivot.attach(mesh);
    }
    doorPivot.attach(flapPivot);

    // 3. Create 15 coil spin pivots (M01..M15) centered on each spiral axis
    for (let i = 1; i <= 15; i += 1) {
      const code = `M${String(i).padStart(2, "0")}`;
      const mesh = partMap.get(`spiral_coil_${code}`);
      if (!mesh) continue;
      const row = Math.floor((i - 1) / 5);
      const col = (i - 1) % 5;
      const pivot = new THREE.Group();
      pivot.name = `coil_pivot_${code}`;
      pivot.position.set(LANE_XS_GLB[col], SHELF_YS_GLB[row], 0.0);
      scene.add(pivot);
      pivot.updateMatrixWorld(true);
      pivot.attach(mesh);
      coilPivots.set(code, pivot);
    }

    // 4. Register exploded-view displacement targets (0%..100%)
    const explodeSpecs = [
      { obj: doorPivot, offset: [0, 0, 0.55] },
      { obj: partMap.get("side_panel_left"), offset: [-0.46, 0, 0] },
      { obj: partMap.get("side_panel_right"), offset: [0.52, 0, 0] },
      { obj: partMap.get("top_panel"), offset: [0, 0.36, 0] },
      { obj: partMap.get("rear_panel"), offset: [0, 0, -0.4] },
      { obj: partMap.get("rear_service_panel"), offset: [0, 0, -0.58] },
      ...Object.values(PART_GROUPS.elecModules).map((name) => ({
        obj: partMap.get(name),
        offset: [0.22, 0, 0.2],
      })),
    ];
    for (const spec of explodeSpecs) {
      if (!spec.obj) continue;
      explodeTargets.push({
        obj: spec.obj,
        basePos: spec.obj.position.clone(),
        offset: new THREE.Vector3(...spec.offset),
      });
    }

    modelLoaded = true;
    applyAllVisibility();
    progressFill.style.width = "100%";
    loadingOverlay.classList.add("is-hidden");
    showStatus("Ready · Tap any part to inspect", { isDone: true, autoHideMs: 2800 });
  },
  (xhr) => {
    if (xhr.lengthComputable && xhr.total > 0) {
      const pct = Math.min(99, Math.round((xhr.loaded / xhr.total) * 100));
      const loadedMb = (xhr.loaded / (1024 * 1024)).toFixed(2);
      const totalMb = (xhr.total / (1024 * 1024)).toFixed(2);
      progressFill.style.width = `${Math.max(8, pct)}%`;
      loadingDetail.textContent = `Downloading vending_machine_v2.glb (${loadedMb} / ${totalMb} MB · ${pct}%)`;
    } else {
      const loadedMb = (xhr.loaded / (1024 * 1024)).toFixed(2);
      loadingDetail.textContent = `Downloading vending_machine_v2.glb (${loadedMb} MB)…`;
    }
  },
  (err) => {
    console.error("Failed to load GLB:", err);
    loadingCard.classList.add("is-error");
    loadingTitle.textContent = "Could not load 3D model";
    loadingDetail.textContent =
      window.location.protocol === "file:"
        ? "Browsers block loading .glb files over file://. Serve this folder via HTTP (e.g. GitHub Pages or python -m http.server)."
        : "Make sure vending_machine_v2.glb sits next to index.html and reload the page.";
  }
);

// ---------------------------------------------------------------------------
// UI Event Bindings
// ---------------------------------------------------------------------------
panelToggle.addEventListener("click", () => {
  const collapsed = controlPanel.classList.toggle("is-collapsed");
  panelToggle.setAttribute("aria-expanded", String(!collapsed));
});

btnInspectClose.addEventListener("click", () => {
  setSelectedPart(null);
});

btnTabletClose.addEventListener("click", closeTabletModal);

btnOpenKeypad.addEventListener("click", () => {
  if (!modelLoaded) return;
  openTabletModal(selectCoil.value);
});

selectCoil.addEventListener("change", () => {
  const code = selectCoil.value;
  syncKeypadActive(code);
  drawTabletUI({ activeCode: code, statusLabel: "READY · TAP TO ORDER" });
});

for (const btn of presetButtons) {
  btn.addEventListener("click", () => {
    applyCameraPreset(btn.dataset.preset);
  });
}

btnDoorToggle.addEventListener("click", () => {
  const nextDeg = targetDoorDeg > 5 ? 0 : DOOR_MAX_DEG;
  setDoorTarget(nextDeg, { announce: true });
});

sliderDoorAngle.addEventListener("input", () => {
  setDoorTarget(Number(sliderDoorAngle.value));
});

sliderExplode.addEventListener("input", () => {
  setExplodeTarget(Number(sliderExplode.value));
});

chkXrayCabinet.addEventListener("change", () => {
  syncXRayVisuals();
  showStatus(
    chkXrayCabinet.checked ? "X-Ray Cabinet On (18%)" : "X-Ray Cabinet Off"
  );
});

chkShowDimensions.addEventListener("change", () => {
  dimensionGroup.visible = chkShowDimensions.checked;
  showStatus(
    chkShowDimensions.checked
      ? "Dimensions: 900 × 850 × 1950 mm (1975 w/ feet)"
      : "Dimensions Hidden"
  );
});

chkRearService.addEventListener("change", () => {
  syncRearServiceVisuals();
  showStatus(
    chkRearService.checked
      ? "Rear Service Panel Shown"
      : "Rear Hatch Open · Plate Ghosted"
  );
});

btnVend.addEventListener("click", () => {
  if (!modelLoaded) return;
  triggerVend(selectCoil.value);
});

chkOuterPanels.addEventListener("change", applyAllVisibility);
chkFrontDoor.addEventListener("change", applyAllVisibility);
chkOrderingTablet.addEventListener("change", applyAllVisibility);
chkShelfCoils.addEventListener("change", applyAllVisibility);
chkDropChute.addEventListener("change", applyAllVisibility);
chkIrSensors.addEventListener("change", applyAllVisibility);

chkElecAll.addEventListener("change", () => {
  const on = chkElecAll.checked;
  for (const el of Object.values(elecCheckboxes)) {
    el.checked = on;
  }
  applyAllVisibility();
});

for (const el of Object.values(elecCheckboxes)) {
  el.addEventListener("change", applyAllVisibility);
}

btnShowAll.addEventListener("click", () => {
  chkOuterPanels.checked = true;
  chkFrontDoor.checked = true;
  chkOrderingTablet.checked = true;
  chkShelfCoils.checked = true;
  chkDropChute.checked = true;
  chkIrSensors.checked = true;
  chkRearService.checked = true;
  chkXrayCabinet.checked = false;
  chkShowDimensions.checked = false;
  dimensionGroup.visible = false;
  setExplodeTarget(0);
  setSelectedPart(null);
  closeTabletModal();
  for (const el of Object.values(elecCheckboxes)) {
    el.checked = true;
  }
  applyAllVisibility();
  showStatus("All parts visible", { isDone: true });
});

window.addEventListener("resize", () => {
  camera.aspect = window.innerWidth / Math.max(1, window.innerHeight);
  camera.updateProjectionMatrix();
  renderer.setSize(window.innerWidth, window.innerHeight);
});

// ---------------------------------------------------------------------------
// Animation Loop
// ---------------------------------------------------------------------------
function easeInOutCubic(t) {
  return t < 0.5 ? 4 * t * t * t : 1 - Math.pow(-2 * t + 2, 3) / 2;
}

const clock = new THREE.Clock();

function animate() {
  requestAnimationFrame(animate);
  const dt = Math.min(clock.getDelta(), 0.05);

  // Smoothly damp hinged front door (negative Y rotation swings outward to +Z/-X)
  if (Math.abs(targetDoorDeg - currentDoorDeg) > 0.02) {
    currentDoorDeg = THREE.MathUtils.damp(currentDoorDeg, targetDoorDeg, 6.5, dt);
    if (Math.abs(targetDoorDeg - currentDoorDeg) <= 0.02) {
      currentDoorDeg = targetDoorDeg;
    }
    doorPivot.rotation.y = -THREE.MathUtils.degToRad(currentDoorDeg);
  }

  // Smoothly damp exploded view offsets (0%..100%)
  if (Math.abs(targetExplode - currentExplode) > 0.0005) {
    currentExplode = THREE.MathUtils.damp(currentExplode, targetExplode, 7.0, dt);
    if (Math.abs(targetExplode - currentExplode) <= 0.0005) {
      currentExplode = targetExplode;
    }
    for (const item of explodeTargets) {
      item.obj.position.set(
        item.basePos.x + item.offset.x * currentExplode,
        item.basePos.y + item.offset.y * currentExplode,
        item.basePos.z + item.offset.z * currentExplode
      );
    }
  }

  // Advance active 360° coil vend spins (negative Z screws helix forward toward +Z)
  for (const [code, spin] of activeSpins.entries()) {
    spin.elapsed += dt;
    const t = Math.min(1, spin.elapsed / spin.duration);
    const e = easeInOutCubic(t);
    spin.pivot.rotation.z = spin.startRot + (spin.targetRot - spin.startRot) * e;
    if (t >= 1) {
      spin.pivot.rotation.z = spin.targetRot % (Math.PI * 2);
      activeSpins.delete(code);
    }
  }

  // Advance procedural item drops, IR sensor flashes, and push-flap swings
  updateActiveVends(dt);
  updateIrFlash(dt);
  updateFlapSwing(dt);

  // Camera preset glide
  if (camTween) {
    camTween.elapsed += dt;
    const t = Math.min(1, camTween.elapsed / camTween.duration);
    const e = easeInOutCubic(t);
    camera.position.lerpVectors(camTween.startPos, camTween.endPos, e);
    controls.target.lerpVectors(camTween.startTarget, camTween.endTarget, e);
    if (t >= 1) camTween = null;
  }

  controls.update();
  renderer.render(scene, camera);
}

animate();
