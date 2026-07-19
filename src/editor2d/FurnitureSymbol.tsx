import type { PlanItem } from '../domain/model';

export function FurnitureSymbol({ item, preview = false }: { item: Pick<PlanItem, 'width' | 'depth' | 'category'>; preview?: boolean }) {
  const { width: w, depth: d, category } = item;
  const common = <rect x={-w / 2} y={-d / 2} width={w} height={d} rx={Math.min(w, d) * 0.06} />;
  const size = (factor: number) => factor * Math.min(w, d);
  return <g className={`furniture-symbol furniture-symbol--${category}${preview ? ' is-preview' : ''}`}>
    {category === 'plant' ? <><circle r={Math.min(w, d) / 2} /><path d={`M 0 ${-d * .35} L 0 ${d * .35} M ${-w * .3} 0 L ${w * .3} 0 M ${-w * .22} ${-d * .22} L ${w * .22} ${d * .22}`} /></>
      : category === 'bed' ? <>{common}<rect x={-w * .42} y={-d * .4} width={w * .36} height={d * .22} rx={.04} /><rect x={w * .06} y={-d * .4} width={w * .36} height={d * .22} rx={.04} /><line x1={-w / 2} y1={-d * .12} x2={w / 2} y2={-d * .12} /></>
      : category === 'chair' ? <>{common}<line className="symbol-heavy" x1={-w * .42} y1={-d * .38} x2={w * .42} y2={-d * .38} /><circle r={Math.min(w, d) * .25} /></>
      : category === 'sofa' ? <>{common}<rect x={-w * .42} y={-d * .3} width={w * .26} height={d * .52} rx={.04} /><rect x={-w * .13} y={-d * .3} width={w * .26} height={d * .52} rx={.04} /><rect x={w * .16} y={-d * .3} width={w * .26} height={d * .52} rx={.04} /><line className="symbol-heavy" x1={-w * .43} y1={-d * .4} x2={w * .43} y2={-d * .4} /></>
      : category === 'table' ? <>{common}{[-.36, .36].flatMap((x) => [-.4, .4].map((y) => <rect key={`${x}-${y}`} x={x * w - w * .1} y={y * d - d * .08} width={w * .2} height={d * .16} rx={.02} />))}</>
      : category === 'stairs' ? <>{common}{Array.from({ length: 8 }, (_, index) => <line key={index} x1={-w / 2} y1={-d / 2 + d * index / 8} x2={w / 2} y2={-d / 2 + d * index / 8} />)}<path d={`M 0 ${d * .35} L 0 ${-d * .35} l ${-w * .1} ${w * .1} M 0 ${-d * .35} l ${w * .1} ${w * .1}`} /></>
      : category === 'bath' ? <>{common}<ellipse cx="0" cy="0" rx={w * .32} ry={d * .34} /></>
      : category === 'kitchen' ? <>{common}<line x1={-w * .4} y1={-d * .3} x2={w * .4} y2={-d * .3} /><circle cx={w * .25} cy={d * .25} r={size(.06)} /></>
      : category === 'appliance' ? <>{common}<circle cx={w * .25} cy={-d * .22} r={Math.min(w, d) * .08} /><rect x={-w * .3} y={d * .15} width={w * .6} height={d * .1} rx={.02} /></>
      : category === 'storage' ? <>{common}<line x1={-w * .35} y1={-d * .3} x2={-w * .35} y2={d * .3} /><line x1={w * .35} y1={-d * .3} x2={w * .35} y2={d * .3} /><line x1={-w * .35} y1={0} x2={w * .35} y2={0} /></>
      : category === 'shelf' ? <>{common}{Array.from({ length: 4 }, (_, index) => <line key={index} x1={-w / 2} y1={-d / 2 + d * index / 3} x2={w / 2} y2={-d / 2 + d * index / 3} />)}</>
      : category === 'electronics' ? <>{common}<rect x={-w * .35} y={-d * .15} width={w * .7} height={d * .3} fill="none" rx={.02} /><circle cx={0} cy={0} r={size(.04)} /></>
      : category === 'lighting' ? <>{common}<circle cx={0} cy={0} r={Math.min(w, d) * .2} /><path d={`M 0 ${-d * .3} L 0 ${d * .3} M ${-w * .25} 0 L ${w * .25} 0`} /></>
      : category === 'office' ? <>{common}<rect x={-w * .2} y={-d * .35} width={w * .4} height={d * .2} rx={.02} /><rect x={-w * .35} y={d * .1} width={w * .7} height={d * .25} rx={.03} /></>
      : category === 'kids' ? <>{common}<rect x={-w * .25} y={-d * .3} width={w * .5} height={d * .2} rx={.03} /><circle cx={-w * .2} cy={d * .2} r={size(.06)} /><circle cx={w * .2} cy={d * .2} r={size(.06)} /></>
      : category === 'outdoor' ? <>{common}<path d={`M ${-w * .35} ${-d * .3} L 0 ${d * .3} L ${w * .35} ${-d * .3}`} fill="none" /></>
      : category === 'mep-electrical' ? <><circle r={Math.min(w, d) * .35} className="symbol-mep" /><path d={`M ${-w * .25} 0 L ${w * .25} 0 M 0 ${-d * .25} L 0 ${d * .25}`} className="symbol-mep" strokeLinecap="round" /></>
      : category === 'mep-plumbing' ? <><circle r={Math.min(w, d) * .35} className="symbol-mep" /><text x={0} y={0} fontSize={Math.min(w, d) * .45} textAnchor="middle" dominantBaseline="central" className="symbol-mep-text">P</text></>
      : category === 'mep-hvac' ? <><polygon points={`0,${-Math.min(w, d) * .35} ${Math.min(w, d) * .35},0 0,${Math.min(w, d) * .35} ${-Math.min(w, d) * .35},0`} className="symbol-mep" /><text x={0} y={0} fontSize={Math.min(w, d) * .4} textAnchor="middle" dominantBaseline="central" className="symbol-mep-text">H</text></>
      : <>{common}</>}
  </g>;
}
