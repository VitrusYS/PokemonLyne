import {useState} from 'react';
import {BaseEdge,EdgeLabelRenderer,getBezierPath} from '@xyflow/react';

/**
 * A line between two turns. Hovering it (or its dot) shows what happened in that turn, step by step.
 */
export function StepsEdge({sourceX,sourceY,targetX,targetY,sourcePosition,targetPosition,data,style,className,markerEnd}) {
  const [path,labelX,labelY]=getBezierPath({sourceX,sourceY,sourcePosition,targetX,targetY,targetPosition});
  const [hover,setHover]=useState(false);
  const steps=data?.steps||[], plan=data?.plan;
  const has=steps.length>0||plan;
  return <>
    <BaseEdge path={path} style={style} className={className} markerEnd={markerEnd} interactionWidth={0}/>
    {has && <path d={path} fill="none" stroke="transparent" strokeWidth={22} style={{pointerEvents:'stroke',cursor:'help'}}
      onMouseEnter={()=>setHover(true)} onMouseLeave={()=>setHover(false)}/>}
    {has && <circle className="edge-dot" cx={labelX} cy={labelY} r={hover?8:6} tabIndex={0} aria-label="What happened in this turn"
      onMouseEnter={()=>setHover(true)} onMouseLeave={()=>setHover(false)} onFocus={()=>setHover(true)} onBlur={()=>setHover(false)}/>}
    {has && hover && <EdgeLabelRenderer>
      <div className="edge-steps" role="tooltip" style={{transform:`translate(-50%,-100%) translate(${labelX}px,${labelY-12}px)`}}>
        {plan && <p className="edge-steps-plan"><b>You:</b> {plan.player}<br/><b>Them:</b> {plan.foe}</p>}
        {steps.length>0 && <ol>{steps.map((s,i)=><li key={i}>{s}</li>)}</ol>}
      </div>
    </EdgeLabelRenderer>}
  </>;
}
export const edgeTypes={steps:StepsEdge};
