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
    {has && <EdgeLabelRenderer>
      <div className="edge-dot nodrag nopan" style={{transform:`translate(-50%,-50%) translate(${labelX}px,${labelY}px)`}}
        onMouseEnter={()=>setHover(true)} onMouseLeave={()=>setHover(false)} aria-label="What happened in this turn" tabIndex={0}
        onFocus={()=>setHover(true)} onBlur={()=>setHover(false)}/>
      {hover && <div className="edge-steps" role="tooltip" style={{transform:`translate(-50%,-100%) translate(${labelX}px,${labelY-12}px)`}}>
        {plan && <p className="edge-steps-plan"><b>You:</b> {plan.player}<br/><b>Them:</b> {plan.foe}</p>}
        {steps.length>0 && <ol>{steps.map((s,i)=><li key={i}>{s}</li>)}</ol>}
      </div>}
    </EdgeLabelRenderer>}
  </>;
}
export const edgeTypes={steps:StepsEdge};
