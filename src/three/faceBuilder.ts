import * as THREE from 'three';

export interface ShadowFaceRig {
  root: THREE.Group;
  headGroup: THREE.Group;
  jawGroup: THREE.Group;
  leftEye: THREE.Mesh;
  rightEye: THREE.Mesh;
  voiceBar: THREE.Mesh;
  innerCore: THREE.Mesh;
  outerRing: THREE.Mesh;
  innerRing: THREE.Mesh;
  haloNodes: THREE.InstancedMesh;
  eyeMaterial: THREE.MeshStandardMaterial;
  coreMaterial: THREE.MeshBasicMaterial;
  ringGlowMaterial: THREE.MeshStandardMaterial;
  nodeBasePositions: Float32Array;
  nodeCount: number;
  dispose: () => void;
}

function createMicroPanelTexture(maxAnisotropy: number): THREE.CanvasTexture {
  const canvas = document.createElement('canvas');
  canvas.width = 256;
  canvas.height = 256;
  const ctx = canvas.getContext('2d');

  if (ctx) {
    ctx.fillStyle = '#14141b';
    ctx.fillRect(0, 0, 256, 256);

    // Brushed metallic grain
    ctx.strokeStyle = 'rgba(255, 255, 255, 0.035)';
    ctx.lineWidth = 1;
    for (let y = 0; y < 256; y += 4) {
      ctx.beginPath();
      ctx.moveTo(0, y);
      ctx.lineTo(256, y);
      ctx.stroke();
    }

    // Precision panel seams
    ctx.strokeStyle = 'rgba(220, 38, 38, 0.14)';
    ctx.lineWidth = 1.25;
    ctx.strokeRect(16, 16, 224, 224);
    ctx.beginPath();
    ctx.moveTo(16, 128);
    ctx.lineTo(240, 128);
    ctx.moveTo(128, 16);
    ctx.lineTo(128, 240);
    ctx.stroke();
  }

  const texture = new THREE.CanvasTexture(canvas);
  texture.colorSpace = THREE.SRGBColorSpace;
  texture.wrapS = THREE.RepeatWrapping;
  texture.wrapT = THREE.RepeatWrapping;
  texture.anisotropy = maxAnisotropy;
  return texture;
}

function createBrowGeometry(): THREE.ExtrudeGeometry {
  const shape = new THREE.Shape();
  shape.moveTo(-0.78, 0.05);
  shape.lineTo(-0.42, 0.34);
  shape.lineTo(0, 0.24);
  shape.lineTo(0.42, 0.34);
  shape.lineTo(0.78, 0.05);
  shape.lineTo(0.62, -0.14);
  shape.lineTo(0, -0.04);
  shape.lineTo(-0.62, -0.14);
  shape.closePath();

  const geo = new THREE.ExtrudeGeometry(shape, {
    depth: 0.42,
    bevelEnabled: true,
    bevelThickness: 0.05,
    bevelSize: 0.04,
    bevelSegments: 2,
  });
  geo.center();
  return geo;
}

function createCheekGeometry(mirrorSign: 1 | -1): THREE.ExtrudeGeometry {
  const shape = new THREE.Shape();
  shape.moveTo(0, 0.24);
  shape.lineTo(0.44 * mirrorSign, 0.14);
  shape.lineTo(0.52 * mirrorSign, -0.34);
  shape.lineTo(0.14 * mirrorSign, -0.5);
  shape.lineTo(0, -0.2);
  shape.closePath();

  const geo = new THREE.ExtrudeGeometry(shape, {
    depth: 0.36,
    bevelEnabled: true,
    bevelThickness: 0.04,
    bevelSize: 0.035,
    bevelSegments: 2,
  });
  geo.center();
  return geo;
}

function createJawGeometry(): THREE.ExtrudeGeometry {
  const shape = new THREE.Shape();
  shape.moveTo(-0.56, 0.16);
  shape.lineTo(0.56, 0.16);
  shape.lineTo(0.4, -0.28);
  shape.lineTo(0.16, -0.44);
  shape.lineTo(-0.16, -0.44);
  shape.lineTo(-0.4, -0.28);
  shape.closePath();

  const geo = new THREE.ExtrudeGeometry(shape, {
    depth: 0.46,
    bevelEnabled: true,
    bevelThickness: 0.05,
    bevelSize: 0.04,
    bevelSegments: 2,
  });
  geo.center();
  return geo;
}

function createEyeSlitGeometry(mirrorSign: 1 | -1): THREE.ExtrudeGeometry {
  const shape = new THREE.Shape();
  shape.moveTo(-0.18 * mirrorSign, 0.02);
  shape.lineTo(0.06 * mirrorSign, 0.08);
  shape.lineTo(0.22 * mirrorSign, 0.04);
  shape.lineTo(0.16 * mirrorSign, -0.05);
  shape.lineTo(-0.14 * mirrorSign, -0.04);
  shape.closePath();

  const geo = new THREE.ExtrudeGeometry(shape, {
    depth: 0.08,
    bevelEnabled: true,
    bevelThickness: 0.015,
    bevelSize: 0.01,
    bevelSegments: 1,
  });
  geo.center();
  return geo;
}

export function buildShadowFaceRig(
  maxAnisotropy: number,
  nodeCount: number,
): ShadowFaceRig {
  const root = new THREE.Group();
  const headGroup = new THREE.Group();
  const jawGroup = new THREE.Group();
  root.add(headGroup);

  const panelTexture = createMicroPanelTexture(maxAnisotropy);

  // Materials with distinct roughness/metalness contrast
  const armorDarkMaterial = new THREE.MeshPhysicalMaterial({
    color: 0xffffff,
    map: panelTexture,
    metalness: 0.85,
    roughness: 0.28,
    clearcoat: 0.6,
    clearcoatRoughness: 0.2,
  });

  const armorMatteMaterial = new THREE.MeshStandardMaterial({
    color: 0x0d0d13,
    metalness: 0.55,
    roughness: 0.52,
  });

  const crimsonTrimMaterial = new THREE.MeshStandardMaterial({
    color: 0x7f1d1d,
    emissive: new THREE.Color(0x450a0a),
    emissiveIntensity: 0.6,
    metalness: 0.72,
    roughness: 0.26,
  });

  const eyeMaterial = new THREE.MeshStandardMaterial({
    color: 0xdc2626,
    emissive: new THREE.Color(0xff1e2d),
    emissiveIntensity: 1.05,
    roughness: 0.12,
    metalness: 0.1,
    toneMapped: false,
  });

  const coreMaterial = new THREE.MeshBasicMaterial({
    color: 0xb91c1c,
    wireframe: true,
    transparent: true,
    opacity: 0.28,
  });

  const ringDarkMaterial = new THREE.MeshStandardMaterial({
    color: 0x1c1c24,
    metalness: 0.9,
    roughness: 0.22,
  });

  const ringGlowMaterial = new THREE.MeshStandardMaterial({
    color: 0xdc2626,
    emissive: new THREE.Color(0xdc2626),
    emissiveIntensity: 0.95,
    roughness: 0.25,
    metalness: 0.4,
    toneMapped: false,
  });

  // 1. Primary cranial dome
  const craniumGeo = new THREE.IcosahedronGeometry(0.82, 2);
  craniumGeo.scale(0.86, 1.06, 0.92);
  const craniumMesh = new THREE.Mesh(craniumGeo, armorDarkMaterial);
  craniumMesh.position.set(0, 0.18, -0.06);
  headGroup.add(craniumMesh);

  // 2. Inner neural lattice core
  const innerCoreGeo = new THREE.IcosahedronGeometry(0.58, 1);
  const innerCore = new THREE.Mesh(innerCoreGeo, coreMaterial);
  innerCore.position.set(0, 0.12, 0.04);
  headGroup.add(innerCore);

  // 2b. Sleek sculpted inner faceplate & nasal bridge (removes hollow center)
  const noseBridgeGeo = new THREE.CylinderGeometry(0.06, 0.12, 0.62, 6);
  const noseBridge = new THREE.Mesh(noseBridgeGeo, armorDarkMaterial);
  noseBridge.position.set(0, 0.06, 0.64);
  noseBridge.rotation.x = -0.14;
  headGroup.add(noseBridge);

  // 3. Sculpted brow visor plate
  const browGeo = createBrowGeometry();
  const browMesh = new THREE.Mesh(browGeo, armorMatteMaterial);
  browMesh.position.set(0, 0.44, 0.54);
  browMesh.rotation.x = 0.2;
  headGroup.add(browMesh);

  // 4. Crimson crown crest fin
  const crestGeo = new THREE.BoxGeometry(0.06, 0.34, 0.62);
  const crestMesh = new THREE.Mesh(crestGeo, crimsonTrimMaterial);
  crestMesh.position.set(0, 0.84, 0.02);
  crestMesh.rotation.x = -0.16;
  headGroup.add(crestMesh);

  // 5 & 6. Left & right cheekbone armor plates
  const leftCheekGeo = createCheekGeometry(-1);
  const leftCheek = new THREE.Mesh(leftCheekGeo, armorDarkMaterial);
  leftCheek.position.set(-0.42, -0.08, 0.48);
  leftCheek.rotation.y = -0.4;
  headGroup.add(leftCheek);

  const rightCheekGeo = createCheekGeometry(1);
  const rightCheek = new THREE.Mesh(rightCheekGeo, armorDarkMaterial);
  rightCheek.position.set(0.42, -0.08, 0.48);
  rightCheek.rotation.y = 0.4;
  headGroup.add(rightCheek);

  // 7 & 8. Glowing crimson eyes
  const leftEyeGeo = createEyeSlitGeometry(-1);
  const leftEye = new THREE.Mesh(leftEyeGeo, eyeMaterial);
  leftEye.position.set(-0.27, 0.15, 0.72);
  leftEye.rotation.y = -0.18;
  headGroup.add(leftEye);

  const rightEyeGeo = createEyeSlitGeometry(1);
  const rightEye = new THREE.Mesh(rightEyeGeo, eyeMaterial);
  rightEye.position.set(0.27, 0.15, 0.72);
  rightEye.rotation.y = 0.18;
  headGroup.add(rightEye);

  // 9. Articulated mandible / jaw plate
  const jawGeo = createJawGeometry();
  const jawMesh = new THREE.Mesh(jawGeo, armorMatteMaterial);
  jawMesh.position.set(0, -0.16, 0.06);
  jawGroup.position.set(0, -0.42, 0.44);
  jawGroup.add(jawMesh);

  // 10. Vocal resonator bar inside mandible seam
  const voiceBarGeo = new THREE.BoxGeometry(0.32, 0.032, 0.06);
  const voiceBar = new THREE.Mesh(voiceBarGeo, eyeMaterial);
  voiceBar.position.set(0, 0.06, 0.25);
  jawGroup.add(voiceBar);
  headGroup.add(jawGroup);

  // 11 & 12. Concentric orbital HUD rings
  const outerRingGeo = new THREE.TorusGeometry(1.38, 0.022, 10, 64);
  const outerRing = new THREE.Mesh(outerRingGeo, ringDarkMaterial);
  outerRing.rotation.x = Math.PI * 0.42;
  root.add(outerRing);

  const innerRingGeo = new THREE.TorusGeometry(1.14, 0.012, 8, 56);
  const innerRing = new THREE.Mesh(innerRingGeo, ringGlowMaterial);
  innerRing.rotation.y = Math.PI * 0.18;
  innerRing.rotation.x = -Math.PI * 0.34;
  root.add(innerRing);

  // Orbital instanced telemetry nodes (low draw call count for 6GB RAM)
  const nodeGeo = new THREE.OctahedronGeometry(0.025, 0);
  const nodeMat = new THREE.MeshStandardMaterial({
    color: 0xdc2626,
    emissive: new THREE.Color(0xb91c1c),
    emissiveIntensity: 0.9,
    roughness: 0.3,
    metalness: 0.5,
    toneMapped: false,
  });
  const haloNodes = new THREE.InstancedMesh(nodeGeo, nodeMat, nodeCount);
  haloNodes.frustumCulled = false;

  const nodeBasePositions = new Float32Array(nodeCount * 3);
  const dummy = new THREE.Object3D();
  for (let i = 0; i < nodeCount; i++) {
    const theta = (i / nodeCount) * Math.PI * 2;
    const phi = Math.sin(i * 1.7) * 0.55;
    const radius = 1.56 + (i % 3) * 0.14;
    const x = Math.cos(theta) * Math.cos(phi) * radius;
    const y = Math.sin(phi) * 0.95;
    const z = Math.sin(theta) * Math.cos(phi) * radius;

    nodeBasePositions[i * 3] = x;
    nodeBasePositions[i * 3 + 1] = y;
    nodeBasePositions[i * 3 + 2] = z;

    dummy.position.set(x, y, z);
    dummy.scale.setScalar(0.8 + (i % 4) * 0.15);
    dummy.updateMatrix();
    haloNodes.setMatrixAt(i, dummy.matrix);
  }
  haloNodes.instanceMatrix.needsUpdate = true;
  haloNodes.computeBoundingSphere();
  root.add(haloNodes);

  const geometries: THREE.BufferGeometry[] = [
    craniumGeo,
    innerCoreGeo,
    noseBridgeGeo,
    browGeo,
    crestGeo,
    leftCheekGeo,
    rightCheekGeo,
    leftEyeGeo,
    rightEyeGeo,
    jawGeo,
    voiceBarGeo,
    outerRingGeo,
    innerRingGeo,
    nodeGeo,
  ];

  const materials: THREE.Material[] = [
    armorDarkMaterial,
    armorMatteMaterial,
    crimsonTrimMaterial,
    eyeMaterial,
    coreMaterial,
    ringDarkMaterial,
    ringGlowMaterial,
    nodeMat,
  ];

  const dispose = () => {
    geometries.forEach((g) => g.dispose());
    materials.forEach((m) => m.dispose());
    panelTexture.dispose();
  };

  return {
    root,
    headGroup,
    jawGroup,
    leftEye,
    rightEye,
    voiceBar,
    innerCore,
    outerRing,
    innerRing,
    haloNodes,
    eyeMaterial,
    coreMaterial,
    ringGlowMaterial,
    nodeBasePositions,
    nodeCount,
    dispose,
  };
}
