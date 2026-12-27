/** Original, decorative turtle motion. No assets, DOM, request, clock or timer. */
export type TurtlePhase = 'idle' | 'observe' | 'enter' | 'swim' | 'return' | 'tuck' | 'peek';
export interface TurtleAction {
  phase: TurtlePhase;
  /** Relative travel, expressed in shell-width and shell-height units. */
  along: number;
  water: number;
  buoyancy: number;
  paddle: number;
  /** 0 = fully exposed, 1 = inside existing shell. */
  retract: number;
  curiosity: number;
  ripple: number;
}
const clamp=(x:number)=>Math.max(0,Math.min(1,Number.isFinite(x)?x:0));
const ease=(x:number)=>{const c=clamp(x);return c*c*(3-2*c)};
const ramp=(t:number,a:number,b:number)=>ease((t-a)/(b-a));
const window=(t:number,a:number,b:number,c:number,d:number)=>ramp(t,a,b)-ramp(t,c,d);
const idle=():TurtleAction=>({phase:'idle',along:0,water:0,buoyancy:0,paddle:0,retract:0,curiosity:0,ripple:0});
/** Snapshot of a completed 36 s, smooth, bounded routine. First and last frames match. */
export function turtleActionAt(seconds:number):TurtleAction {
  if(!Number.isFinite(seconds)||seconds<0)return idle();
  const t=seconds%36;
  const water=window(t,9,12,21,24);
  const swim=window(t,12,14,19,21);
  const tuck=window(t,25,26.5,29,31);
  const watch=window(t,7,7.7,8.8,9.3)+window(t,29,30,31.5,33);
  // Small excursion, not new scenery: orientation comes from the existing pose.
  const along=-0.75*window(t,9,14,19,24)+.23*swim*Math.sin((t-13)*Math.PI*.53);
  return {
    phase:t<7||t>=33?'idle':t<9?'observe':t<12?'enter':t<21?'swim':t<24?'return':t<29?'tuck':'peek',
    along:along||0,water,buoyancy:water*(.24+.07*Math.sin(t*Math.PI*1.6)),
    paddle:swim*Math.sin((t-12)*Math.PI*1.72)||0,retract:tuck,curiosity:clamp(watch),ripple:swim
  };
}
/** Create once per scene. Drive from its existing bounded animation delta.
 * The routine starts only while safe; it fades out before a legacy greeting,
 * after visibility returns the caller resumes, without any background timer.
 * Caller must reserve a surveyed water polygon and refuse unsafe excursions.
 */
export function createTurtleActionController() {
  let time=0, blend=0, cooldown=0;
  return {step(delta:number,safe:boolean,paused=false):TurtleAction {
    const dt=paused?0:Math.max(0,Math.min(.1,Number.isFinite(delta)?delta:0));
    if(safe&&!paused&&cooldown<=0){time+=dt;blend=Math.min(1,blend+dt/1.0);}
    else if(!paused){blend=Math.max(0,blend-dt/.75);if(!safe)cooldown=2;else cooldown=Math.max(0,cooldown-dt);}
    const a=turtleActionAt(time), amplitude=ease(blend);
    return {phase:amplitude===0?'idle':a.phase,along:a.along*amplitude||0,water:a.water*amplitude,buoyancy:a.buoyancy*amplitude,paddle:a.paddle*amplitude||0,retract:a.retract*amplitude,curiosity:a.curiosity*amplitude,ripple:a.ripple*amplitude};
  }};
}
