import { recordActivity } from "./reader-activity";
import { createPortal } from "react-dom";
import { clockPivot, clockTaps, createNameFountain } from "./clock-fountain";
import { useEffect, useId, useRef, useState, type KeyboardEvent } from "react";
import { clockSurfacePath, clockViewportFit, spatialClockFrame, scentFrame } from "./spatial-clock";
import { ScentField } from "./scent-field";
import { formatPeriodDate } from "./reader-labels";
import { useAccessibility } from "./accessibility";
import { CLOCK_CONTACT_COPY, createClockEcho } from "./clock-contact";
import { useExclusivePlayback } from "./media-coordination";

const clockRing = (radius: number) => clockSurfacePath(Array.from({ length: 97 }, (_, i) => [Math.sin(i / 96 * Math.PI * 2) * radius, Math.cos(i / 96 * Math.PI * 2) * radius]));
const fallbackHands = spatialClockFrame(0);
const handPath = (angle: number, length: number) => clockSurfacePath(Array.from({ length: 20 }, (_, i) => [Math.sin(angle) * length * i / 19, Math.cos(angle) * length * i / 19]));

// Start once just before the glass enters view. After that the renderer's own
// observer pauses drawing at the viewport edge without rebuilding the shaders.
function watchClockApproach(element: Element, start: () => void | (() => void)) {
  if (typeof IntersectionObserver !== "function" || typeof ResizeObserver !== "function" ||
      typeof window.matchMedia !== "function") return;
  let waiting = true;
  let nearby = false;
  let dispose: void | (() => void);
  const approach = new IntersectionObserver((entries) => {
    nearby = entries[entries.length - 1].isIntersecting;
    tryStart();
  }, { rootMargin: "64px 0px" });
  function stopWaiting() {
    waiting = false;
    approach.disconnect();
    document.removeEventListener("visibilitychange", tryStart);
  }
  function tryStart() {
    if (!waiting || !nearby || document.hidden) return;
    stopWaiting();
    dispose = start();
  }
  document.addEventListener("visibilitychange", tryStart);
  approach.observe(element);
  return () => {
    if (waiting) stopWaiting();
    dispose?.();
  };
}

/** Decorative glass study. It neither loads textures nor reads the visitor's data.
 * WebGL is optional: the SVG stays visible until the first successful draw.
 * Clock drawing is capped at 30fps and stops offscreen, hidden, or when paused.
 * Reduced motion retains a static clock. No wall time or personal data is read.
 */
export function SpatialGlass({ locale, authors }: { locale: "zh" | "en"; authors: readonly string[] }) {
  const names = useRef<HTMLCanvasElement>(null);
  const authorsRef = useRef(authors);
  useEffect(() => { authorsRef.current = authors; }, [authors]);
  const resetSurface = useRef<(() => void) | null>(null);
  function resetClock() {
    recordActivity({ kind: "clock-reset" });
    pausedRef.current = false;
    setPaused(false);
    lastContact.current = -Infinity;
    stopContact();
    resetSurface.current?.();
  }
  function togglePause() {
    pausedRef.current = !pausedRef.current;
    recordActivity({ kind: pausedRef.current ? "clock-pause" : "clock-resume" });
    setPaused(pausedRef.current);
    if (pausedRef.current) stopContact();
    refreshMotion.current?.();
  }
  const { preferences, reducedMotion } = useAccessibility();
  const id = useId().replace(/:/g, "");
  const host = useRef<HTMLDivElement>(null);
  const canvas = useRef<HTMLCanvasElement>(null);
  const [paused, setPaused] = useState(false);
  const pausedRef = useRef(false);
  const reduceMotionRef = useRef(reducedMotion);
  const refreshMotion = useRef<(() => void) | null>(null);
  const keyboardSurface = useRef<((x: number, y: number) => void) | null>(null);
  const echo = useRef<ReturnType<typeof createClockEcho> | null>(null);
  const responseTimer = useRef<ReturnType<typeof setTimeout> | undefined>(undefined);
  const settledTimer = useRef<ReturnType<typeof setTimeout> | undefined>(undefined);
  const contactSequence = useRef(0);
  const lastContact = useRef(-Infinity);
  const [responding, setResponding] = useState(false);
  const [response, setResponse] = useState("");
  const [announcement, setAnnouncement] = useState("");
  const copy = CLOCK_CONTACT_COPY[locale];
  const stopContact = () => {
    contactSequence.current++;
    echo.current?.stop();
    clearTimeout(responseTimer.current); clearTimeout(settledTimer.current);
    setResponding(false); setResponse(""); setAnnouncement("");
  };
  useExclusivePlayback("clock-contact", stopContact);
  useEffect(() => {
    stopContact();
    const hidden = () => { if (document.hidden) stopContact(); };
    const observer = typeof IntersectionObserver === "function" ? new IntersectionObserver(([entry]) => { if (!entry.isIntersecting) stopContact(); }) : null;
    if (host.current) observer?.observe(host.current);
    document.addEventListener("visibilitychange", hidden);
    return () => {
      contactSequence.current++; observer?.disconnect();
      clearTimeout(responseTimer.current); clearTimeout(settledTimer.current);
      document.removeEventListener("visibilitychange", hidden);
      echo.current?.dispose(); echo.current = null;
    };
  }, [preferences.enabled, locale]);
  async function contact(keyboard: boolean, x: number, y: number) {
    if (pausedRef.current || document.hidden || performance.now() - lastContact.current < 1600) return;
    lastContact.current = performance.now();
    const sequence = ++contactSequence.current;
    if (keyboard) keyboardSurface.current?.(x, y);
    setResponding(true); setAnnouncement(""); setResponse("");
    clearTimeout(responseTimer.current); clearTimeout(settledTimer.current);
    settledTimer.current = setTimeout(() => setResponding(false), 1500);
    if (!preferences.enabled) return;
    // A clock contact never pauses a programme just to play its small resonance.
    const programme = Array.from(document.querySelectorAll<HTMLMediaElement>("audio, video")).some(media => !media.paused && !media.ended)
      || document.querySelector('.media-entrance[data-playing="true"]');
    let message: string = copy.held;
    if (!programme) {
      echo.current ??= createClockEcho();
      const played = await echo.current.play();
      message = played ? copy.response : copy.silent;
    }
    if (sequence !== contactSequence.current) return;
    setResponse(message);
    // Let the brief echo settle before requesting a screen-reader announcement.
    responseTimer.current = setTimeout(() => setAnnouncement(message), programme ? 0 : 1500);
  }
  useEffect(() => {
    reduceMotionRef.current = reducedMotion;
    refreshMotion.current?.();
  }, [reducedMotion]);
  useEffect(() => {
    const element = host.current, surface = canvas.current;
    if (!element || !surface) return;
    element.dataset.renderer = "fallback";
    return watchClockApproach(element, () => startRenderer(element, surface));
  }, []);
  function startRenderer(element: HTMLDivElement, surface: HTMLCanvasElement) {
    const motion = window.matchMedia("(prefers-reduced-motion: reduce)");
    if (!motion.addEventListener) return;
    let gl: WebGLRenderingContext | null = null;
    try {
      gl = surface.getContext("webgl", { alpha: true, antialias: true, premultipliedAlpha: false, powerPreference: "low-power" });
    } catch { /* The SVG can still host the name fountain. */ }
    let frame = 0, lost = false, visible = false;
    let elapsed = 0, lastTime = 0, lastPaint = 0;
    let width = 1, height = 1;
    let currentX = 0, currentY = 0, targetX = 0, targetY = 0;
    let rippleStarted = -10000, rippleX = 0, rippleY = 0;
    let hovering = false, hoverAmount = 0;
    const overlay = names.current;
    if (!overlay) return;
    const fountain = createNameFountain(overlay);
    const taps = clockTaps();
    const finePointer = window.matchMedia("(hover: hover) and (pointer: fine)");
    const scope = element.parentElement!;
    const rings = [...element.querySelectorAll<HTMLElement>(".clock-ripples i")];
    const vortex = element.querySelector<HTMLElement>(".memory-vortex");
    // GPU rendering is optional. The SVG shares the same input, pause and
    // reset lifecycle and only needs frames during an actual interaction.
    function prepareGlass(context: WebGLRenderingContext) {
      const shaders: WebGLShader[] = [];
      let program: WebGLProgram | null = null;
      let buffer: WebGLBuffer | null = null;
      const dispose = () => {
        context.deleteBuffer(buffer);context.deleteProgram(program);shaders.forEach(shader=>context.deleteShader(shader));
      };
      const compile = (kind: number, source: string) => {
        const shader = context.createShader(kind);
        if (!shader) throw new Error("Decorative shader unavailable");
        shaders.push(shader);
        context.shaderSource(shader, source);
        context.compileShader(shader);
        if (!context.getShaderParameter(shader, context.COMPILE_STATUS)) throw new Error(context.getShaderInfoLog(shader) || "Decorative shader unavailable");
        return shader;
      };
      try {
        program = context.createProgram();
        if (!program) throw new Error("Decorative program unavailable");
        context.attachShader(program, compile(context.VERTEX_SHADER, [
          "attribute vec2 a_uv;",
          "uniform vec2 u_turn;",
          "uniform float u_aspect;",
          "uniform float u_fit;",
          "uniform vec4 u_ripple;",
          "uniform float u_breath;",
          "varying vec3 v_normal;",
          "varying vec3 v_position;",
          "varying vec2 v_uv;",
          "vec3 shape(vec2 q) {",
          " vec2 delta=q-u_ripple.xy;",
          " float radius=length(delta);",
          " float life=max(0.,1.-u_ripple.z/2.4);",
          " float arrival=smoothstep(0.,.14,u_ripple.z);",
          " float memory=max(arrival*life,u_ripple.w*.72)*exp(-radius*2.05);",
          " float twist=memory*(1.55+.24*sin(u_ripple.z*3.+u_breath));",
          " float cs=cos(twist),sn=sin(twist);",
          " vec2 spiralDelta=mat2(cs,-sn,sn,cs)*delta;",
          " q=u_ripple.xy+spiralDelta*max(.72,1.-memory*.22);",
          " float waist = .50 + .55*sin(abs(q.y)*3.14159265);",
          " float x = q.x * 1.30 * waist;",
          " float y = q.y * 1.48;",
          " float z = .38 * sin(q.y * 3.4 + u_breath) + .22 * q.x * q.y;",
          " float spiral=sin(radius*16.-u_ripple.z*5.+atan(delta.y,delta.x)*2.);",
          " z += spiral*.072*memory-exp(-radius*6.)*.06*memory;",
          " return vec3(x + .09*q.y*q.y, y + .07*sin(q.x*2.), z);",
          "}",
          "mat3 rotation() {",
          " float a = -.18 + u_turn.y, b = -.47 + u_turn.x, c = -.24;",
          " mat3 rx = mat3(1.,0.,0., 0.,cos(a),sin(a), 0.,-sin(a),cos(a));",
          " mat3 ry = mat3(cos(b),0.,-sin(b), 0.,1.,0., sin(b),0.,cos(b));",
          " mat3 rz = mat3(cos(c),sin(c),0., -sin(c),cos(c),0., 0.,0.,1.);",
          " return rz*ry*rx;",
          "}",
          "void main() {",
          " vec2 q = a_uv*2.-1.;",
          " mat3 r = rotation();",
          " vec3 p = r * shape(q);",
          " vec3 du = shape(q+vec2(.002,0.))-shape(q-vec2(.002,0.));",
          " vec3 dv = shape(q+vec2(0.,.002))-shape(q-vec2(0.,.002));",
          " v_normal = normalize(r * cross(du,dv));",
          " v_position = p; v_uv = a_uv;",
          " float perspective = 3.9/(3.9-p.z);",
          " gl_Position = vec4(p.x*perspective*u_fit/(1.85*u_aspect),p.y*perspective*u_fit/1.85,-p.z*.1,1.);",
          "}"
        ].join("\n")));
        const fragmentPrecision=context.getShaderPrecisionFormat(context.FRAGMENT_SHADER,context.HIGH_FLOAT)?.precision ? "highp" : "mediump";
        context.attachShader(program, compile(context.FRAGMENT_SHADER, [
          `precision ${fragmentPrecision} float;`,
          "varying vec3 v_normal;",
          "varying vec3 v_position;",
          "varying vec2 v_uv;",
          "uniform vec3 u_clock;",
          "uniform float u_pixel;",
          "float line(vec2 p, float angle, float reach, float thickness) {",
          " vec2 tip=vec2(sin(angle),cos(angle))*reach;",
          " float along=clamp(dot(p,tip)/dot(tip,tip),-.12,1.);",
          " return 1.-smoothstep(thickness,thickness+.005,length(p-tip*along));",
          "}",
          "void main() {",
          " vec2 q = v_uv*2.-1.;",
          " float boundary = length(q);",
          " float mask = 1.-smoothstep(.992,1.,boundary);",
          " if(mask<.005) discard;",
          " vec3 n = normalize(v_normal);",
          " vec3 eye = normalize(vec3(0.,0.,3.9)-v_position);",
          // An analytic sky and shoreline run through the glass. The middle
          // transmits more light than the rounded edge and its second reflection.
          " float facing = clamp(abs(dot(n,eye)),0.,1.);",
          " float fresnel = (1.-facing)*(1.-facing);",
          " float rim = smoothstep(.916,.987,boundary);",
          " vec3 ray = refract(-eye,faceforward(n,-eye,n),1./1.49);",
          " vec2 behind = q + ray.xy*(.36+.34*rim);",
          " float shore = behind.y-.19*behind.x+.08*sin(behind.x*4.4)-.06;",
          " float water = 1.-smoothstep(-.12,.07,shore);",
          " float horizon = exp(-abs(shore)*37.);",
          " float reflection = exp(-abs(dot(n,normalize(vec3(.7,.45,1.)))-.78)*20.);",
          " float side = .5+.5*dot(n,normalize(vec3(-.9,.6,1.)));",
          " float current = sin(behind.y*19.+sin(behind.x*4.4)*1.6+behind.x*1.8);",
          " float striation = sin(behind.y*61.+sin(behind.x*7.)*2.5);",
          " float grain = sin(q.x*135.+sin(q.y*41.)*1.8)*sin(q.y*151.+sin(q.x*19.));",
          " float texture = current*.018+striation*.009+grain*.008;",
          // Keep the sky and water below the paper white, even where the
          // horizon crosses the reflection. Reserve the brightest line for the lip.
          " vec3 color = mix(vec3(.68,.665,.61),vec3(.27,.445,.46),water*.82+.16*fresnel);",
          " float depth = smoothstep(.06,1.08,abs(shore));",
          " color += texture + .085*reflection + .065*horizon - .13*fresnel - .105*depth;",
          " float lip = exp(-abs(boundary-.987)*147.);",
          " float bevel = exp(-abs(boundary-(.942+.016*side))*95.);",
          " float glint = smoothstep(-.53,.78,dot(q,vec2(-.68,.74)));",
          " color = mix(color,vec3(.15,.285,.29),rim*(.47+.35*side));",
          " color = mix(color,vec3(.845,.84,.755),bevel*(.16+.62*glint));",
          " color = mix(color,vec3(.94,.92,.835),lip*(.70-.44*glint));",
          " float alpha = .55+.12*rim+.15*fresnel+.04*reflection+.12*bevel+.15*lip;",
          " float angle=atan(q.x,q.y+.00001);",
          // Angular distance scaled by the radius. Soften edges by one
          // device pixel to keep hairline engravings continuous on phones.
          " float tick=1.-smoothstep(.001,.001+u_pixel,abs(sin(angle*30.))*.028);",
          " float major=1.-smoothstep(.0026,.0026+u_pixel,abs(sin(angle*6.))*.138);",
          " float ticks=max(tick*smoothstep(.825,.835,boundary),major*smoothstep(.76,.77,boundary))*(1.-smoothstep(.879,.889,boundary));",
          " float dial=(1.-smoothstep(.003,.008,abs(boundary-.911)))*.32;",
          " float hours=line(q,u_clock.x,.49,.010);",
          " float minutes=line(q,u_clock.y,.72,.006);",
          " float seconds=line(q,u_clock.z,.79,.002);",
          " float pivot=1.-smoothstep(.022,.031,boundary);",
          " float marks=max(ticks*.77,dial);",
          " float ink=max(marks,max(hours*.95,minutes*.88));",
          // A narrow offset etch under the hands separates metal from glass.
          " float etch=max(line(q+vec2(.002,.009),u_clock.x,.49,.009),line(q+vec2(.002,.009),u_clock.y,.72,.006));",
          " color=mix(color,vec3(.86,.84,.76),etch*.56);",
          " alpha=max(alpha,etch*.65);",
          " color=mix(color,vec3(.175,.245,.24),max(marks,minutes*.88));",
          " color=mix(color,vec3(.185,.18,.155),hours*.95);",
          " color=mix(color,vec3(.485,.245,.15),seconds*.86);",
          " color=mix(color,vec3(.25,.24,.22),pivot*.95);",
          " color=mix(color,vec3(.89,.76,.55),1.-smoothstep(.008,.016,boundary));",
          " alpha=min(1.,max(alpha,max(max(ink,pivot*.95),seconds*.72)))*mask;",
          " gl_FragColor = vec4(color,alpha);",
          "}"
        ].join("\n")));
        context.linkProgram(program);
        if (!context.getProgramParameter(program, context.LINK_STATUS)) throw new Error("Decorative program unavailable");
        buffer = context.createBuffer();
        if (!buffer) throw new Error("Decorative buffer unavailable");
        const points: number[] = [];
        const columns = 44, rows = 52;
        for (let y=0; y<rows; y++) for (let x=0; x<columns; x++) {
          const u=x/columns,v=y/rows,du=1/columns,dv=1/rows;
          points.push(u,v,u+du,v,u,v+dv,u+du,v,u+du,v+dv,u,v+dv);
        }
        context.useProgram(program);
        context.enable(context.DEPTH_TEST);
        context.bindBuffer(context.ARRAY_BUFFER,buffer);
        context.bufferData(context.ARRAY_BUFFER,new Float32Array(points),context.STATIC_DRAW);
        const location = context.getAttribLocation(program,"a_uv");
        context.enableVertexAttribArray(location);
        context.vertexAttribPointer(location,2,context.FLOAT,false,0,0);
        const turn = context.getUniformLocation(program,"u_turn");
        const aspect = context.getUniformLocation(program,"u_aspect");
        const fit = context.getUniformLocation(program,"u_fit");
        const ripple = context.getUniformLocation(program,"u_ripple");
        const clock = context.getUniformLocation(program,"u_clock");
        const pixel = context.getUniformLocation(program, "u_pixel");
        const breath = context.getUniformLocation(program,"u_breath");
        return {
          dispose,
          resize() {
            context.uniform1f(pixel, Math.min(.013, 3.7 / (height * clockViewportFit(width, height))));
          },
          paint(moment: ReturnType<typeof spatialClockFrame>, rippleAge: number) {
            context.viewport(0,0,width,height);
            context.clearColor(0,0,0,0);
            context.clear(context.COLOR_BUFFER_BIT | context.DEPTH_BUFFER_BIT);
            context.uniform2f(turn,currentX,currentY);
            context.uniform1f(aspect,width/height);
            context.uniform1f(fit,clockViewportFit(width,height));
            context.uniform4f(ripple,rippleX,rippleY,rippleAge,hoverAmount);
            context.uniform3f(clock,moment.hour,moment.minute,moment.second);
            context.uniform1f(breath,moment.breath);
            context.drawArrays(context.TRIANGLES,0,points.length/2);
            element.dataset.renderer = "webgl";
          },
        };
      } catch (error) {
        console.warn("Spatial glass is using its static fallback.", error);
        dispose();
        return null;
      }
    }
    const glass = gl && prepareGlass(gl);
    element.dataset.fountain = "ready";
    const pauseButton = scope.querySelector<HTMLButtonElement>(".spatial-clock-pause")!;
    const resetButton = scope.querySelector<HTMLButtonElement>(".spatial-clock-reset")!;
    const still = () => reduceMotionRef.current || motion.matches || pausedRef.current;
    const draw = (timestamp: number) => {
      frame = 0;
      if (lost || !visible || document.hidden) return;
      if (!still() && timestamp-lastPaint<1000/30) { frame=requestAnimationFrame(draw);return; }
      if (lastTime && !still()) elapsed+=Math.min(.1,(timestamp-lastTime)/1000);
      lastTime=timestamp;lastPaint=timestamp;
      const moment=spatialClockFrame(elapsed);
      const age = fountain.dwell.age(elapsed);
      if (Number.isFinite(age) && age < .8) {
        rings.forEach((ring, i) => {
          const phase = Math.min(1, Math.max(0, (age + 3 - i * .74) / 2.15));
          ring.style.opacity = (.6 * Math.sin(Math.PI * phase) * (1 - phase)).toFixed(3);
          ring.style.transform = "scale(" + (.1 + Math.pow(phase, .85) * 1.35).toFixed(3) + ")";
        });
      } else if (rings[0].style.opacity) {
        for (const ring of rings) ring.removeAttribute("style");
      }
      const factor = still() ? 0 : .14;
      currentX += (targetX-currentX)*factor;
      currentY += (targetY-currentY)*factor;
      hoverAmount += ((hovering ? 1 : 0)-hoverAmount)*(still() ? 0 : .09);
      // Ripple and hands share elapsed time, so pausing freezes the whole surface.
      const rippleAge = reduceMotionRef.current || motion.matches ? 10 : Math.min(10,elapsed-rippleStarted);
      glass?.paint(moment, rippleAge);
      const moving = !still() && (glass || Number.isFinite(age));
      element.dataset.motion = moving ? "running" : "static";
      element.style.setProperty("--glass-x",(currentX*20).toFixed(2)+"px");
      element.style.setProperty("--glass-y",(currentY*-14).toFixed(2)+"px");
      if (element.dataset.scent === "on" && !motion.matches) {
        const air=scentFrame(elapsed);
        element.style.setProperty("--scent-x",air.drift.toFixed(2)+"px");
        element.style.setProperty("--scent-y",air.lift.toFixed(2)+"px");
        element.style.setProperty("--scent-presence",air.presence.toFixed(3));
      }
      if (age >= 0 && !still()) {
        const box = element.getBoundingClientRect();
        const [px, py] = glass
          ? clockPivot(rippleX, rippleY, rippleAge, hoverAmount, currentX, currentY, moment.breath)
          : [300, 325];
        const scale = Math.min(box.width / 600, box.height / 650);
        const origin = { x: box.left + box.width / 2 + (px - 300) * scale, y: box.top + box.height / 2 + (py - 325) * scale };
        if (overlay.hidden && authorsRef.current.length) {
          scope.classList.toggle("dock-clock-controls", box.bottom - box.height * .05 > innerHeight - 10);
        }
        const pauseRect = pauseButton.getBoundingClientRect(), resetRect = resetButton.getBoundingClientRect();
        const wasHidden = overlay.hidden;
        fountain.paint(age, authorsRef.current, {
          w: window.innerWidth, h: window.innerHeight, origin, hands: moment, turn: currentX,
        }, [pauseRect, resetRect].map(r => ({ x: r.left + r.width / 2, y: r.top + r.height / 2 })));
        if (overlay.hidden) scope.classList.remove("dock-clock-controls");
        else if (wasHidden) recordActivity({ kind: "clock-open" });
      }
      if (moving) frame = requestAnimationFrame(draw);
    };
    const request = () => { if (!frame && !lost && visible && !document.hidden) frame=requestAnimationFrame(draw); };
    const resize = () => {
      if (lost || !visible || document.hidden) return;
      const rect=element.getBoundingClientRect();
      const ratio=Math.min(window.devicePixelRatio||1,1.5);
      width=Math.max(1,Math.round(rect.width*ratio));
      height=Math.max(1,Math.round(rect.height*ratio));
      if (surface.width !== width) surface.width = width;
      if (surface.height !== height) surface.height = height;
      glass?.resize();
      request();
    };
    const disturb = (clientX: number, clientY: number, animate: boolean) => {
      const rect=element.getBoundingClientRect();
      if (clientX<rect.left || clientX>rect.right || clientY<rect.top || clientY>rect.bottom) return false;
      rippleX=(clientX-rect.left)/rect.width*2-1;
      rippleY=1-(clientY-rect.top)/rect.height*2;
      if (animate && vortex) {
        vortex.style.setProperty("--vortex-x",`${((clientX-rect.left)/rect.width*100).toFixed(2)}%`);
        vortex.style.setProperty("--vortex-y",`${((clientY-rect.top)/rect.height*100).toFixed(2)}%`);
        vortex.classList.remove("is-active");
        void vortex.offsetWidth;
        vortex.classList.add("is-active");
      }
      rippleStarted=elapsed;request();return true;
    };
    // The same laptop can have a touchscreen and a mouse. Use the pointer
    // that actually touched the clock, not screen size or the primary device.
    keyboardSurface.current = (x, y) => {
      taps.cancel();
      if (!still() && visible && disturb(x, y, true)) fountain.dwell.activate(elapsed, "keyboard");
    };
    const move = (event: PointerEvent) => {
      if (still() || !visible) return;
      if (event.pointerType !== "mouse") return taps.move(event);
      taps.cancel();
      if (event.target instanceof Element && event.target.closest(".spatial-clock-pause,.spatial-clock-reset")) {
        leave();
        return;
      }
      const rect=scope.getBoundingClientRect();
      targetX=Math.max(-.2,Math.min(.2,(event.clientX-rect.left-rect.width/2)/rect.width*.4));
      targetY=Math.max(-.12,Math.min(.12,(event.clientY-rect.top-rect.height/2)/rect.height*.24));
      const glassRect=element.getBoundingClientRect();
      const wasHovering=hovering;
      hovering=event.clientX>=glassRect.left && event.clientX<=glassRect.right && event.clientY>=glassRect.top && event.clientY<=glassRect.bottom;
      element.dataset.hovering=hovering ? "true" : "false";
      if (hovering) disturb(event.clientX,event.clientY,!wasHovering);
      const nx = (event.clientX - glassRect.left) / glassRect.width - .5;
      const ny = (event.clientY - glassRect.top) / glassRect.height - .5;
      if (Math.hypot(nx / .32, ny / .39) < 1 ||
          (event.target instanceof Element && event.target.closest(".spatial-clock-contact"))) {
        fountain.dwell.aim(event.clientX, event.clientY, elapsed);
      } else fountain.dwell.leave();
      request();
    };
    const leave = () => { if (still()) return;
      fountain.dwell.leave();
      hovering=false;element.dataset.hovering="false";targetX=0;targetY=0;request();
    };
    const down = (event: PointerEvent) => {
      if (still() || !visible || document.hidden) return;
      if (event.pointerType === "touch" || event.pointerType === "pen") {
        fountain.dwell.leave();
        if (event.target instanceof Element && event.target.closest(".spatial-clock-contact") && overlay.hidden) {
          taps.down(event);
        } else taps.cancel();
        return;
      }
      taps.cancel();
      if (event.target instanceof Element && event.target.closest("button, a, input, textarea")) return;
      disturb(event.clientX,event.clientY,true);
    };
    const up = (event: PointerEvent) => {
      if (event.pointerType !== "touch" && event.pointerType !== "pen") return;
      if (still() || !visible || document.hidden || !overlay.hidden) return taps.cancel();
      const count = taps.up(event);
      if (!count || !disturb(event.clientX, event.clientY, true)) return;
      if (count === 3) fountain.dwell.activate(elapsed, "triple-tap");
    };
    const scroll = () => {
      taps.cancel();
      if (!visible) return;
      fountain.dwell.leave();
      // A full-window image must never follow the visitor down the page.
      const bounds = element.getBoundingClientRect();
      const centre = bounds.top + bounds.height / 2;
      if (centre < 0 || centre > innerHeight || (!overlay.hidden && pausedRef.current)) {
        scope.classList.remove("dock-clock-controls");
        fountain.clear();
      }
      if (still() || finePointer.matches) return;
      const rect=element.getBoundingClientRect();
      targetY=Math.max(-.12,Math.min(.12,(rect.top+rect.height/2-window.innerHeight/2)/window.innerHeight*.24));
      request();
    };
    const clearWater = () => {
      taps.cancel();
      scope.classList.remove("dock-clock-controls");
      fountain.clear();
      for (const ring of rings) ring.removeAttribute("style");
      vortex?.classList.remove("is-active");
      hovering = false;
      element.dataset.hovering = "false";
      targetX = targetY = currentX = currentY = hoverAmount = rippleX = rippleY = 0;
      rippleStarted = -10000;
      lastTime = 0;
    };
    resetSurface.current = () => { clearWater(); elapsed = 0; request(); };
    const escape = (event: globalThis.KeyboardEvent) => {
      if (event.key !== "Escape") return;
      taps.cancel();
      if (!overlay.hidden && !document.querySelector("dialog[open]")) resetClock();
    };
    const exit = (event: Event) => {
      if (event.target instanceof Node && !scope.contains(event.target)) {
        taps.cancel();
        if (!overlay.hidden) resetClock();
      }
    };
    const preference = () => {
      taps.cancel();
      if (reduceMotionRef.current || motion.matches) clearWater();
      targetX=currentX;targetY=currentY;lastTime=0;request();
    };
    refreshMotion.current=preference;
    const visibility = () => {
      taps.cancel();
      lastTime=0;
      if (document.hidden) { fountain.dwell.leave();cancelAnimationFrame(frame);frame=0;element.dataset.motion="offscreen"; }
      else resize();
    };
    const onLost = () => {
      clearWater();
      delete element.dataset.fountain;
      lost=true;cancelAnimationFrame(frame);frame=0;lastTime=0;
      element.dataset.renderer="fallback";
      element.dataset.motion="static";
    };
    const observer = new IntersectionObserver(([entry]) => {
      visible=entry.isIntersecting;
      lastTime=0;
      if (visible) { resize();scroll();request(); }
      else { clearWater();cancelAnimationFrame(frame);frame=0;element.dataset.motion="offscreen"; }
    });
    const sizeObserver = new ResizeObserver(resize);
    observer.observe(element);sizeObserver.observe(element);
    document.addEventListener("keydown", escape);
    document.addEventListener("pointerdown", exit, true);
    document.addEventListener("focusin", exit);
    scope.addEventListener("pointermove",move,{passive:true});
    scope.addEventListener("pointerleave",leave);
    scope.addEventListener("pointerdown",down,{passive:true});
    scope.addEventListener("pointerup",up,{passive:true});
    scope.addEventListener("pointercancel",taps.cancel);
    window.addEventListener("blur",taps.cancel);
    window.addEventListener("scroll",scroll,{passive:true});
    document.addEventListener("visibilitychange",visibility);
    motion.addEventListener("change",preference);
    surface.addEventListener("webglcontextlost",onLost);
    return () => {
      lost=true;
      fountain.clear();
      resetSurface.current=null;
      document.removeEventListener("keydown", escape);
      document.removeEventListener("pointerdown", exit, true);
      document.removeEventListener("focusin", exit);
      keyboardSurface.current=null;
      refreshMotion.current=null;
      cancelAnimationFrame(frame);observer.disconnect();sizeObserver.disconnect();
      scope.removeEventListener("pointermove",move);scope.removeEventListener("pointerleave",leave);
      scope.removeEventListener("pointerdown",down);
      scope.removeEventListener("pointerup",up);
      scope.removeEventListener("pointercancel",taps.cancel);
      window.removeEventListener("blur",taps.cancel);
      window.removeEventListener("scroll",scroll);document.removeEventListener("visibilitychange",visibility);
      motion.removeEventListener("change",preference);surface.removeEventListener("webglcontextlost",onLost);
      glass?.dispose();
      delete element.dataset.fountain;
    };
  }
  return <div className="spatial-clock-stage has-visual-scent" data-contact={responding ? "active" : "idle"} data-clock-paused={paused ? "true" : "false"}>
    <div className="spatial-glass" ref={host} aria-hidden="true" data-renderer="fallback" data-motion="static" data-scent="on">
    {typeof document !== "undefined" && createPortal(
      <canvas ref={names} className="clock-names" aria-hidden="true" hidden width={0} height={0} />,
      document.body,
    )}
    <ScentField />
    <div className="spatial-depth-lines"><i /><i /><i /></div>
    <div className="spatial-shadow" />
    <svg className="spatial-fallback" viewBox="0 0 600 650" focusable="false">
      <defs>
        <linearGradient id={id+"-bevel"} x1="0" y1="0" x2=".86" y2="1">
          <stop stopColor="#d3cdb6" /><stop offset=".28" stopColor="#56706d" />
          <stop offset=".54" stopColor="#b2c2ba" /><stop offset=".78" stopColor="#385656" />
          <stop offset="1" stopColor="#c2b49d" />
        </linearGradient>
        <linearGradient id={id+"-glass"} x1=".67" y1="0" x2=".31" y2="1">
          <stop stopColor="#908d7e" stopOpacity=".64" />
          <stop offset=".28" stopColor="#aaa692" stopOpacity=".56" />
          <stop offset=".42" stopColor="#c5bfaa" stopOpacity=".58" />
          <stop offset=".48" stopColor="#688887" stopOpacity=".56" />
          <stop offset=".74" stopColor="#496d6b" stopOpacity=".58" />
          <stop offset="1" stopColor="#38595c" stopOpacity=".64" />
        </linearGradient>
        <pattern id={id+"-grain"} width="9" height="9" patternUnits="userSpaceOnUse" patternTransform="rotate(-14)"><path d="M0 2 H9 M0 7 H9" stroke="#626e6b" strokeWidth=".6" opacity=".12" /></pattern>
      </defs>
      <path d={clockRing(.995)+" Z"} fill={"url(#"+id+"-glass)"} stroke="#52706d" strokeOpacity=".62" strokeWidth="2" />
      <path d={clockRing(.972)+" Z"} fill="none" stroke={"url(#"+id+"-bevel)"} strokeWidth="7" strokeOpacity=".66" />
      <path d={clockRing(.942)+" Z"} fill="none" stroke="#52716b" strokeOpacity=".48" strokeWidth="1.3" />
      <path d={clockRing(.974)+" Z"} fill={"url(#"+id+"-grain)"} />
      <path d={clockRing(.976)} fill="none" stroke="#e8dfcb" strokeOpacity=".68" strokeWidth="1.6" />
      <g fill="none" stroke="#394746" strokeLinecap="round">
        <path d={clockRing(.911)} opacity=".25" />
        {Array.from({length:60},(_,i)=>{
          const angle=i/60*Math.PI*2,inner=i%5===0?.77:.835;
          return <path key={i} d={clockSurfacePath([[Math.sin(angle)*inner,Math.cos(angle)*inner],[Math.sin(angle)*.88,Math.cos(angle)*.88]])} strokeWidth={i%5===0?1.4:.8} opacity=".65" />;
        })}
        <path d={handPath(fallbackHands.hour,.49)} stroke="#302e28" strokeWidth="3" />
        <path d={handPath(fallbackHands.minute,.72)} stroke="#344846" strokeWidth="1.8" />
        <path d={handPath(fallbackHands.second,.79)} stroke="#7b412b" strokeWidth="1" />
      </g>
      <circle cx="300" cy="325" r="4.6" fill="#51473d" />
      <circle cx="299.5" cy="324.5" r="2.2" fill="#ddbf8f" />
    </svg>
    <canvas ref={canvas} className="spatial-canvas" />
    <span className="memory-vortex" />
    <span className="clock-ripples"><i /><i /><i /></span>
    </div>
    <button className="spatial-clock-contact" type="button" aria-label={preferences.enabled ? copy.echo : copy.touch} aria-describedby={preferences.enabled ? id+"-clock-description" : undefined}
      onClick={event => {
        const rect = event.currentTarget.getBoundingClientRect();
        // Touch also produces a compatibility click. It may sound the echo
        // but must never arm a second, delayed launch.
        const keyboard = event.detail === 0 && !(event.nativeEvent as PointerEvent).pointerType;
        void contact(keyboard, rect.left + rect.width / 2, rect.top + rect.height / 2);
      }}>
      <span className="clock-contact-ring" aria-hidden="true" />
      {preferences.enabled && <span className="clock-contact-cue" aria-hidden="true">{copy.cue}</span>}
    </button>
    {preferences.enabled && <>
      <span id={id+"-clock-description"} className="sr-only">{copy.description}</span>
      <span className="clock-contact-response" aria-hidden="true">{response}</span>
      <span className="sr-only" role="status" aria-live="polite" aria-atomic="true">{announcement}</span>
    </>}
    <button className="spatial-clock-pause" type="button" aria-pressed={paused} aria-label={locale==="zh"?(paused?"继续时钟":"暂停时钟"):(paused?"Resume clock":"Pause clock")} onClick={togglePause}>
      <span aria-hidden="true">{paused ? "▷" : "Ⅱ"}</span>
    </button>
    <button className="spatial-clock-reset" type="button" aria-label={locale === "zh" ? "还原时钟" : "Reset clock"} onClick={resetClock}>
      <span aria-hidden="true" />
    </button>
  </div>;
}

export function PeriodTimeline({ entries, selected, locale, label, onSelect }: {
  entries: { date: string; traces: unknown[] }[];
  selected: string;
  locale: "zh" | "en";
  label: string;
  onSelect: (date: string) => void;
}) {
  function onKeyDown(event: KeyboardEvent<HTMLButtonElement>, index: number) {
    const next = event.key === "ArrowRight" ? (index + 1) % entries.length
      : event.key === "ArrowLeft" ? (index - 1 + entries.length) % entries.length
      : event.key === "Home" ? 0 : event.key === "End" ? entries.length - 1 : -1;
    if (next < 0) return;
    event.preventDefault();
    const tabs = event.currentTarget.parentElement?.querySelectorAll<HTMLButtonElement>('[role="tab"]');
    tabs?.[next]?.focus();
    onSelect(entries[next].date);
  }
  return <div className="period-timeline" role="tablist" aria-label={label}>
    {entries.map(({ date, traces }, index) => {
      const active = date === selected;
      const day = Number(date.slice(-2));
      const fullDate = formatPeriodDate(date, locale);
      return (
        <button
          key={date}
          id={`date-tab-${date}`}
          aria-controls="period-content"
          aria-label={locale === "zh" ? `${fullDate} ${traces.length}` : `${fullDate}, ${traces.length} ${traces.length === 1 ? "trace" : "traces"}`}
          className={active ? "is-active" : ""}
          type="button"
          role="tab"
          aria-selected={active}
          tabIndex={active ? 0 : -1}
          onClick={() => onSelect(date)}
          onKeyDown={(event) => onKeyDown(event, index)}
        >
          <span className="period-timeline-date">{day}</span>
          <small>{traces.length}</small>
        </button>
      );
    })}
  </div>;
}
