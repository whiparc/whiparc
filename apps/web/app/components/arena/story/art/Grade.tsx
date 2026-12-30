'use client';

// The film-like finish: a soft bloom round the lamps, a warm grade with darkened
// corners, and in the scripted shots a shallow depth of field. It draws the
// scene once, so it costs a few full-screen passes and no extra scene work.

import { useEffect, useMemo, useRef, type RefObject } from 'react';
import { useFrame, useThree } from '@react-three/fiber';
import * as THREE from 'three';
import { EffectComposer } from 'three/examples/jsm/postprocessing/EffectComposer.js';
import { OutputPass } from 'three/examples/jsm/postprocessing/OutputPass.js';
import { FullScreenQuad, Pass } from 'three/examples/jsm/postprocessing/Pass.js';
import { UnrealBloomPass } from 'three/examples/jsm/postprocessing/UnrealBloomPass.js';
import type { Actors, Phase } from '../StoryScene';

const BLOOM = 0.2;

const FINISH = {
  uniforms: {
    colour: { value: null as THREE.Texture | null },
    depth: { value: null as THREE.Texture | null },
    near: { value: 0.08 },
    far: { value: 100 },
    focus: { value: 3 },
    blur: { value: 0 },
    texel: { value: new THREE.Vector2() },
  },
  vertexShader: 'varying vec2 vUv; void main() { vUv = uv; gl_Position = vec4(position.xy, 0.0, 1.0); }',
  fragmentShader: `
    #include <packing>
    uniform sampler2D colour;
    uniform sampler2D depth;
    uniform float near, far, focus, blur;
    uniform vec2 texel;
    varying vec2 vUv;
    void main() {
      vec4 c = texture2D(colour, vUv);
      if (blur > 0.01) {
        float z = -perspectiveDepthToViewZ(texture2D(depth, vUv).x, near, far);
        float soft = clamp(abs(z - focus) / (focus * 1.4) - 0.12, 0.0, 1.0) * blur;
        if (soft > 0.01) {
          vec3 sum = c.rgb;
          for (int i = 0; i < 12; i++) {
            float a = float(i) * 2.39996;
            float r = sqrt((float(i) + 1.0) / 12.0) * soft * 7.0;
            sum += texture2D(colour, vUv + vec2(cos(a), sin(a)) * r * texel).rgb;
          }
          c.rgb = sum / 13.0;
        }
      }
      float light = dot(c.rgb, vec3(0.2126, 0.7152, 0.0722));
      // Warm the lights, keep the shadows brown, round off the corners.
      c.rgb = mix(c.rgb, c.rgb * vec3(1.08, 1.0, 0.9), smoothstep(0.05, 0.6, light));
      c.rgb = c.rgb * 1.02 + vec3(0.0026, 0.0014, 0.0004);
      vec2 d = vUv - 0.5;
      c.rgb *= 1.0 - smoothstep(0.18, 0.62, dot(d, d)) * 0.45;
      gl_FragColor = c;
    }`,
};

/** Draws the scene into its own buffer, then finishes it onto the composer's. */
class ScenePass extends Pass {
  target: THREE.WebGLRenderTarget;
  material = new THREE.ShaderMaterial(FINISH);
  private quad = new FullScreenQuad(this.material);

  constructor(
    private scene: THREE.Scene,
    private camera: THREE.PerspectiveCamera,
  ) {
    super();
    this.target = new THREE.WebGLRenderTarget(1, 1, { type: THREE.HalfFloatType, samples: 4, depthTexture: new THREE.DepthTexture(1, 1) });
  }

  setSize(width: number, height: number) {
    this.target.setSize(width, height);
    this.material.uniforms.texel.value.set(1 / width, 1 / height);
  }

  render(renderer: THREE.WebGLRenderer, writeBuffer: THREE.WebGLRenderTarget) {
    renderer.setRenderTarget(this.target);
    renderer.clear();
    renderer.render(this.scene, this.camera);
    const u = this.material.uniforms;
    u.colour.value = this.target.texture;
    u.depth.value = this.target.depthTexture;
    u.near.value = this.camera.near;
    u.far.value = this.camera.far;
    renderer.setRenderTarget(this.renderToScreen ? null : writeBuffer);
    this.quad.render(renderer);
  }

  dispose() {
    this.target.depthTexture?.dispose();
    this.target.dispose();
    this.material.dispose();
    this.quad.dispose();
  }
}

export function Grade({ actorsRef, phase, still }: { actorsRef: RefObject<Actors>; phase: Phase; still: boolean }) {
  const gl = useThree((s) => s.gl);
  const scene = useThree((s) => s.scene);
  const camera = useThree((s) => s.camera);
  const size = useThree((s) => s.size);
  const dpr = useThree((s) => s.viewport.dpr);
  const rig = useMemo(() => {
    const composer = new EffectComposer(gl);
    const picture = new ScenePass(scene, camera as THREE.PerspectiveCamera);
    const bloom = new UnrealBloomPass(new THREE.Vector2(256, 256), BLOOM, 0.45, 0.92);
    const output = new OutputPass();
    composer.addPass(picture);
    composer.addPass(bloom);
    composer.addPass(output);
    return { composer, picture, bloom, output };
  }, [gl, scene, camera]);
  const shown = useRef(rig);
  const won = useRef(0);

  useEffect(() => {
    shown.current = rig;
    return () => {
      rig.picture.dispose();
      rig.bloom.dispose();
      rig.output.dispose();
      rig.composer.dispose();
    };
  }, [rig]);

  useEffect(() => {
    const r = shown.current;
    r.composer.setPixelRatio(Math.min(dpr, 1.5));
    r.composer.setSize(size.width, size.height);
  }, [size, dpr, rig]);

  // A priority above zero hands the drawing to us.
  useFrame((_, delta) => {
    const r = shown.current;
    const a = actorsRef.current;
    const scripted = phase === 'briefing' || phase === 'win' || phase === 'learnings';
    const u = r.picture.material.uniforms;
    const at = Math.hypot(a.arcie.x - camera.position.x, a.arcie.z - camera.position.z);
    u.focus.value += (Math.max(1, at) - u.focus.value) * Math.min(1, delta * 4);
    u.blur.value += ((scripted && !still ? 0.8 : 0) - u.blur.value) * Math.min(1, delta * 3);
    // The amber bloom rises on a win, then settles.
    won.current = phase === 'win' ? won.current + delta : 0;
    const rise = won.current > 0 ? Math.max(0, Math.sin(Math.min(1, Math.max(0, won.current - 0.4) / 2.6) * Math.PI)) : 0;
    r.bloom.strength = BLOOM + rise * 0.3;
    r.composer.render(delta);
  }, 1);

  return null;
}
