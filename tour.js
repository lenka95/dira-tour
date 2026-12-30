import * as THREE from 'three';
import { Reflector } from 'three/addons/objects/Reflector.js';
import { GLTFLoader } from 'three/addons/loaders/GLTFLoader.js';
const EYE = 1.6, RADIUS = .17, $ = id => document.getElementById(id);
const renderer = new THREE.WebGLRenderer({ antialias: true, powerPreference: 'high-performance' });
renderer.setPixelRatio(Math.min(devicePixelRatio, 1.75)); renderer.toneMapping = THREE.AgXToneMapping; renderer.toneMappingExposure = 1.5;
document.body.prepend(renderer.domElement);
const canvas = renderer.domElement; canvas.tabIndex = 0;
const scene = new THREE.Scene(), camera = new THREE.PerspectiveCamera(70, 1, .05, 200); camera.rotation.order = 'YXZ';
let wide = 86.9; // degrees across the longer side: the 19 mm lens of the Blender camera, so both tours show the same picture
const lens = () => { camera.aspect = innerWidth / innerHeight; camera.fov = 2 * Math.atan(Math.tan(wide * Math.PI / 360) / Math.max(1, camera.aspect)) * 180 / Math.PI; camera.updateProjectionMatrix(); };
const resize = () => { renderer.setSize(innerWidth, innerHeight); lens(); }; addEventListener('resize', resize); resize();

const tex = new THREE.TextureLoader(), total = 5; let done = 0;
const step = p => p.then(v => { $('go').textContent = `טוען… ${Math.round(++done / total * 100)}%`; return v; });
try {
  const [gltf, data, light, sky, path] = await Promise.all([step(new GLTFLoader().loadAsync('dira.glb')), step(fetch('scene.json').then(r => r.json())), step(tex.loadAsync(matchMedia('(pointer: coarse)').matches ? 'lightmap_small.webp' : 'lightmap.webp')), step(tex.loadAsync('sky.webp')), step(fetch('path.json').then(r => r.json()))]);
  light.flipY = false; light.channel = 1; light.colorSpace = THREE.SRGBColorSpace; light.anisotropy = 4;
  sky.colorSpace = THREE.NoColorSpace; sky.generateMipmaps = false; sky.minFilter = THREE.LinearFilter; sky.wrapS = THREE.RepeatWrapping;
  // sky photo, projected exactly as Blender's Environment Texture does it
  const dome = new THREE.Mesh(new THREE.SphereGeometry(100, 48, 24), new THREE.ShaderMaterial({ side: THREE.BackSide, depthWrite: false, uniforms: { t: { value: sky }, r: { value: -170 * Math.PI / 180 } },
    vertexShader: 'varying vec3 d; void main(){ d = position; gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.); }',
    fragmentShader: 'uniform sampler2D t; uniform float r; varying vec3 d; void main(){ vec3 n = normalize(d); vec2 p = vec2(n.x, -n.z); p = mat2(cos(r), sin(r), -sin(r), cos(r)) * p; gl_FragColor = vec4(texture2D(t, vec2(-atan(p.y, p.x) / 6.2831853 + .5, asin(n.y) / 3.14159265 + .5)).rgb, 1.); }' }));
  scene.add(dome);
  // baked light already holds all diffuse light, so the environment only adds reflections
  const noDiffuseIBL = THREE.ShaderChunk.lights_fragment_maps.replace(/(irradiance|iblIrradiance) \+= getIBLIrradiance\([^;]*;/, '');
  if (noDiffuseIBL === THREE.ShaderChunk.lights_fragment_maps) console.warn('three.js shader changed: baked surfaces will look too bright');
  gltf.scene.traverse(o => {
    if (!o.isMesh) return;
    const m = o.material, baked = o.geometry.hasAttribute('uv1');
    for (const k of ['map', 'normalMap', 'roughnessMap']) if (m[k]) m[k].anisotropy = 8;
    if (baked) { m.lightMap = light; m.lightMapIntensity = 4 * Math.PI; m.onBeforeCompile = s => { s.fragmentShader = s.fragmentShader.replace('#include <lights_fragment_maps>', noDiffuseIBL); }; }
    else if (/^glass/i.test(m.name) || /glass/i.test(m.name)) { m.color.set('#eef6f6'); m.transparent = true; m.opacity = .1; m.roughness = .03; m.metalness = 0; m.depthWrite = false; }
    else if (/sheer/i.test(m.name)) { o.renderOrder = 2; o.material = new THREE.ShaderMaterial({ transparent: true, side: THREE.DoubleSide, depthWrite: false, // folds shade by angle, daylight glows through
      vertexShader: 'varying vec3 n; varying float h; void main(){ n = normal; h = position.y; gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.); }',
      fragmentShader: 'varying vec3 n; varying float h; void main(){ vec3 k = normalize(n); float f = .5 + .5 * max(abs(k.z), abs(k.x)) * sign(k.x * k.z + .0001) * min(abs(k.x), abs(k.z)) * 1.6; gl_FragColor = vec4(mix(vec3(.81, .81, .80), vec3(.93, .93, .92), f), .9); }' }); }
    else m.side = THREE.DoubleSide;
  });
  scene.add(gltf.scene);
  const pm = new THREE.PMREMGenerator(renderer);
  scene.environment = pm.fromScene(scene, 0, .05, 150, { position: new THREE.Vector3(8, 1.5, 4.2) }).texture; scene.environmentIntensity = 1; pm.dispose();
  gltf.scene.traverse(o => { if (/^(Aluminium|Black)/.test(o.material?.name)) { o.material.envMap = scene.environment; o.material.envMapIntensity = .2; o.material.needsUpdate = true; } }); // dark parts stay dark, as in Blender

  // real mirrors over the three basins: [x, y, width, faces] in metres, Blender axes
  const px = (x, y) => [(x - 207) * .013, (157 - y) * .013];
  for (const [x, y, w, ry] of [[580, 209, 58, -Math.PI / 2], [535.3, 875, 72, Math.PI], [819.6, 858, 56, -Math.PI / 2]]) {
    const m = new Reflector(new THREE.PlaneGeometry(w * .013, .85), { textureWidth: 1024, textureHeight: 1024, color: 0xc4c8c8, multisample: 4 }), [a, b] = px(x, y);
    m.position.set(a, 1.525, -b); m.rotation.y = ry; scene.add(m);
  }

  // ---- walking ----
  const pos = new THREE.Vector2(); let yaw = 0, pitch = 0, speed = 2.2, syaw = 0, spitch = 0, guide = -1; const vel = new THREE.Vector2();
  const look = v => { pos.set(v[0], v[1]); yaw = Math.atan2(-v[3], v[4]); pitch = 0; syaw = yaw; spitch = 0; vel.set(0, 0); stopGuide(); };
  const hit = (x, y) => data.collision.some(([a, b, c, d]) => Math.hypot(x - Math.max(a, Math.min(x, c)), y - Math.max(b, Math.min(y, d))) < RADIUS);
  const goTo = v => { look(v); if (hit(pos.x, pos.y)) { // nearest free spot when a photo camera stands against furniture
    for (let r = .1; r < 2; r += .1) for (let a = 0; a < 6.28; a += .4) if (!hit(v[0] + r * Math.cos(a), v[1] + r * Math.sin(a))) { pos.set(v[0] + r * Math.cos(a), v[1] + r * Math.sin(a)); return; } } };
  const keys = new Set(), dirs = { KeyW: [0, 1], ArrowUp: [0, 1], KeyS: [0, -1], ArrowDown: [0, -1], KeyA: [-1, 0], ArrowLeft: [-1, 0], KeyD: [1, 0], ArrowRight: [1, 0] };
  addEventListener('keydown', e => { if (e.target.tagName === 'INPUT') return; if (dirs[e.code]) e.preventDefault(); keys.add(e.code); }); addEventListener('keyup', e => keys.delete(e.code)); addEventListener('blur', () => keys.clear());
  const ptr = new Map(); let stick = [0, 0];
  canvas.addEventListener('pointerdown', e => { canvas.focus(); canvas.setPointerCapture(e.pointerId); ptr.set(e.pointerId, { x: e.clientX, y: e.clientY, sx: e.clientX, sy: e.clientY, walk: e.pointerType === 'touch' && e.clientX < innerWidth / 2 }); });
  canvas.addEventListener('pointermove', e => { const p = ptr.get(e.pointerId); if (!p) return;
    if (p.walk) stick = [(e.clientX - p.sx) / 60, (p.sy - e.clientY) / 60].map(v => Math.max(-1, Math.min(1, v)));
    else { stopGuide(); yaw += (e.clientX - p.x) * .0042; pitch = Math.max(-1.2, Math.min(1.2, pitch + (e.clientY - p.y) * .0042)); } p.x = e.clientX; p.y = e.clientY; });
  const up = e => { if (ptr.get(e.pointerId)?.walk) stick = [0, 0]; ptr.delete(e.pointerId); }; canvas.addEventListener('pointerup', up); canvas.addEventListener('pointercancel', up);
  const play = dt => { // same path as the Blender animation
    guide += dt; const f = guide * path.fps, i = Math.floor(f), t = f - i, a = path.p[i], b = path.p[i + 1]; if (!b) return stopGuide();
    pos.set(a[0] + (b[0] - a[0]) * t, a[1] + (b[1] - a[1]) * t); yaw = syaw = (a[2] + (b[2] - a[2]) * t - 90) * Math.PI / 180; pitch = spitch = -.05;
  };
  function stopGuide() { guide = -1; $('guide').textContent = 'סיור מודרך'; }
  $('guide').onclick = () => { if (guide >= 0) stopGuide(); else { guide = 0; $('guide').textContent = 'לעצור את הסיור'; } canvas.focus(); };
  $('more').onclick = () => { const o = $('panel').hidden; $('panel').hidden = !o; $('more').setAttribute('aria-expanded', o); };
  const move = dt => {
    let [x, y] = stick; for (const k of keys) if (dirs[k]) { x += dirs[k][0]; y += dirs[k][1]; }
    const n = Math.hypot(x, y), v = speed * (keys.has('ShiftLeft') || keys.has('ShiftRight') ? 2 : 1) / Math.max(1, n), ease = 1 - Math.exp(-dt * 9);
    if (n && guide >= 0) stopGuide();
    vel.x += ((x * Math.cos(syaw) - y * Math.sin(syaw)) * v - vel.x) * ease; vel.y += ((x * Math.sin(syaw) + y * Math.cos(syaw)) * v - vel.y) * ease;
    const dx = vel.x * dt, dy = vel.y * dt, k = Math.ceil(Math.hypot(dx, dy) / .06); if (Math.hypot(dx, dy) < 1e-5) return;
    for (let i = 0; i < k; i++) { if (!hit(pos.x + dx / k, pos.y)) pos.x += dx / k; if (!hit(pos.x, pos.y + dy / k)) pos.y += dy / k; }
  };
  // ---- controls ----
  const names = { 'Tour start (entrance)': 'כניסה', living: 'סלון', kitchen: 'מטבח', dining: 'פינת אוכל', parents: 'חדר הורים', kids: 'חדר שינה 2', mamad: 'ממ"ד', bath: 'חדר רחצה', balcony: 'מרפסת' };
  for (const [k, t] of Object.entries(names)) { const b = document.createElement('button'); b.textContent = t; b.onclick = () => { goTo(data.views[k]); $('panel').hidden = true; $('more').setAttribute('aria-expanded', false); canvas.focus(); }; $('rooms').append(b); }
  const range = (t, min, max, val, fn) => { const l = document.createElement('label'), i = Object.assign(document.createElement('input'), { type: 'range', min, max, step: .1, value: val }); i.oninput = () => fn(+i.value); l.append(t, i); $('panel').append(l); };
  range('מהירות', 1, 6, speed, v => speed = v); range('זווית רחבה', 60, 100, wide, v => { wide = v; lens(); });
  goTo(data.views['Tour start (entrance)']);
  const sync = () => { camera.position.set(pos.x, EYE, -pos.y); camera.rotation.set(spitch, syaw, 0); dome.position.copy(camera.position); };
  let last = performance.now(); renderer.setAnimationLoop(t => { const dt = Math.min(.1, (t - last) / 1000), e = 1 - Math.exp(-dt * 16); last = t; if (guide >= 0) play(dt); move(dt); syaw += (yaw - syaw) * e; spitch += (pitch - spitch) * e; sync(); renderer.render(scene, camera); });
  window.tour = { seek: t => { guide = t; }, path, goTo, data, hit, pos, renderer, move, keys, setYaw: v => yaw = v };
  $('go').textContent = 'להתחיל לטייל'; $('go').disabled = false; $('go').onclick = () => { $('start').classList.add('off'); $('bar').hidden = false; canvas.focus(); };
} catch (e) { console.error(e); $('go').textContent = 'הטעינה נכשלה. לרענן את הדף'; }
