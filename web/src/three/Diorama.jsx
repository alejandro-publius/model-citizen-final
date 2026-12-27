import { forwardRef, useEffect, useImperativeHandle, useRef } from "react";
import * as THREE from "three";
import { createCity } from "./city.js";
import { attachOrbit } from "./orbit.js";

const Diorama = forwardRef(function Diorama({ data, remodeled, onStatus }, ref) {
  const canvasRef = useRef(null);
  const runtimeRef = useRef(null);

  useImperativeHandle(ref, () => ({
    capturePair() {
      const runtime = runtimeRef.current;
      if (!runtime) throw new Error("The 3D scene is still preparing.");
      const { renderer, scene, camera, city } = runtime;
      const size = renderer.getSize(new THREE.Vector2());
      const ratio = renderer.getPixelRatio();
      const aspect = camera.aspect;
      const capture = (state) => {
        city.setRemodeled(state, { instant: true });
        renderer.render(scene, camera);
        return renderer.domElement.toDataURL("image/png");
      };
      try {
        // Render at the card's aspect ratio, even on a narrow phone.
        renderer.setDrawingBufferSize(705, 500, 2);
        camera.aspect = 705 / 500;
        camera.updateProjectionMatrix();
        return { today: capture(false), proposed: data.fixes?.length ? capture(true) : null };
      } finally {
        renderer.setDrawingBufferSize(size.x, size.y, ratio);
        camera.aspect = aspect;
        camera.updateProjectionMatrix();
        city.setRemodeled(remodeled, { instant: true });
        renderer.render(scene, camera);
      }
    },
  }), [data, remodeled]);

  useEffect(() => {
    const canvas = canvasRef.current;
    if (!canvas || !data) return undefined;
    const context = canvas.getContext("webgl2", { antialias: true, alpha: false, preserveDrawingBuffer: true });
    if (!context) {
      onStatus("unavailable");
      return undefined;
    }
    const renderer = new THREE.WebGLRenderer({ canvas, context, antialias: true, preserveDrawingBuffer: true });
    renderer.setPixelRatio(Math.min(window.devicePixelRatio, 2));
    renderer.shadowMap.enabled = true;
    renderer.shadowMap.type = THREE.PCFSoftShadowMap;
    renderer.outputColorSpace = THREE.SRGBColorSpace;
    const scene = new THREE.Scene();
    scene.background = new THREE.Color(0xdbe7e0);
    scene.fog = new THREE.Fog(0xdbe7e0, 92, 190);
    const camera = new THREE.PerspectiveCamera(34, 1, 0.1, 400);
    const orbit = attachOrbit(canvas, camera, new THREE.Vector3(0, 2, 0));

    const hemisphere = new THREE.HemisphereLight(0xfff6df, 0x546b67, 2.4);
    scene.add(hemisphere);
    const sun = new THREE.DirectionalLight(0xffefd1, 4.2);
    sun.position.set(-45, 75, 35);
    sun.castShadow = true;
    sun.shadow.mapSize.set(2048, 2048);
    sun.shadow.camera.left = -80;
    sun.shadow.camera.right = 80;
    sun.shadow.camera.top = 80;
    sun.shadow.camera.bottom = -80;
    scene.add(sun);

    const city = createCity(data);
    scene.add(city.root);
    const motion = window.matchMedia("(prefers-reduced-motion: reduce)");
    runtimeRef.current = { renderer, scene, camera, city, motion };

    let frame;
    let inView = true;
    const unavailable = () => {
      cancelAnimationFrame(frame);
      onStatus("unavailable");
    };
    canvas.addEventListener("webglcontextlost", unavailable);
    let lastWidth;
    let lastHeight;
    const resize = () => {
      const width = canvas.clientWidth || 1;
      const height = canvas.clientHeight || 1;
      if (width === lastWidth && height === lastHeight) return;
      lastWidth = width;
      lastHeight = height;
      renderer.setSize(width, height, false);
      camera.aspect = width / height;
      camera.updateProjectionMatrix();
    };
    const render = (time) => {
      try {
        resize();
        orbit.update(!motion.matches);
        if (!motion.matches) city.animate(time);
        renderer.render(scene, camera);
        if (frame === undefined) onStatus("ready");
        frame = requestAnimationFrame(render);
      } catch {
        unavailable();
      }
    };
    render(performance.now());
    // Avoid running WebGL continuously while the resident is editing below.
    const visibility = new IntersectionObserver(([entry]) => {
      if (entry.isIntersecting === inView) return;
      inView = entry.isIntersecting;
      if (inView) frame = requestAnimationFrame(render);
      else cancelAnimationFrame(frame);
    });
    visibility.observe(canvas);

    return () => {
      visibility.disconnect();
      cancelAnimationFrame(frame);
      canvas.removeEventListener("webglcontextlost", unavailable);
      orbit.dispose();
      city.dispose();
      renderer.dispose();
      runtimeRef.current = null;
    };
  }, [data, onStatus]);

  useEffect(() => {
    const runtime = runtimeRef.current;
    if (!runtime) return undefined;
    const update = () => runtime.city.setRemodeled(remodeled, { instant: runtime.motion.matches });
    update();
    runtime.motion.addEventListener("change", update);
    return () => runtime.motion.removeEventListener("change", update);
  }, [data, remodeled]);

  return (
    <div className="diorama-surface">
      <canvas ref={canvasRef} className="diorama-canvas" aria-label="Interactive 3D model of the intersection" />
    </div>
  );
});

export default Diorama;
