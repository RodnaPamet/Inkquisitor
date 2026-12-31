/**
 * Draws a story edge, and makes it selectable.
 *
 * Carved from inflect-compliance's `ProcessEdgeShapeUtil.tsx`
 * (docs/carve-manifest.md), without the process variants and automation
 * chips. See `story-edge-shape.ts` for why an edge needs both a binding and
 * a shape. RESIZE and BIND are refused: `dx` / `dy` are derived and not
 * persisted, and an edge is not an endpoint (a MapEdge joins two elements).
 *
 * A GAME'S MAPS (12.6) draw a way: a head, a second line for what it needs or
 * how many, and a dashed line when its condition is broken (`edgeDrawing`). The
 * word "broken" stands in the note, so the dashes are never the only sign.
 */
import { Edge2d, HTMLContainer, ShapeUtil, Vec } from 'tldraw';

import { PLAIN_EDGE, STORY_EDGE_SHAPE_TYPE, edgeDrawing, storyEdgeShapeProps, type StoryEdgeShape } from './story-edge-shape';

/** Stroke width in page units. */
const EDGE_STROKE = 2;

export class StoryEdgeShapeUtil extends ShapeUtil<StoryEdgeShape> {
    static override type = STORY_EDGE_SHAPE_TYPE;
    static override props = storyEdgeShapeProps;

    override getDefaultProps(): StoryEdgeShape['props'] {
        return { relationId: '', label: '', dx: 0, dy: 0, ...PLAIN_EDGE };
    }

    /** Hit-testing follows the line, not its bounding box. */
    override getGeometry(shape: StoryEdgeShape): Edge2d {
        const { start, end } = edgeDrawing(shape.props);
        return new Edge2d({ start: new Vec(start.x, start.y), end: new Vec(end.x, end.y) });
    }

    override canBind(): boolean {
        return false;
    }

    override canResize(): boolean {
        return false;
    }

    override hideResizeHandles(): boolean {
        return true;
    }

    override hideRotateHandle(): boolean {
        return true;
    }

    /** A resize is refused (`canResize`); were one to arrive, nothing moves. */
    override onResize(shape: StoryEdgeShape): StoryEdgeShape {
        return shape;
    }

    override component(shape: StoryEdgeShape) {
        const { label, note, broken } = shape.props;
        const { start, end, label: at, side, head } = edgeDrawing(shape.props);
        const beside = `translate(${(side.x - 1) * 50}%, ${(side.y - 1) * 50}%)`;
        // A zero-size container with visible overflow: the line frequently
        // runs up or left, which a sized SVG would clip.
        return (
            <HTMLContainer id={shape.id} style={{ width: 0, height: 0 }}>
                <svg style={{ overflow: 'visible', position: 'absolute', pointerEvents: 'none' }} aria-hidden="true">
                    <line x1={start.x} y1={start.y} x2={end.x} y2={end.y} strokeWidth={EDGE_STROKE} className="stroke-border-emphasis" strokeLinecap="round" {...(broken ? { strokeDasharray: '6 6' } : {})} />
                    {head ? <polygon points={head.map((p) => `${p.x},${p.y}`).join(' ')} className="fill-[var(--border-emphasis)]" /> : null}
                </svg>
                {note !== '' ? (
                    <div
                        data-story-edge-label={shape.props.relationId}
                        data-broken={broken ? 'true' : undefined}
                        style={{ position: 'absolute', left: at.x, top: at.y, transform: beside, width: 'max-content', maxWidth: 180, pointerEvents: 'none' }}
                        className="rounded-[3px] bg-bg-default px-1 text-center text-[10px] leading-4 text-content-muted"
                    >
                        <span className="block truncate">{label}</span>
                        <span className="line-clamp-2 text-content-default" data-story-edge-note={shape.props.relationId}>
                            {note}
                        </span>
                    </div>
                ) : label !== '' ? (
                    <div
                        data-story-edge-label={shape.props.relationId}
                        style={{ position: 'absolute', left: at.x, top: at.y, transform: beside, maxWidth: 160, pointerEvents: 'none' }}
                        className="truncate rounded-[3px] bg-bg-default px-1 text-[10px] leading-4 text-content-muted"
                    >
                        {label}
                    </div>
                ) : null}
            </HTMLContainer>
        );
    }

    override indicator(shape: StoryEdgeShape) {
        const { start, end } = edgeDrawing(shape.props);
        return <line x1={start.x} y1={start.y} x2={end.x} y2={end.y} strokeWidth={EDGE_STROKE + 2} />;
    }
}
