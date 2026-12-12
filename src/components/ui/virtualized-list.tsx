"use client";

/**
 * Epic 68 — `<VirtualizedList>` primitive.
 *
 * Reusable foundation for windowed rendering across the app. Wraps
 * `react-window` behind an ergonomic, react-window-agnostic API so
 * consumers (DataTable bodies, Combobox dropdowns, CardList grids,
 * future surfaces) never import react-window directly. If we replace
 * react-window with a different windowing engine later, the swap
 * happens in one file — and the v1 → v2 migration is the proof that
 * the indirection earns its keep: react-window 2 deleted every symbol
 * the old implementation imported, and only this file changed shape.
 *
 * Contract — only THREE props are required:
 *   - `itemCount`     — total number of logical items
 *   - `itemSize`      — fixed pixel height OR `(index) => height` for
 *                       variable rows
 *   - `renderItem`    — `({ index, style }) => ReactNode`. The `style`
 *                       MUST be applied to the rendered row's outer
 *                       element so react-window can absolute-position
 *                       it inside the scroll viewport.
 *
 * ═══ SIZING, AND WHY AutoSizer IS GONE ═══
 *
 * v1 could not size itself: `FixedSizeList` demanded literal `height`
 * and `width` numbers, so this file carried a four-branch AutoSizer
 * matrix to measure whichever dimension the caller had not supplied.
 *
 * v2's `List` IS the scroll container and sizes itself — its root
 * carries `maxHeight: 100%; flex-grow: 1; overflow-y: auto` and it
 * observes its own box. So:
 *
 *   - `height` given   → forwarded as `style.height`. react-window
 *                        reads a numeric style height DIRECTLY and
 *                        skips the ResizeObserver entirely, which is
 *                        what makes this deterministic under jsdom.
 *   - `height` omitted → the list fills its parent. The parent MUST
 *                        have a determinate size (flex-1, fixed
 *                        height, or position constraints) or the list
 *                        collapses to 0px, exactly as before.
 *
 * `react-virtualized-auto-sizer` is no longer a dependency of this
 * primitive, or of the app.
 *
 * ═══ THE WINDOW FOLLOWS KEYBOARD FOCUS (issue #112) ═══
 *
 * react-window moves its window only when the scroller's `scroll` event
 * arrives. A browser dispatches that event with its next rendering frame, and
 * react-window's state update from it is scheduled behind that, so the rows
 * past a focused row can appear a frame (or, on a busy machine, many frames)
 * after the focus moved. Tab moves focus to the next focusable element IN THE
 * DOM: pressed again before those rows exist, it leaves the list from its last
 * rendered row for whatever follows the list on the page — and the keyboard
 * user is thrown out of the outline. Measured with the scroll notification
 * delayed (the E2E long-outline walk, issue #112): focus left at the window's
 * last row, crossed the rest of the page, wrapped round to the top and never
 * reached the row it was walking to.
 *
 * So the window is ALSO kept around the focused row, from the focus itself:
 * on `focusin` the focused row's index (react-window's own
 * `data-react-window-index` on the row element) is recorded, and the overscan
 * is widened just enough that `overscanCount` rows on either side of it are
 * rendered whatever react-window's last-seen scroll offset. A focus event is a
 * discrete event, so React commits that render before the browser handles the
 * next key: the next Tab always lands on a rendered row. Once the scroll event
 * catches up, the focused row is inside the visible range and the extra
 * overscan falls back to nothing. A list nobody focuses into (the combobox
 * keeps DOM focus on its input) is unaffected.
 *
 * What this is NOT — a 2D grid virtualizer (use react-window's `Grid`
 * for those rare cases) and not a way to defer rendering items by
 * index range (it's a viewport-driven window, not a paginator).
 * Card-list rollouts that want to virtualize a 3-column responsive
 * grid group cards into rows-of-N before passing to this primitive.
 */
import * as React from "react";
import {
    List,
    type ListImperativeAPI,
    type RowComponentProps,
} from "react-window";

export interface VirtualizedListRenderArgs {
    /** Logical index of the item being rendered. */
    index: number;
    /** Absolute-positioning style — MUST be spread onto the outer element. */
    style: React.CSSProperties;
}

export interface VirtualizedListProps {
    /** Total number of items in the windowed list. */
    itemCount: number;
    /**
     * Pixel height of each row. Pass a number for uniform rows or a
     * function `(index) => number` for rows whose height varies by
     * index but is deterministic. For dynamically-MEASURED rows use
     * react-window's `useDynamicRowHeight` directly.
     */
    itemSize: number | ((index: number) => number);
    /** Render the row at `index`. Spread `style` onto the outer element. */
    renderItem: (args: VirtualizedListRenderArgs) => React.ReactNode;
    /**
     * Explicit viewport height in pixels. When provided, react-window
     * uses it verbatim instead of measuring — required under jsdom,
     * which has no layout engine.
     */
    height?: number;
    /**
     * Explicit width. Strings (e.g. `"100%"`) are forwarded verbatim.
     * Purely cosmetic for a vertical list: react-window windows on the
     * vertical axis only and never reads this for row math.
     */
    width?: number | string;
    /**
     * Extra rows rendered above/below the visible window. Default
     * matches react-window's default of 2; bump to ~5 for surfaces
     * with fast keyboard navigation (combobox) so options pre-render
     * before the user scrolls them into view.
     */
    overscanCount?: number;
    /**
     * Stable per-index key for React reconciliation. Default is the
     * index itself, which is fine for static lists; pass a function
     * when items can shuffle / sort so React doesn't tear down rows
     * unnecessarily.
     */
    itemKey?: (index: number) => string | number;
    /** Class on the outer wrapper. */
    className?: string;
    /** Class on the inner scroll viewport (the react-window div). */
    innerClassName?: string;
    /** Accessible label, forwarded to the outer wrapper. */
    "aria-label"?: string;
    /**
     * ARIA role for the inner scroll viewport.
     *
     * react-window 2 puts `role="list"` on its scroller; v1 set no role
     * at all. That default is wrong inside a surface with its own
     * semantics — the combobox wraps this in `role="listbox"`, and a
     * `list` between a `listbox` and its `option`s is invalid ARIA that
     * breaks the option count screen readers announce.
     *
     * Consumers that own their semantics pass `"presentation"` to erase
     * it. Left undefined, react-window's `list` stands, which is right
     * for a plain scrolling list.
     */
    role?: React.AriaRole;
    /** Optional `data-testid` for the outer wrapper. */
    "data-testid"?: string;
}

/**
 * What travels to every row through react-window's `rowProps` channel.
 *
 * v1 had an `itemData` prop that consumers could fill; this primitive
 * deliberately never exposed it, because closing over data in
 * `renderItem` is simpler. v2 makes `rowProps` REQUIRED, and it is
 * load-bearing for a second reason: react-window keys its row-size
 * cache on this object's identity, so a change here is what
 * invalidates measurements. That is the v2 replacement for v1's
 * imperative `resetAfterIndex`.
 */
/**
 * The attribute react-window 2 sets on every row element it renders, naming
 * the row's index (it reads it back itself to scroll to a row). The window's
 * focus-following reads it to know which row holds focus; the rendered suite
 * fails if react-window stops setting it.
 */
const ROW_INDEX_ATTRIBUTE = "data-react-window-index";

type VirtualizedRowProps = {
    renderItem: (args: VirtualizedListRenderArgs) => React.ReactNode;
    /**
     * Bumped by the caller-facing `resetAfterIndex()` shim. Its only job
     * is to change `rowProps` identity so the size cache is discarded.
     */
    sizeEpoch: number;
};

function VirtualizedListRow({
    index,
    style,
    renderItem,
}: RowComponentProps<VirtualizedRowProps>) {
    return <>{renderItem({ index, style })}</>;
}

/**
 * Imperative handle exposed via `ref={...}`. Primary use case is
 * scroll-to-active for keyboard-driven surfaces (combobox, menu).
 *
 * The shape is unchanged from v1 on purpose — `virtualized-options`
 * calls all three — even though v2's own API differs in all three.
 */
export interface VirtualizedListHandle {
    /** Scroll to bring item at `index` into the visible window. */
    scrollToItem: (
        index: number,
        align?: "auto" | "smart" | "center" | "end" | "start",
    ) => void;
    /** Scroll the viewport to a specific pixel offset. */
    scrollTo: (offset: number) => void;
    /**
     * Discard cached row-size measurements.
     *
     * v1 had `VariableSizeList.resetAfterIndex(index)`, which dropped
     * the cache from `index` onward. v2 has no imperative equivalent:
     * it re-derives sizes when `rowProps` identity changes. So this
     * bumps an epoch counter that flows through `rowProps`, which
     * invalidates the whole cache.
     *
     * The `index` argument is therefore accepted and IGNORED — every
     * reset is a full reset. That is a strictly wider invalidation than
     * v1's, so no caller can be under-invalidated by the change; the
     * cost is recomputing sizes below `index`, which is a pure function
     * call per row.
     */
    resetAfterIndex: (index: number) => void;
}

export const VirtualizedList = React.forwardRef<
    VirtualizedListHandle,
    VirtualizedListProps
>(function VirtualizedList(
    {
        itemCount,
        itemSize,
        renderItem,
        height,
        width,
        overscanCount = 2,
        itemKey,
        className,
        innerClassName,
        "aria-label": ariaLabel,
        "data-testid": testId,
        role,
    },
    ref,
) {
    const listRef = React.useRef<ListImperativeAPI>(null);
    const [sizeEpoch, setSizeEpoch] = React.useState(0);
    // The row holding DOM focus (null when focus is elsewhere), and the rows
    // react-window last reported VISIBLE: together they decide how far the
    // window must reach past the visible range to keep the focused row's
    // neighbours rendered (see "THE WINDOW FOLLOWS KEYBOARD FOCUS").
    const [focusedIndex, setFocusedIndex] = React.useState<number | null>(null);
    const [visibleRows, setVisibleRows] = React.useState<{ start: number; stop: number } | null>(null);

    React.useImperativeHandle(
        ref,
        () => ({
            scrollToItem: (index, align) => {
                // v2 throws a RangeError rather than clamping. A combobox
                // scrolling to its active index while the option list is
                // being filtered underneath it hits this routinely, and an
                // exception from a scroll effect would take the whole panel
                // down.
                if (index < 0 || index >= itemCount) return;
                listRef.current?.scrollToRow({ index, align });
            },
            // v2 dropped `scrollTo(offset)`. Its handle exposes the root
            // element, which IS the scroller, so the offset is a plain
            // assignment — no behavioural difference.
            scrollTo: (offset) => {
                const el = listRef.current?.element;
                if (el) el.scrollTop = offset;
            },
            resetAfterIndex: () => setSizeEpoch((n) => n + 1),
        }),
        [itemCount],
    );

    const rowProps = React.useMemo<VirtualizedRowProps>(
        () => ({ renderItem, sizeEpoch }),
        [renderItem, sizeEpoch],
    );

    // v2 calls the size function with `(index, rowProps)`; this
    // primitive's contract is index-only, so the second argument is
    // dropped here rather than leaking react-window's shape to callers.
    const rowHeight = React.useMemo(
        () =>
            typeof itemSize === "function"
                ? (index: number) => itemSize(index)
                : itemSize,
        [itemSize],
    );

    // v2's `rowKey` receives `(index, rowProps)` and must be stable —
    // react-window calls it during render, so an inline arrow would
    // re-key every row on every render.
    const rowKey = React.useCallback(
        (index: number) => itemKey?.(index) ?? index,
        [itemKey],
    );

    const onRowsRendered = React.useCallback(
        (visible: { startIndex: number; stopIndex: number }) =>
            setVisibleRows((prev) =>
                prev && prev.start === visible.startIndex && prev.stop === visible.stopIndex
                    ? prev
                    : { start: visible.startIndex, stop: visible.stopIndex },
            ),
        [],
    );

    const onFocus = React.useCallback((event: React.FocusEvent<HTMLDivElement>) => {
        const row = event.target instanceof Element ? event.target.closest(`[${ROW_INDEX_ATTRIBUTE}]`) : null;
        // Only a row of THIS list: a nested list's rows are its own.
        if (!row || row.closest("[data-virtualized-list]") !== event.currentTarget) return;
        const index = Number(row.getAttribute(ROW_INDEX_ATTRIBUTE));
        if (Number.isInteger(index)) setFocusedIndex(index);
    }, []);

    const onBlur = React.useCallback((event: React.FocusEvent<HTMLDivElement>) => {
        // Focus moving to another element of the list is the next focusin's
        // business; leaving the list ends the following.
        if (!(event.relatedTarget instanceof Node && event.currentTarget.contains(event.relatedTarget))) setFocusedIndex(null);
    }, []);

    const followFocus =
        focusedIndex === null || visibleRows === null || focusedIndex >= itemCount
            ? 0
            : Math.max(0, focusedIndex + overscanCount - visibleRows.stop, visibleRows.start - (focusedIndex - overscanCount));

    return (
        <div
            data-virtualized-list=""
            onFocus={onFocus}
            onBlur={onBlur}
            data-testid={testId}
            aria-label={ariaLabel}
            className={className}
            style={{
                width: typeof width !== "undefined" ? width : "100%",
                height: typeof height === "number" ? height : "100%",
                minHeight: 0,
            }}
        >
            <List<VirtualizedRowProps>
                listRef={listRef}
                className={innerClassName}
                rowCount={itemCount}
                rowHeight={rowHeight}
                rowComponent={VirtualizedListRow}
                rowProps={rowProps}
                rowKey={rowKey}
                overscanCount={overscanCount + followFocus}
                onRowsRendered={onRowsRendered}
                // CONDITIONAL spread, not `role={role}`. react-window builds
                // its root as `{ role: 'list', ...rest }`, so a `role` key
                // present with an undefined value wins the spread and erases
                // the default — the list would silently lose its role for
                // every consumer that never asked to change it.
                {...(role ? { role } : {})}
                // A numeric height here is read verbatim and suppresses the
                // ResizeObserver path — the difference between a
                // deterministic list and one that renders nothing under
                // jsdom.
                style={typeof height === "number" ? { height } : undefined}
            />
        </div>
    );
});
