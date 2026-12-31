import {
  AdditiveBlending,
  DoubleSide,
  Mesh,
  OrthographicCamera,
  PlaneGeometry,
  Points,
  Scene,
  ShaderMaterial,
  WebGLRenderer,
} from 'three';

const cycleSeconds = 80;
const particlesPerLane = 112;
const lanesPerSide = 9;

const pathShader = `
  uniform float phase;
  const float tau = 6.28318530718;

  vec3 trace(float t, float strand, float lift) {
    vec3 center = vec3(
      sin(t) + 2. * sin(2. * t),
      cos(t) - 2. * cos(2. * t),
      -1.35 * sin(3. * t)
    );
    vec3 tangent = normalize(vec3(
      cos(t) + 4. * cos(2. * t),
      -sin(t) + 4. * sin(2. * t),
      -4.05 * cos(3. * t)
    ));
    vec3 across = normalize(cross(tangent, vec3(0., 0., 1.)));
    vec3 up = cross(tangent, across);
    float twist = t + 0.38 * sin(3. * t + 2. * phase) + 0.8 + phase;
    vec3 width = cos(twist) * across + sin(twist) * up;
    vec3 height = cross(tangent, width);
    float bend = 0.12 * cos(2.6 * strand + 2. * t + 3. * phase);
    float spread = 0.54 - 0.04 * cos(3. * t - 2. * phase);
    return center + width * spread * strand + height * (bend + lift);
  }
`;

const vertexShader = `
  ${pathShader}
  varying vec2 path;
  varying vec3 surfaceNormal;
  varying float depth;

  void main() {
    float t = uv.x * tau;
    float strand = uv.y * 2. - 1.;
    vec3 point = trace(t, strand, 0.);
    vec3 along = trace(t + 0.003, strand, 0.) - trace(t - 0.003, strand, 0.);
    vec3 across = trace(t, strand + 0.01, 0.) - trace(t, strand - 0.01, 0.);
    surfaceNormal = normalMatrix * normalize(cross(along, across));
    path = vec2(t, strand);
    vec4 viewPosition = modelViewMatrix * vec4(point, 1.);
    depth = viewPosition.z + 10.;
    gl_Position = projectionMatrix * viewPosition;
  }
`;

const fragmentShader = `
  uniform float phase;
  varying vec2 path;
  varying vec3 surfaceNormal;
  varying float depth;

  void main() {
    vec3 normal = normalize(surfaceNormal);
    float t = path.x;
    float s = path.y;
    float thread = s * 21.;
    float spacing = fwidth(thread);
    float detail = 1. - smoothstep(0.23, 0.58, spacing);
    float fiber = 0.5 + 0.5 * cos(6.2831853 * thread);
    fiber = mix(0.25, fiber * fiber * fiber, detail);
    float grain = 0.5 + 0.5 * sin(thread * 1.7) * detail;
    float light = abs(dot(normal, normalize(vec3(-0.5, 0.9, 0.4))));
    float rim = pow(1. - abs(normal.z), 2.);
    float front = smoothstep(-2.2, 1.6, depth);
    float wave = sin(t * 3. - phase * 4. + s * 1.8);
    float gleam = pow(0.5 + 0.5 * wave, 6.);
    float signal = pow(0.5 + 0.5 * cos(t * 5. - phase * 12. + s * 4.), 32.);
    vec3 shade = mix(vec3(0.24, 0.28, 0.64), vec3(0.63, 0.86, 1.), light);
    shade = mix(shade, vec3(0.79, 0.69, 1.), 0.5 + 0.5 * cos(t * 2. + s * 2.));
    float gloss = 0.18 + 0.88 * light * light + 0.78 * gleam + 0.65 * rim;
    float intensity = gloss * (0.35 + 1.5 * fiber) + signal * fiber * 0.38;
    intensity *= (0.4 + 0.84 * front) * (0.8 + 0.35 * grain);
    vec3 color = vec3(0.085, 0.09, 0.12) + shade * intensity;
    color += smoothstep(0.98, 1., abs(s)) * 0.36 * shade;
    gl_FragColor = vec4(color, 1.);
  }
`;

const moteShader = `
  ${pathShader}
  uniform float pixelRatio;
  varying float brightness;

  void main() {
    const float count = ${particlesPerLane}.;
    const float middle = ${(lanesPerSide - 1) / 2}.;
    float lane = floor(float(gl_VertexID) / count);
    float seed = float(gl_VertexID);
    float side = mod(lane, 2.) * 2. - 1.;
    float strand = (floor(lane / 2.) - middle) * 0.8 / middle;
    float jitter = fract(sin(seed * 29.72) * 43758.54);
    float t = tau * (mod(seed, count) + 0.5 * jitter + 0.37 * lane) / count + phase;
    float lift = side * (0.14 + 0.13 * jitter);
    vec3 point = trace(t, strand, lift);
    gl_Position = projectionMatrix * modelViewMatrix * vec4(point, 1.);
    brightness = (0.7 + 0.3 * sin(phase * 6. + seed)) * (0.2 + 0.8 * jitter);
    gl_PointSize = (1. + 3. * brightness) * pixelRatio;
  }
`;

const moteFragment = `
  varying float brightness;

  void main() {
    float d = length(gl_PointCoord - 0.5);
    float light = 1. - smoothstep(0.04, 0.5, d);
    gl_FragColor = vec4(0.8, 0.84, 1., light * light * brightness);
  }
`;

export function createArtwork(canvas: HTMLCanvasElement, context: WebGL2RenderingContext) {
  const renderer = new WebGLRenderer({ canvas, context });
  const scene = new Scene();
  const camera = new OrthographicCamera(-4, 4, 4, -4, 0.1, 30);
  camera.position.z = 10;

  const phase = { value: 0 };
  const material = new ShaderMaterial({
    uniforms: { phase },
    vertexShader,
    fragmentShader,
    side: DoubleSide,
  });
  const geometry = new PlaneGeometry(1, 1, 360, 24);
  const ribbon = new Mesh(geometry, material);
  const pixelRatio = { value: 1 };
  const motes = new Points(
    new PlaneGeometry(1, 1, particlesPerLane - 1, lanesPerSide * 2 - 1).setIndex(null),
    new ShaderMaterial({
      uniforms: { phase, pixelRatio },
      vertexShader: moteShader,
      fragmentShader: moteFragment,
      transparent: true,
      blending: AdditiveBlending,
      depthWrite: false,
    }),
  );
  ribbon.add(motes);
  scene.add(ribbon);
  const pointer = { x: 0, y: 0 };
  let followX = 0;
  let followY = 0;
  let offset = 0;
  let momentum = 0;
  let tiltX = 0;
  let tiltY = 0;
  let lastFrame: number | undefined;

  function draw() {
    ribbon.rotation.set(
      0.36 + 0.14 * Math.sin(phase.value * 2) + tiltY,
      -0.18 + 0.18 * Math.sin(phase.value) + tiltX,
      0.89 + 0.14 * Math.sin(phase.value * 2) + offset,
    );
    renderer.render(scene, camera);
  }

  function resize() {
    const { clientWidth: width, clientHeight: height } = canvas;
    if (!width || !height) return;
    const ratio = Math.min(devicePixelRatio, 2, 1600 / Math.max(width, height));
    pixelRatio.value = ratio * Math.min(1, width / 660);
    renderer.setSize(Math.round(width * ratio), Math.round(height * ratio), false);
    const aspect = width / height;
    const small = window.matchMedia('(max-width: 760px)').matches;
    const halfWidth = small ? 5.2 : 3.94 * Math.max(1, aspect);
    const center = small ? -3.35 : -0.18;
    camera.left = center - halfWidth;
    camera.right = center + halfWidth;
    camera.top = halfWidth / aspect;
    camera.bottom = -camera.top;
    camera.updateProjectionMatrix();
    draw();
  }

  function animate(now: number) {
    const delta = Math.min((now - (lastFrame ?? now)) / 1000, 1 / 30);
    lastFrame = now;
    phase.value = (phase.value + delta * ((2 * Math.PI) / cycleSeconds)) % (2 * Math.PI);

    const follow = 1 - Math.exp(-delta * 6);
    followX += (pointer.x - followX) * follow;
    followY += (pointer.y - followY) * follow;
    tiltX += (followX - tiltX) * follow;
    tiltY += (followY - tiltY) * follow;
    momentum *= 1 - follow;
    offset += (momentum - offset) * follow;
    draw();
  }

  return {
    resize,
    pointer,
    transition() {
      momentum = 0.1;
    },
    play(active: boolean) {
      lastFrame = undefined;
      renderer.setAnimationLoop(active ? animate : null);
    },
    dispose() {
      renderer.setAnimationLoop(null);
      geometry.dispose();
      material.dispose();
      motes.geometry.dispose();
      motes.material.dispose();
      renderer.dispose();
    },
  };
}
